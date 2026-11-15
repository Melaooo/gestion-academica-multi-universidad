import { installDialogMock } from "./test/dialog";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import App from "../../App";
import { platformRoutes } from "./routes";

const URL = "/api/institutions/universities/";
const active = { id: 1, name: "Universidad Austral", domain: "austral.cl", is_active: true, uses_support_roles: true };
const inactive = { id: 2, name: "Universidad del Norte", domain: "norte.cl", is_active: false, uses_support_roles: false };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let rows, session, api, router;
installDialogMock();
beforeEach(() => {
  rows = [{ ...active }, { ...inactive }];
  session = { authenticated: true, user: { email: "superadmin@berline.cl", roles: ["superadmin"], university: null } };
  api = vi.fn((path, options) => {
    if (path === URL && options.method === "GET") return json(rows);
    if (path === `${URL}1/` && options.method === "GET") return json(rows[0]);
    throw new Error(`Solicitud inesperada: ${options.method} ${path}`);
  });
  vi.stubGlobal("fetch", vi.fn((path, options) => Promise.resolve().then(() => {
    if (path === "/api/health/") return json({ status: "ok" });
    if (path === "/api/accounts/session/") return json(session);
    return api(path, options);
  })));
});
afterEach(() => { cleanup(); router?.dispose(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function mount(path = "/superadmin/universidades") {
  router = createMemoryRouter([{ path: "/", element: <App />, children: platformRoutes }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}
const getRow = (name) => screen.getByRole("cell", { name }).closest("tr");
const bodyRows = () => screen.getAllByRole("row").slice(1);
const mutations = () => api.mock.calls.filter(([, options]) => options.method !== "GET");
async function loaded() { await screen.findByRole("cell", { name: active.name }); }
async function openAction(name, action) {
  await screen.findByRole("cell", { name });
  const button = within(getRow(name)).getByRole("button", { name: action });
  button.focus();
  fireEvent.click(button);
  return screen.getByRole("dialog");
}
function confirm(label) { fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: label })); }
async function fillForm(name = "Universidad del Sur", domain = "sur.cl") {
  fireEvent.change(await screen.findByLabelText("Nombre"), { target: { value: name } });
  fireEvent.change(screen.getByLabelText("Dominio institucional"), { target: { value: domain } });
}
const submit = () => fireEvent.submit(screen.getByRole("form"));

describe("Directorio de universidades", () => {
  it("usa singular y plural según la cantidad total", async () => {
    rows = [active];mount();await loaded();
    expect(screen.getByText("1 de 1 universidad")).toBeTruthy();
    rows = [active, inactive];fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
    expect(await screen.findByText("2 de 2 universidades")).toBeTruthy();
  });

  it("muestra datos reales y acciones según el estado", async () => {
    mount(); await loaded();
    expect(screen.getByText("austral.cl")).toBeTruthy();
    expect(within(getRow(active.name)).getByRole("link", { name: "Editar" }).getAttribute("href")).toBe("/superadmin/universidades/1/editar");
    expect(within(getRow(active.name)).queryByRole("button", { name: "Eliminar" })).toBeNull();
    expect(within(getRow(inactive.name)).queryByRole("link", { name: "Editar" })).toBeNull();
    expect(within(getRow(inactive.name)).getByRole("button", { name: "Reactivar" })).toBeTruthy();
  });
  it("busca localmente por nombre y dominio, combinando los filtros", async () => {
    mount(); await loaded();
    const search = screen.getByLabelText("Buscar universidad");
    fireEvent.change(search, { target: { value: "  AUSTRAL  " } });
    expect(screen.queryByRole("cell", { name: inactive.name })).toBeNull();
    fireEvent.change(search, { target: { value: "norte.cl" } });
    expect(screen.queryByRole("cell", { name: active.name })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Activas/ }));
    expect(screen.getByText("No encontramos coincidencias")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Desactivadas/ }));
    expect(screen.getByRole("cell", { name: inactive.name })).toBeTruthy();
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /^Todas/ }));
    expect(bodyRows()).toHaveLength(2);
    expect(api).toHaveBeenCalledTimes(1);
  });
  it("distingue un listado vacío de una búsqueda sin resultados", async () => {
    rows = []; mount();
    await screen.findByText("No hay universidades registradas.");
    expect(screen.queryByRole("button", { name: "Limpiar búsqueda y filtros" })).toBeNull();
  });
  it("limpia la búsqueda y los filtros", async () => {
    mount(); await loaded();
    fireEvent.change(screen.getByLabelText("Buscar universidad"), { target: { value: "inexistente" } });
    fireEvent.click(screen.getByRole("button", { name: "Limpiar búsqueda y filtros" }));
    expect(bodyRows()).toHaveLength(2);
  });
  it("muestra carga, error de red y permite recuperar la consulta", async () => {
    let reject;
    api.mockImplementationOnce(() => new Promise((resolve, fail) => { reject = fail; }));
    mount(); await screen.findByText("Cargando universidades…");
    await waitFor(() => expect(reject).toBeTypeOf("function"));
    await act(async () => reject(new TypeError("Network error")));
    expect((await screen.findByRole("alert")).textContent).toContain("No se pudieron cargar");
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await loaded();
  });
  it("conserva los filtros al actualizar los datos", async () => {
    mount(); await loaded();
    fireEvent.click(screen.getByRole("button", { name: /^Desactivadas/ }));
    fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
    await screen.findByRole("cell", { name: inactive.name });
    expect(screen.queryByRole("cell", { name: active.name })).toBeNull();
    expect(api).toHaveBeenCalledTimes(2);
  });
});

describe("Acciones administrativas", () => {
  it("recorre los botones del diálogo con Tab y Shift+Tab sin salir al fondo", async () => {
    mount();
    const dialog = await openAction(active.name, "Desactivar");
    const cancel = within(dialog).getByRole("button", { name: "Cancelar" });
    const accept = within(dialog).getByRole("button", { name: "Desactivar universidad" });
    fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(accept);
    fireEvent.keyDown(accept, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);
  });

  it("cancelar o pulsar Escape no envía ninguna operación y restaura el foco", async () => {
    mount();
    const dialog = await openAction(active.name, "Desactivar");
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancelar" }));
    fireEvent(dialog, new Event("cancel", { bubbles: false, cancelable: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(within(getRow(active.name)).getByRole("button", { name: "Desactivar" }));
    expect(mutations()).toHaveLength(0);
  });
  it.each([
    ["Desactivar", active, "deactivate", false, "desactivada"],
    ["Reactivar", inactive, "activate", true, "reactivada"],
  ])("%s actualiza solo después de una respuesta real y bloquea duplicados", async (label, item, action, isActive, result) => {
    mount(); await loaded();
    let resolve;
    api.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await openAction(item.name, label);
    confirm(`${label} universidad`);
    await waitFor(() => expect(resolve).toBeTypeOf("function"));
    expect(within(getRow(item.name)).getByText(item.is_active ? "Activa" : "Desactivada")).toBeTruthy();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Procesando…" }).disabled).toBe(true);
    expect(within(dialog).getByRole("button", { name: "Cancelar" }).disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Procesando…" }));
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(mutations()).toHaveLength(1);
    expect(mutations()[0][0]).toBe(`${URL}${item.id}/${action}/`);
    await act(async () => resolve(json({ ...item, is_active: isActive })));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText(`${item.name}: universidad ${result} correctamente.`)).toBeTruthy();
    expect(within(getRow(item.name)).getByText(isActive ? "Activa" : "Desactivada")).toBeTruthy();
  });
  it("elimina una universidad desactivada únicamente tras el 204", async () => {
    mount(); await loaded();
    let resolve;
    api.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await openAction(inactive.name, "Eliminar");
    confirm("Eliminar universidad");
    await waitFor(() => expect(resolve).toBeTypeOf("function"));
    expect(screen.getByRole("cell", { name: inactive.name })).toBeTruthy();
    await act(async () => resolve(new Response(null, { status: 204 })));
    await waitFor(() => expect(screen.queryByRole("cell", { name: inactive.name })).toBeNull());
    expect(mutations()[0][1].method).toBe("DELETE");
    await waitFor(() => expect(document.activeElement.id).toBe("superadmin-content"));
  });
  it.each([
    ["Eliminar", "La universidad tiene datos asociados; no se puede eliminar."],
    ["Eliminar", "Primero hay que desactivar la universidad."],
    ["Reactivar", "Ya existe una universidad activa con este nombre."],
  ])("muestra 409 al %s y conserva los datos: %s", async (label, detail) => {
    mount(); await loaded();
    api.mockImplementationOnce(() => json({ detail }, 409));
    await openAction(inactive.name, label);
    confirm(`${label} universidad`);
    expect((await screen.findByRole("alert")).textContent).toBe(detail);
    expect(screen.getByRole("cell", { name: inactive.name })).toBeTruthy();
    expect(within(getRow(inactive.name)).getByText("Desactivada")).toBeTruthy();
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: `${label} universidad` }).disabled).toBe(false);
  });
  it("conserva los datos ante un fallo de conexión y permite reintentar la acción", async () => {
    mount(); await loaded();
    api.mockRejectedValueOnce(new TypeError("Network error"));
    await openAction(active.name, "Desactivar"); confirm("Desactivar universidad");
    await screen.findByRole("alert");
    expect(within(getRow(active.name)).getByText("Activa")).toBeTruthy();
    api.mockImplementationOnce(() => json({ ...active, is_active: false }));
    confirm("Desactivar universidad");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("Registro de universidad", () => {
  it("envía el contrato existente una sola vez y presenta confirmación del resultado", async () => {
    let resolve;
    api.mockImplementation(() => new Promise((done) => { resolve = done; }));
    mount("/superadmin/universidades/nueva"); await fillForm("Universidad del Sur", "SUR.CL");
    submit(); submit();
    await waitFor(() => expect(resolve).toBeTypeOf("function"));
    expect(screen.getByRole("button", { name: "Guardando…" }).disabled).toBe(true);
    expect(screen.queryByRole("link", { name: "Cancelar" })).toBeNull();
    expect(mutations()).toHaveLength(1);
    expect(JSON.parse(mutations()[0][1].body)).toEqual({ name: "Universidad del Sur", domain: "sur.cl", palette: "terracotta" });
    await act(async () => resolve(json({ id: 3, name: "Universidad del Sur", domain: "sur.cl", is_active: true }, 201)));
    const heading = await screen.findByRole("heading", { name: "Universidad registrada" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByRole("link", { name: "Ver universidad" }).getAttribute("href")).toBe("/superadmin/universidades/3");
    expect(screen.getByRole("link", { name: "Volver al listado" })).toBeTruthy();
  });
  it("expone restricciones nativas y rechaza campos compuestos solo por espacios", async () => {
    mount("/superadmin/universidades/nueva"); await fillForm("   ", "   ");
    expect(screen.getByLabelText("Nombre").required).toBe(true);
    expect(screen.getByLabelText("Nombre").maxLength).toBe(200);
    expect(screen.getByLabelText("Dominio institucional").maxLength).toBe(253);
    submit(); await screen.findAllByRole("alert");
    expect(mutations()).toHaveLength(0);
  });
  it("muestra errores de unicidad y dominio asociados a los campos, conservando sus valores", async () => {
    api.mockImplementation(() => json({ name: ["Ya existe una universidad activa con este nombre."], domain: ["Introduzca un nombre de dominio válido."] }, 400));
    mount("/superadmin/universidades/nueva"); await fillForm("Universidad del Sur", "https://sur.cl"); submit();
    await screen.findAllByRole("alert");
    const input = screen.getByLabelText("Dominio institucional");
    expect(input.value).toBe("https://sur.cl");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const errorId = input.getAttribute("aria-describedby").split(" ").at(-1);
    expect(document.getElementById(errorId).textContent).toContain("dominio válido");
    expect(screen.getByRole("button", { name: "Registrar universidad" }).disabled).toBe(false);
  });
  it("muestra un error de red sin anunciar éxito", async () => {
    api.mockRejectedValue(new TypeError("Network error"));
    mount("/superadmin/universidades/nueva"); await fillForm(); submit();
    expect((await screen.findByRole("alert")).textContent).toContain("Comprueba tu conexión");
    expect(screen.queryByRole("heading", { name: "Universidad registrada" })).toBeNull();
  });
});

describe("Edición SuperAdmin e integración institucional", () => {
  it("carga datos y guarda nombre/configuración sin confirmar un dominio que no cambió", async () => {
    mount("/superadmin/universidades/1/editar");
    await screen.findByDisplayValue(active.name);
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Nuevo nombre" } });
    fireEvent.click(screen.getByLabelText("Usa ayudantes y correctores"));
    api.mockImplementationOnce((path, options) => json({ ...active, ...JSON.parse(options.body) }));
    submit();
    await screen.findByRole("heading", { name: "Cambios guardados" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mutations()[0][0]).toBe(`${URL}1/`);
    expect(mutations()[0][1].method).toBe("PATCH");
    expect(JSON.parse(mutations()[0][1].body)).toEqual({
      name: "Nuevo nombre",
      domain: "austral.cl",
      uses_support_roles: false,
      min_attendance: 70,
      palette: "terracotta",
    });
  });
  it("exige confirmar el cambio de dominio, permite cancelar y evita dobles PATCH", async () => {
    mount("/superadmin/universidades/1/editar"); await screen.findByDisplayValue(active.name);
    fireEvent.change(screen.getByLabelText("Dominio institucional"), { target: { value: "nuevo.cl" } });
    submit();
    expect(screen.getByRole("dialog").textContent).toContain("@nuevo.cl");
    expect(mutations()).toHaveLength(0);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));
    expect(mutations()).toHaveLength(0);
    expect(screen.getByLabelText("Dominio institucional").value).toBe("nuevo.cl");
    let resolve;
    api.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    submit(); confirm("Cambiar dominio y guardar");
    await waitFor(() => expect(resolve).toBeTypeOf("function"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Procesando…" }));
    expect(mutations()).toHaveLength(1);
    await act(async () => resolve(json({ ...active, domain: "nuevo.cl" })));
    await screen.findByRole("heading", { name: "Cambios guardados" });
  });
  it("presenta los errores del cambio de dominio en el formulario para corregirlos", async () => {
    mount("/superadmin/universidades/1/editar"); await screen.findByDisplayValue(active.name);
    fireEvent.change(screen.getByLabelText("Dominio institucional"), { target: { value: "norte.cl" } });
    api.mockImplementationOnce(() => json({ domain: ["Ya existe una universidad con este dominio."] }, 400));
    submit(); confirm("Cambiar dominio y guardar"); await screen.findAllByRole("alert");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByLabelText("Dominio institucional").getAttribute("aria-invalid")).toBe("true");
  });
  it("no ofrece editar una universidad que ya está desactivada", async () => {
    rows[0].is_active = false;
    mount("/superadmin/universidades/1/editar");
    await screen.findByRole("heading", { name: "Esta universidad está desactivada" });
    expect(screen.queryByRole("form")).toBeNull();
  });
  it("muestra el conflicto si la universidad fue desactivada mientras se editaba", async () => {
    mount("/superadmin/universidades/1/editar"); await screen.findByDisplayValue(active.name);
    api.mockImplementationOnce(() => json({ detail: "La universidad está desactivada." }, 409));
    submit();
    expect((await screen.findByRole("alert")).textContent).toContain("La universidad está desactivada.");
    expect(screen.queryByRole("heading", { name: "Cambios guardados" })).toBeNull();
  });
  it("informa 404 sin montar el formulario", async () => {
    api.mockImplementationOnce(() => json({ detail: "La universidad no existe." }, 404));
    mount("/superadmin/universidades/1/editar");
    expect((await screen.findByRole("alert")).textContent).toContain("La universidad no existe.");
    expect(screen.queryByRole("form")).toBeNull();
  });
  it("descarta una respuesta vieja al cambiar de universidad", async () => {
    let resolve;
    api.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    mount("/superadmin/universidades/1/editar");
    await waitFor(() => expect(resolve).toBeTypeOf("function"));
    api.mockImplementationOnce(() => json({ ...inactive, is_active: true }));
    await act(async () => router.navigate("/superadmin/universidades/2/editar"));
    await screen.findByDisplayValue(inactive.name);
    await act(async () => resolve(json(active)));
    expect(screen.getByLabelText("Nombre").value).toBe(inactive.name);
  });
  it("preserva el formulario institucional y su confirmación de dominio", async () => {
    session = { authenticated: true, user: { email: "admin@austral.cl", roles: ["university_admin"], university: { id: 1, name: active.name } } };
    mount("/mi-universidad"); await screen.findByDisplayValue(active.name);
    expect(screen.queryByRole("form", { name: "Editar universidad" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Dominio institucional"), { target: { value: "nuevo.cl" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    // El cambio de dominio se confirma en el diálogo del sistema; cancelar no guarda nada.
    const dialog = await screen.findByRole("dialog", { name: `¿Cambiar el dominio de ${active.name}?` });
    expect(dialog.textContent).toContain("@nuevo.cl");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mutations()).toHaveLength(0);
  });
  it("el Admin de Universidad cambia la asistencia mínima de su universidad (E7-03)", async () => {
    session = { authenticated: true, user: { email: "admin@austral.cl", roles: ["university_admin"], university: { id: 1, name: active.name } } };
    mount("/mi-universidad"); await screen.findByDisplayValue(active.name);
    const field = screen.getByLabelText("Asistencia mínima (%)");
    expect(field.value).toBe("70");
    fireEvent.change(field, { target: { value: "75" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(JSON.parse(mutations()[0][1].body)).toEqual({ name: active.name, domain: "austral.cl", uses_support_roles: true, min_attendance: 75, palette: "terracotta" });
  });
});

describe("Protección por rol", () => {
  it.each(["/superadmin/universidades", "/superadmin/universidades/nueva", "/superadmin/universidades/1/editar"])("rechaza el acceso institucional a %s sin consultar universidades", async (path) => {
    session = { authenticated: true, user: { email: "admin@austral.cl", roles: ["university_admin"], university: { id: 1 } } };
    mount(path);
    await screen.findByRole("heading", { level: 1, name: "Administración de la plataforma" });
    expect(api).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/superadmin/login");
  });
});
