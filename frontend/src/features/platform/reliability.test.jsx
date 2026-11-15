import { StrictMode } from "react";
import { installDialogMock } from "./test/dialog";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import App from "../../App";
import { platformRoutes } from "./routes";
import ResultsCount from "./components/ResultsCount";
import ConfirmDialog from "./components/ConfirmDialog";

const U = "/api/institutions/universities/";
const university = { id: 1, name: "Universidad de Prueba", domain: "prueba.cl", is_active: true, uses_support_roles: true };
const account = { id: 2, email: "admin@prueba.cl", is_active: true };
const authenticated = { authenticated: true, user: { email: "superadmin@berline.cl", roles: ["superadmin"], university: null } };
const institutional = { authenticated: true, user: { email: account.email, roles: ["university_admin"], university: { id: 1, name: university.name } } };
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const forbidden = () => json({ detail: "Las credenciales de autenticación no se proveyeron." }, 403);
let api, sessionCheck, router;
installDialogMock();
beforeEach(() => {
  let checks = 0;
  sessionCheck = vi.fn(() => json(checks++ ? { authenticated: false } : authenticated));
  api = vi.fn((path, options) => {
    if (options.method !== "GET") return forbidden();
    if (path === U) return json([university]);
    if (path === `${U}1/`) return json(university);
    if (path === `${U}1/admins/`) return json([account]);
    throw new Error(`Solicitud inesperada: ${path}`);
  });
  vi.stubGlobal("fetch", vi.fn((path, options) => Promise.resolve().then(() => {
    if (path === "/api/health/") return json({ status: "ok" });
    if (path === "/api/accounts/session/") return sessionCheck();
    return api(path, options);
  })));
});
afterEach(() => { cleanup(); router?.dispose(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });
function mount(path = "/superadmin/universidades", strict = false) {
  router = createMemoryRouter([{ path: "/", element: <App />, children: platformRoutes }], { initialEntries: [path] });
  render(strict ? <StrictMode><RouterProvider router={router} /></StrictMode> : <RouterProvider router={router} />);
}
async function expired() {
  await screen.findByRole("heading", { level: 1, name: "Administración de la plataforma" });
  expect(router.state.location.pathname).toBe("/superadmin/login");
  expect(screen.getAllByText("Tu sesión expiró. Inicia sesión nuevamente para continuar")).toHaveLength(1);
  expect(screen.queryByRole("alert")).toBeNull();
}
async function fillUniversity() {
  fireEvent.change(await screen.findByLabelText("Nombre"), { target: { value: "Prueba" } });
  fireEvent.change(screen.getByLabelText("Dominio institucional"), { target: { value: "prueba.cl" } });
}
async function openAction(label) {
  fireEvent.click(await screen.findByRole("button", { name: label }));
  return screen.getByRole("dialog");
}
const confirm = (label) => fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: label }));

describe("Recuperación de sesión SuperAdmin", () => {
  it.each(["/superadmin/universidades", "/superadmin/universidades/1", "/superadmin/universidades/1/editar", "/superadmin/universidades/1/administradores/nuevo"])("verifica la sesión tras 403 en %s", async path => {
    api.mockImplementation(forbidden);mount(path);await expired();expect(sessionCheck).toHaveBeenCalledTimes(2);
  });
  it.each(["/superadmin/universidades/nueva", "/superadmin/universidades/1/editar"])("recupera sesión durante envío de formulario %s", async path => {
    mount(path);await fillUniversity();fireEvent.submit(screen.getByRole("form"));await expired();
  });
  it("recupera sesión al registrar un administrador", async () => {
    mount("/superadmin/universidades/1/administradores/nuevo");
    fireEvent.change(await screen.findByLabelText("Correo institucional"), { target: { value: "nuevo@prueba.cl" } });
    fireEvent.change(screen.getByLabelText("Contraseña inicial"), { target: { value: "Clave de prueba 38!" } });
    fireEvent.submit(screen.getByRole("form"));await expired();
  });
  it("redirige también si la sesión comprobada cambió a un rol institucional", async () => {
    sessionCheck.mockReturnValueOnce(json(authenticated)).mockReturnValue(json(institutional));
    api.mockImplementation(forbidden);mount();await expired();
    await act(async () => router.navigate("/inicio"));await screen.findByRole("navigation", { name: university.name });
  });
  it("conserva pantalla y error original con sesión válida", async () => {
    sessionCheck.mockImplementation(() => json(authenticated));
    const original = api.getMockImplementation();
    api.mockImplementation((path, options) => options.method === "POST" ? json({ detail: "No tiene permiso para realizar esta acción." }, 403) : original(path, options));
    mount();await openAction("Desactivar");confirm("Desactivar universidad");
    await screen.findByText("No tiene permiso para realizar esta acción.");
    expect(screen.getByRole("dialog").open).toBe(true);expect(router.state.location.pathname).toBe("/superadmin/universidades");
  });
  it("una consulta de sesión fallida por red no cierra la sesión", async () => {
    sessionCheck.mockReturnValueOnce(json(authenticated)).mockImplementation(() => { throw new TypeError("offline"); });
    mount("/superadmin/universidades/1/editar");await fillUniversity();fireEvent.submit(screen.getByRole("form"));
    await screen.findByText("No pudimos comprobar tu sesión por un problema de conexión. Revisa tu conexión e inténtalo nuevamente.");
    expect(screen.queryByText("Las credenciales de autenticación no se proveyeron.")).toBeNull();
    expect(screen.getByRole("form")).toBeTruthy();
    expect(screen.getByLabelText("Nombre").value).toBe("Prueba");
    expect(router.state.location.pathname).toBe("/superadmin/universidades/1/editar");
    expect(screen.queryByText(/Tu sesión expiró/)).toBeNull();
  });
  it.each([false, true])("consume el aviso al visitar login y no lo repite al volver (StrictMode=%s)", async strict => {
    let checks = 0;
    sessionCheck.mockImplementation(() => json(checks++ < (strict ? 2 : 1) ? authenticated : { authenticated: false }));
    api.mockImplementation(forbidden);mount(undefined, strict);await expired();
    fireEvent.click(screen.getByRole("link", { name: /Acceso institucional/ }));
    await screen.findByLabelText("Correo institucional");
    await act(async () => router.navigate(-1));
    await screen.findByRole("heading", { level: 1, name: "Administración de la plataforma" });
    expect(screen.queryByText(/Tu sesión expiró/)).toBeNull();
  });
  it("logout normal responde 204 sin aviso de expiración", async () => {
    api.mockImplementation(() => new Response(null, { status: 204 }));mount("/superadmin");
    fireEvent.click(await screen.findByRole("button", { name: "Cerrar sesión" }));await screen.findByRole("heading", { level: 1, name: "Administración de la plataforma" });
    expect(screen.queryByText(/Tu sesión expiró/)).toBeNull();
  });
  it("logout con 403 y sesión ya ausente no muestra expiración", async () => {
    mount("/superadmin");fireEvent.click(await screen.findByRole("button", { name: "Cerrar sesión" }));
    await screen.findByRole("heading", { level: 1, name: "Administración de la plataforma" });expect(screen.queryByText(/Tu sesión expiró/)).toBeNull();
  });
  it("descarta una operación pendiente después de redirigir por expiración", async () => {
    let finish;
    api.mockImplementation((path, options) => options.method === "POST" ? new Promise(r => { finish = r; }) : forbidden());
    mount("/superadmin/universidades/nueva");await fillUniversity();fireEvent.submit(screen.getByRole("form"));
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    await act(async () => router.navigate("/superadmin/universidades"));await expired();
    await act(async () => finish(json(university, 201)));
    expect(screen.queryByText("Universidad registrada")).toBeNull();expect(router.state.location.pathname).toBe("/superadmin/login");
  });
});

describe("Diálogo nativo sincronizado", () => {
  it("restaura un cierre inesperado durante una petición, conserva 409 y enfoca el error", async () => {
    let finish;api.mockImplementation((path, options) => options.method === "POST" ? new Promise(r => { finish = r; }) : json([university]));
    mount();const dialog = await openAction("Desactivar");confirm("Desactivar universidad");
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    for (let i = 0; i < 3; i++) fireEvent(dialog, new Event("cancel", { cancelable: true }));
    act(() => dialog.close());expect(dialog.open).toBe(true);
    await act(async () => finish(json({ detail: "Conflicto de prueba" }, 409)));
    expect(await screen.findByText("Conflicto de prueba")).toBeTruthy();await waitFor(() => expect(document.activeElement.textContent).toContain("Conflicto de prueba"));
    act(() => dialog.close());expect(dialog.open).toBe(true);
    confirm("Cancelar");expect(screen.queryByRole("dialog")).toBeNull();await openAction("Desactivar");expect(screen.getByRole("dialog").open).toBe(true);
  });
  it("close sin operación pendiente cancela una vez y permite reabrir", async () => {
    mount();const dialog = await openAction("Desactivar");act(() => dialog.close());
    expect(screen.queryByRole("dialog")).toBeNull();expect(api.mock.calls.filter(([, o]) => o.method === "POST")).toHaveLength(0);
    await openAction("Desactivar");expect(screen.getByRole("dialog").open).toBe(true);
  });
  it("cancel/close repetidos no duplican cancelación ni confirmación", () => {
    const onCancel = vi.fn();const onConfirm = vi.fn();render(<ConfirmDialog title="Confirmar" confirmLabel="Aceptar" onCancel={onCancel} onConfirm={onConfirm} />);
    const dialog = screen.getByRole("dialog");fireEvent(dialog, new Event("cancel", { cancelable: true }));act(() => dialog.close());
    fireEvent(dialog, new Event("cancel", { cancelable: true }));expect(onCancel).toHaveBeenCalledTimes(1);expect(onConfirm).not.toHaveBeenCalled();
  });
  it.each([false, true])("desactivar no mueve el foco a Eliminar (administradores=%s)", async administrators => {
    const original = api.getMockImplementation();api.mockImplementation((path, options) => options.method === "POST" ? json({ ...(administrators ? account : university), is_active: false }) : original(path, options));
    mount(administrators ? "/superadmin/universidades/1" : undefined);
    const button = await screen.findByRole("button", { name: "Desactivar" });button.focus();fireEvent.click(button);confirm(administrators ? "Desactivar cuenta" : "Desactivar universidad");
    await screen.findByRole("button", { name: "Eliminar" });await waitFor(() => expect(document.activeElement.id).toBe("superadmin-content"));
  });
  it("desactivar con filtro Activas conserva éxito y foco lógico", async () => {
    const original = api.getMockImplementation();api.mockImplementation((path, options) => options.method === "POST" ? json({ ...university, is_active: false }) : original(path, options));
    mount();fireEvent.click(await screen.findByRole("button", { name: /^Activas/ }));const button = await screen.findByRole("button", { name: "Desactivar" });button.focus();fireEvent.click(button);confirm("Desactivar universidad");
    await screen.findByText(/universidad desactivada correctamente/);expect(screen.getByText("No encontramos coincidencias")).toBeTruthy();await waitFor(() => expect(document.activeElement.id).toBe("superadmin-content"));
  });
});


describe("Accesibilidad y foco de navegación", () => {
  it("retrasa el anuncio de resultados hasta 500 ms después de la última entrada", () => {
    vi.useFakeTimers();
    const { rerender, container } = render(<ResultsCount count={3} total={3} query="" filter="all" />);
    const live = container.querySelector('[aria-live="polite"]');
    expect(live.textContent).toBe("");
    rerender(<ResultsCount count={2} total={3} query="a" filter="all" />);
    act(() => vi.advanceTimersByTime(400));expect(live.textContent).toBe("");
    rerender(<ResultsCount count={1} total={3} query="ab" filter="all" />);
    expect(screen.getByText("1 de 3 universidades")).toBeTruthy();
    act(() => vi.advanceTimersByTime(499));expect(live.textContent).toBe("");
    act(() => vi.advanceTimersByTime(1));expect(live.textContent).toBe("Resultados: 1 de 3 universidades");
  });
  it("actualizar mantiene el foco y bloquea clics duplicados sin retirar el control", async () => {
    mount();await screen.findByRole("table");const button = screen.getByRole("button", { name: "Actualizar" });
    let finish;api.mockImplementation(() => new Promise(r => { finish = r; }));
    button.focus();fireEvent.click(button);await screen.findByText("Cargando universidades…");
    fireEvent.click(button);expect(button.getAttribute("aria-disabled")).toBe("true");expect(document.activeElement).toBe(button);
    await act(async () => finish(json([university])));await screen.findByRole("table");expect(document.activeElement).toBe(button);
    expect(api).toHaveBeenCalledTimes(2);
  });
  it("mueve el foco al contenido al navegar desde una acción de página", async () => {
    mount();fireEvent.click(await screen.findByRole("link", { name: /Nueva universidad/ }));
    await screen.findByRole("form");await waitFor(() => expect(document.activeElement.id).toBe("superadmin-content"));
  });
});


describe("Regresiones finales", () => {
  it("comparte la consulta de sesión ante rechazos concurrentes en StrictMode", async () => {
    let calls = 0, finishCheck;
    sessionCheck.mockImplementation(() => calls++ < 2 ? json(authenticated) : new Promise(resolve => { finishCheck = resolve; }));
    api.mockImplementation(forbidden);mount(undefined, true);
    await waitFor(() => expect(finishCheck).toBeTypeOf("function"));
    expect(sessionCheck).toHaveBeenCalledTimes(3);
    await act(async () => finishCheck(json({ authenticated: false })));await expired();
    expect(sessionCheck).toHaveBeenCalledTimes(3);
  });
  it("asocia y enfoca el error de uses_support_roles", async () => {
    const original = api.getMockImplementation();api.mockImplementation((path, options) => options.method === "PATCH" ? json({ uses_support_roles: ["Configuración no válida."] }, 400) : original(path, options));
    mount("/superadmin/universidades/1/editar");await fillUniversity();fireEvent.submit(screen.getByRole("form"));
    await screen.findByText(/Configuración no válida/);const checkbox = screen.getByRole("switch");
    expect(checkbox.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(checkbox.getAttribute("aria-describedby")).textContent).toContain("Configuración no válida.");
    await waitFor(() => expect(document.activeElement.textContent).toContain("Revisa los campos"));
  });
  it("un 403 CSRF en edición con sesión válida conserva datos y ofrece un mensaje claro", async () => {
    sessionCheck.mockImplementation(() => json(authenticated));
    const original = api.getMockImplementation();api.mockImplementation((path, options) => options.method === "PATCH" ? json({ detail: "CSRF Failed: CSRF token from the X-Csrftoken HTTP header incorrect." }, 403) : original(path, options));
    mount("/superadmin/universidades/1/editar");await fillUniversity();fireEvent.submit(screen.getByRole("form"));
    await screen.findByText(/No pudimos validar la solicitud/);expect(screen.getByLabelText("Nombre").value).toBe("Prueba");
    expect(document.body.textContent).not.toContain("CSRF Failed");expect(sessionCheck).toHaveBeenCalledTimes(2);
  });
  it("tras confirmar dominio conserva errores de campo y enfoca el formulario", async () => {
    const original = api.getMockImplementation();api.mockImplementation((path, options) => options.method === "PATCH" ? json({ domain: ["Otras cuentas ya usan correos de este dominio."] }, 400) : original(path, options));
    mount("/superadmin/universidades/1/editar");await fillUniversity();fireEvent.change(screen.getByLabelText("Dominio institucional"), { target: { value: "nuevo.cl" } });
    fireEvent.submit(screen.getByRole("form"));confirm("Cambiar dominio y guardar");
    await screen.findByText("Otras cuentas ya usan correos de este dominio.");expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("Dominio institucional").value).toBe("nuevo.cl");await waitFor(() => expect(document.activeElement.textContent).toContain("Revisa los campos"));
  });
  it.each([[false, "Reactivar"], [false, "Eliminar"], [true, "Reactivar"], [true, "Eliminar"]])("foco tras %s / %s vuelve a un destino seguro", async (administrators, label) => {
    api.mockImplementation((path, options) => {
      if (options.method === "DELETE") return new Response(null, { status: 204 });
      if (options.method === "POST") return json(administrators ? account : university);
      if (path === `${U}1/`) return json(university);
      return json([{ ...(administrators ? account : university), is_active: false }]);
    });
    mount(administrators ? "/superadmin/universidades/1" : undefined);
    const trigger = await screen.findByRole("button", { name: label });trigger.focus();fireEvent.click(trigger);
    confirm(`${label} ${administrators ? "cuenta" : "universidad"}`);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());await waitFor(() => expect(document.activeElement.id).toBe("superadmin-content"));
  });
  it("E1-10/E1-11: login y logout institucional conservan contexto, cookies y rutas", async () => {
    sessionCheck.mockImplementation(() => json({ authenticated: false }));
    api.mockImplementation(path => path === "/api/accounts/login/" ? json(institutional) : new Response(null, { status: 204 }));
    mount("/login");fireEvent.change(await screen.findByLabelText("Correo institucional"), { target: { value: account.email } });
    fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "clave institucional de prueba" } });fireEvent.submit(screen.getByRole("button", { name: "Iniciar sesión" }).closest("form"));
    await screen.findByRole("navigation", { name: university.name });expect(router.state.location.pathname).toBe("/inicio");expect(screen.queryByRole("navigation", { name: "Administración" })).toBeNull();
    expect(api.mock.calls[0][0]).toBe("/api/accounts/login/");expect(api.mock.calls[0][1].credentials).toBe("include");
    // El inicio pide sus métricas en un efecto, y la última es la de períodos. Se espera a que las pida antes de
    // cerrar sesión: en un CI lento, React podía ejecutar el efecto después del clic, y el logout no quedaba al final.
    await waitFor(() => expect(api.mock.calls.map(([path]) => path)).toContain("/api/academics/periods/"));
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));await screen.findByRole("heading", { name: "Iniciar sesión" });
    expect(router.state.location.pathname).toBe("/login");expect(api.mock.calls.at(-1)[0]).toBe("/api/accounts/logout/");
    expect(screen.queryByRole("navigation", { name: "Administración" })).toBeNull();expect(screen.queryByText(/Tu sesión expiró/)).toBeNull();
  });
});
