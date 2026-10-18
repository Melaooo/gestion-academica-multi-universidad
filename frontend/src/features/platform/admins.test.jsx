import { installDialogMock } from "./test/dialog";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import App from "../../App";
import { platformRoutes } from "./routes";

const U = "/api/institutions/universities/1/";
const A = `${U}admins/`;
const detailPath = "/superadmin/universidades/1";
const registerPath = `${detailPath}/administradores/nuevo`;
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
let university, admins, api, session, router;
installDialogMock();
beforeEach(() => {
  university = { id: 1, name: "Universidad del Sur", domain: "sur.cl", is_active: true, uses_support_roles: true };
  admins = [{ id: 2, email: "activa@sur.cl", is_active: true }, { id: 3, email: "inactiva@sur.cl", is_active: false }];
  session = { authenticated: true, user: { email: "superadmin@example.com", roles: ["superadmin"] } };
  api = vi.fn((path, options) => {
    if (options.method === "GET" && path === U) return json(university);
    if (options.method === "GET" && path === A) return json(admins);
    throw new Error(`Solicitud inesperada: ${options.method} ${path}`);
  });
  vi.stubGlobal("fetch", vi.fn((path, options) => Promise.resolve().then(() => {
    if (path === "/api/health/") return json({ status: "ok" });
    if (path === "/api/accounts/session/") return json(session);
    return api(path, options);
  })));
});
afterEach(() => { cleanup(); router?.dispose(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function mount(path = detailPath) {
  router = createMemoryRouter([{ path: "/", element: <App />, children: platformRoutes }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}
const mutations = () => api.mock.calls.filter(([, o]) => o.method !== "GET");
async function open(email, label) {
  const row = (await screen.findByRole("rowheader", { name: email })).closest("tr");
  const button = within(row).getByRole("button", { name: label });
  button.focus();fireEvent.click(button);
  return screen.getByRole("dialog");
}
function confirm(label) { fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: label })); }
async function fill(email = "nueva@sur.cl", password = "Contraseña de prueba 583!") {
  fireEvent.change(await screen.findByLabelText("Correo institucional"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Contraseña inicial"), { target: { value: password } });
}
const submit = () => fireEvent.submit(screen.getByRole("form"));
function interceptMutation(handler) {
  api.mockImplementation((path, o) => o.method !== "GET" ? handler(path, o) : json(path === U ? university : admins));
}

describe("Detalle y administradores", () => {
  it("muestra datos, estados, configuración y enlaces existentes", async () => {
    mount();await screen.findByRole("rowheader", { name: admins[0].email });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(university.name);
    expect(screen.getByText("sur.cl")).toBeTruthy();
    expect(screen.getByText("Habilitados")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Editar universidad" }).getAttribute("href")).toBe(`${detailPath}/editar`);
    expect(screen.getByRole("link", { name: /Registrar administrador/ }).getAttribute("href")).toBe(registerPath);
    expect(screen.getByText("2 cuentas registradas")).toBeTruthy();
    expect(screen.queryByLabelText("Contraseña inicial")).toBeNull();
  });
  it("muestra cero cuentas y contador singular", async () => {
    admins = [];mount();expect(await screen.findByText("No hay administradores registrados")).toBeTruthy();
    expect(screen.getByText("0 cuentas registradas")).toBeTruthy();
  });
  it("muestra una cuenta y configuración deshabilitada", async () => {
    admins = [admins[0]];university.uses_support_roles = false;mount();
    expect(await screen.findByText("1 cuenta registrada")).toBeTruthy();expect(screen.getByText("Deshabilitados")).toBeTruthy();
  });
  it("universidad inactiva impide alta, edición y reactivación pero permite desactivar y eliminar", async () => {
    university.is_active = false;mount();await screen.findByRole("rowheader", { name: admins[0].email });
    expect(screen.queryByRole("link", { name: /Registrar administrador|Editar universidad/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reactivar" })).toBeNull();
    expect(screen.getByRole("button", { name: "Eliminar" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Desactivar" })).toBeTruthy();
  });
  it("muestra carga del detalle sin formularios ni acciones prematuras", async () => {
    api.mockReturnValue(new Promise(() => {}));mount();expect(await screen.findByText("Cargando universidad…")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
  it("mantiene el detalle visible mientras carga el listado", async () => {
    api.mockImplementation(path => path === U ? json(university) : new Promise(() => {}));mount();
    expect(await screen.findByText("Cargando administradores…")).toBeTruthy();expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(university.name);
  });
  it("reintenta listado sin perder información institucional", async () => {
    api.mockImplementation(path => path === U ? json(university) : json({ detail: "Sin permiso temporal" }, 403));mount();
    expect(await screen.findByText("Sin permiso temporal")).toBeTruthy();
    api.mockImplementation(path => json(path === U ? university : admins));
    fireEvent.click(screen.getByRole("button", { name: "Reintentar administradores" }));
    expect(await screen.findByRole("rowheader", { name: admins[0].email })).toBeTruthy();
  });
  it.each([403, 404])("muestra error %s del detalle sin consultar cuentas", async status => {
    api.mockReturnValue(json({ detail: "Recurso no disponible" }, status));mount();
    expect(await screen.findByText("Recurso no disponible")).toBeTruthy();expect(api.mock.calls.some(([p]) => p === A)).toBe(false);
  });
  it("descarta respuestas al cambiar de universidad", async () => {
    let resolve;api.mockImplementation(path => path === U ? new Promise(r => { resolve = r; }) : json({ ...university, id: 8, name: "Otra universidad" }));
    mount();await screen.findByText("Cargando universidad…");
    await act(async () => { await router.navigate("/superadmin/universidades/8/administradores/nuevo"); });
    await screen.findByText("Otra universidad", { selector: "h2" });
    await act(async () => resolve(json(university)));
    expect(screen.queryByText(university.name, { selector: "h1" })).toBeNull();
  });
});

describe("Operaciones sobre cuentas", () => {
  it.each([["Desactivar", "Desactivar cuenta", 0, "deactivate", false], ["Reactivar", "Reactivar cuenta", 1, "activate", true]])("%s espera al servidor y evita duplicados", async (label, accept, index, action, active) => {
    let resolve;interceptMutation(() => new Promise(r => { resolve = r; }));mount();
    const account = admins[index];await open(account.email, label);confirm(accept);confirm("Procesando…");
    await waitFor(() => expect(mutations()).toHaveLength(1));expect(mutations()[0][0]).toBe(`${A}${account.id}/${action}/`);
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }).disabled).toBe(true);
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));expect(screen.getByRole("dialog")).toBeTruthy();
    await act(async () => resolve(json({ ...account, is_active: active })));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(screen.getByRole("rowheader", { name: account.email }).closest("tr")).getByText(active ? "Activa" : "Desactivada")).toBeTruthy();
  });
  it("explica desactivación de todos los roles y permite cancelar con Escape", async () => {
    mount();const dialog = await open(admins[0].email, "Desactivar");
    expect(dialog.textContent).toContain("cuenta completa");expect(dialog.textContent).toContain("demás roles");
    fireEvent(dialog, new Event("cancel", { cancelable: true }));expect(mutations()).toHaveLength(0);
    expect(document.activeElement.textContent).toBe("Desactivar");
  });
  it("elimina solo tras DELETE 204", async () => {
    let resolve;interceptMutation(() => new Promise(r => { resolve = r; }));mount();await open(admins[1].email, "Eliminar");confirm("Eliminar cuenta");
    expect(screen.getByRole("rowheader", { name: admins[1].email })).toBeTruthy();
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(mutations()[0][0]).toBe(`${A}3/`);expect(mutations()[0][1].method).toBe("DELETE");
    await act(async () => resolve(new Response(null, { status: 204 })));
    await waitFor(() => expect(screen.queryByRole("rowheader", { name: admins[1].email })).toBeNull());
  });
  it.each([
    ["Reactivar", "Reactivar cuenta", "La universidad está desactivada."],
    ["Eliminar", "Eliminar cuenta", "Primero hay que desactivar la cuenta."],
    ["Eliminar", "Eliminar cuenta", "La cuenta tiene otros roles; no se puede eliminar."],
    ["Eliminar", "Eliminar cuenta", "La cuenta tiene datos asociados; no se puede eliminar."],
  ])("conserva datos ante conflicto 409: %s / %s / %s", async (label, accept, message) => {
    interceptMutation(() => json({ detail: message }, 409));mount();await open(admins[1].email, label);confirm(accept);
    expect(await screen.findByText(message)).toBeTruthy();expect(screen.getByRole("rowheader", { name: admins[1].email })).toBeTruthy();
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: accept }).disabled).toBe(false);
  });
  it("presenta falta de permisos 403 sin cambiar estado", async () => {
    interceptMutation(() => json({}, 403));mount();await open(admins[0].email, "Desactivar");confirm("Desactivar cuenta");
    await screen.findByRole("alert");expect(within(screen.getByRole("rowheader", { name: admins[0].email }).closest("tr")).getByText("Activa")).toBeTruthy();
  });
  it("permite reintentar una operación tras error de red", async () => {
    interceptMutation(() => { throw new TypeError("offline"); });mount();await open(admins[0].email, "Desactivar");confirm("Desactivar cuenta");
    await screen.findByText(/Comprueba tu conexión/);interceptMutation(() => json({ ...admins[0], is_active: false }));confirm("Desactivar cuenta");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());expect(mutations()).toHaveLength(2);
  });
});

describe("Registro de administrador", () => {
  it("carga la universidad antes de habilitar el formulario", async () => {
    api.mockReturnValue(new Promise(() => {}));mount(registerPath);await screen.findByText("Cargando universidad…");expect(screen.queryByRole("form")).toBeNull();
  });
  it("bloquea la URL directa para una universidad desactivada", async () => {
    university.is_active = false;mount(registerPath);await screen.findByText(/está desactivada/);expect(screen.queryByRole("form")).toBeNull();expect(mutations()).toHaveLength(0);
  });
  it("registra contrato real una sola vez, conserva contraseña exacta y muestra éxito sin revelarla", async () => {
    let resolve;interceptMutation(() => new Promise(r => { resolve = r; }));mount(registerPath);
    const password = "  Clave preservada 88!  ";await fill("NUEVA@SUR.CL", password);submit();submit();
    await waitFor(() => expect(mutations()).toHaveLength(1));expect(mutations()[0][0]).toBe(A);
    expect(JSON.parse(mutations()[0][1].body)).toEqual({ email: "nueva@sur.cl", password });
    expect(screen.getByLabelText("Contraseña inicial").readOnly).toBe(true);
    await act(async () => resolve(json({ id: 6, email: "nueva@sur.cl", is_active: true }, 201)));
    expect(await screen.findByRole("heading", { name: "Administrador registrado" })).toBe(document.activeElement);
    expect(document.body.textContent).not.toContain(password);expect(screen.queryByLabelText("Contraseña inicial")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Volver al detalle" }));await screen.findByRole("table");expect(router.state.location.pathname).toBe(detailPath);
  });
  it.each(["persona@otra.cl", "persona@sub.sur.cl", "persona@sur.cl.otra.cl"])("rechaza dominio distinto %s sin solicitud", async email => {
    mount(registerPath);await fill(email);submit();expect(mutations()).toHaveLength(0);
    expect(screen.getByLabelText("Correo institucional").getAttribute("aria-invalid")).toBe("true");expect(screen.getByText("El correo debe ser del dominio sur.cl.")).toBeTruthy();
  });
  it("presenta validadores del servidor y conserva correo al corregir", async () => {
    interceptMutation(() => json({ email: ["Ya existe una cuenta con este correo."], password: ["La contraseña es demasiado común.", "La contraseña es completamente numérica."] }, 400));
    mount(registerPath);await fill();submit();await screen.findByText("Ya existe una cuenta con este correo.");
    expect(screen.getByText(/demasiado común.*completamente numérica/)).toBeTruthy();
    expect(screen.getByLabelText("Correo institucional").value).toBe("nueva@sur.cl");
    const field = screen.getByLabelText("Contraseña inicial");expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(field.getAttribute("minlength")).toBeNull();expect(field.getAttribute("pattern")).toBeNull();
    expect(field.getAttribute("aria-describedby").split(" ").every(id => document.getElementById(id))).toBe(true);
    interceptMutation(() => json({ email: "nueva@sur.cl" }, 201));submit();await screen.findByText("Administrador registrado");
  });
  it.each([409, 403])("muestra rechazo %s sin confirmar un alta", async status => {
    interceptMutation(() => json({ detail: "Registro rechazado por el servidor" }, status));mount(registerPath);await fill();submit();
    await screen.findByText("Registro rechazado por el servidor");expect(screen.queryByText("Administrador registrado")).toBeNull();
    expect(screen.getByRole("button", { name: "Registrar administrador" }).disabled).toBe(false);
  });
  it("gestiona errores de red y errores generales de validación", async () => {
    interceptMutation(() => { throw new TypeError("offline"); });mount(registerPath);await fill();submit();await screen.findByText(/Comprueba tu conexión/);
    interceptMutation(() => json({ non_field_errors: ["No se puede crear la cuenta."] }, 400));submit();await screen.findByText("No se puede crear la cuenta.");
  });
  it("enlaza desde el detalle al formulario y permite cancelar", async () => {
    mount();fireEvent.click(await screen.findByRole("link", { name: /Registrar administrador/ }));await screen.findByRole("form");
    expect(router.state.location.pathname).toBe(registerPath);fireEvent.click(screen.getByRole("link", { name: "Cancelar" }));await screen.findByRole("table");expect(router.state.location.pathname).toBe(detailPath);
  });
});

describe("Protección por rol", () => {
  it.each([[detailPath, "university_admin"], [registerPath, "university_admin"], [detailPath, "student"], [registerPath, null]])("deniega %s para %s", async (path, role) => {
    session = role ? { authenticated: true, user: { roles: [role], email: "persona@sur.cl", university: 1 } } : { authenticated: false };
    mount(path);await screen.findByRole("heading", { name: "Bienvenido a Berliné" });expect(api).not.toHaveBeenCalled();
  });
});

describe("Más acciones en detalle Ocean", () => {
  async function openMenu() {
    const trigger = await screen.findByRole("button", { name: "Más acciones" });
    trigger.focus();fireEvent.click(trigger);return trigger;
  }
  async function choose(label) {
    await openMenu();fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${label}`) }));
    return screen.getByRole("dialog");
  }
  it("ofrece solo desactivar para activas y restaura el foco al cancelar", async () => {
    mount();const trigger = await openMenu();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("menuitem")).toHaveLength(1);
    fireEvent.click(screen.getByRole("menuitem", { name: /^Desactivar universidad/ }));
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));
    expect(document.activeElement).toBe(trigger);expect(mutations()).toHaveLength(0);
  });
  it("soporta flechas, Home, End, Escape y Tab en universidad inactiva", async () => {
    university.is_active = false;mount();
    const trigger = await screen.findByRole("button", { name: "Más acciones" });
    fireEvent.keyDown(trigger, { key: "ArrowUp" });
    const items = screen.getAllByRole("menuitem");expect(items).toHaveLength(2);expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1], { key: "ArrowDown" });expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: "End" });expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1], { key: "Home" });expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: "Escape" });expect(screen.queryByRole("menu")).toBeNull();expect(document.activeElement).toBe(trigger);
    fireEvent.click(trigger);fireEvent.keyDown(screen.getAllByRole("menuitem")[0], { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();expect(document.activeElement).toBe(trigger);
  });
  it.each([[true, "Desactivar universidad", "deactivate"], [false, "Reactivar universidad", "activate"]])("actualiza detalle desde la respuesta real (%s)", async (active, label, action) => {
    university.is_active = active;interceptMutation((path, options) => {
      expect(path).toBe(`${U}${action}/`);expect(options.method).toBe("POST");return json({ ...university, is_active: !active });
    });
    mount();await choose(label);confirm(label);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.pathname).toBe(detailPath);expect(mutations()).toHaveLength(1);
    await openMenu();expect(screen.getByRole("menuitem", { name: new RegExp(`^${active ? "Reactivar" : "Desactivar"} universidad`) })).toBeTruthy();
  });
  it("espera DELETE, bloquea duplicados/Escape y vuelve al directorio solo tras éxito", async () => {
    university.is_active = false;let finish;
    api.mockImplementation((path, options) => options.method === "DELETE" ? new Promise(resolve => { finish = resolve; }) : json(path === U ? university : []));
    mount();await choose("Eliminar universidad");confirm("Eliminar universidad");confirm("Procesando…");
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(router.state.location.pathname).toBe(detailPath);expect(screen.getByRole("dialog").open).toBe(true);
    await waitFor(() => expect(mutations()).toHaveLength(1));
    await act(async () => finish(new Response(null, { status: 204 })));
    await waitFor(() => expect(router.state.location.pathname).toBe("/superadmin/universidades"));
    expect(mutations()[0][0]).toBe(U);
  });
  it("409 conserva diálogo, ruta y posibilidad de cancelar con foco seguro", async () => {
    university.is_active = false;interceptMutation(() => json({ detail: "No se puede eliminar: tiene información asociada." }, 409));
    mount();await choose("Eliminar universidad");confirm("Eliminar universidad");
    await screen.findByText("No se puede eliminar: tiene información asociada.");
    expect(router.state.location.pathname).toBe(detailPath);expect(screen.getByRole("dialog").open).toBe(true);
    expect(document.activeElement.contains(screen.getByRole("alert"))).toBe(true);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Más acciones" }));
  });
  it("no redirige desde una operación cuyo detalle se desmontó", async () => {
    university.is_active = false;let finish;interceptMutation(() => new Promise(resolve => { finish = resolve; }));
    mount();await choose("Eliminar universidad");confirm("Eliminar universidad");
    await waitFor(() => expect(mutations()).toHaveLength(1));
    await act(async () => router.navigate("/superadmin"));await act(async () => finish(new Response(null, { status: 204 })));
    expect(router.state.location.pathname).toBe("/superadmin");
  });
  it("revelar contraseña del administrador conserva el payload exacto", async () => {
    interceptMutation((path, options) => { expect(JSON.parse(options.body).password).toBe("  Clave visible 123!  ");return json({ email: "nueva@sur.cl" }, 201); });
    mount(registerPath);await fill("nueva@sur.cl", "  Clave visible 123!  ");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar contraseña" }));
    expect(mutations()).toHaveLength(0);expect(screen.getByLabelText("Contraseña inicial").type).toBe("text");
    submit();await screen.findByRole("heading", { name: "Administrador registrado" });expect(mutations()).toHaveLength(1);
  });
});
