import { installDialogMock } from "./test/dialog";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import App from "../../App";
import { platformRoutes } from "./routes";

const LIST_API = "/api/accounts/directorio/";
const UNIVERSITIES_API = "/api/institutions/universities/";
const LIST = "/superadmin/directorio";
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });

const SUR = { id: 1, name: "Universidad del Sur", domain: "sur.cl", is_active: true };
const NORTE = { id: 2, name: "Universidad del Norte", domain: "norte.cl", is_active: true };
const CERRADA = { id: 3, name: "Universidad Cerrada", domain: "cerrada.cl", is_active: false };
const brief = ({ id, name, is_active }) => ({ id, name, is_active });

let accounts, api, router;
installDialogMock();
beforeEach(() => {
  accounts = [
    { id: 10, email: "alfa@example.com", is_active: true, universities: [brief(CERRADA), brief(SUR)] },
    { id: 11, email: "zeta@example.com", is_active: false, universities: [brief(NORTE)] },
  ];
  api = vi.fn((path, options) => {
    if (options.method === "GET") return get(path);
    throw new Error(`Solicitud inesperada: ${options.method} ${path}`);
  });
  const session = { authenticated: true, user: { email: "superadmin@berline.cl", roles: ["superadmin"] } };
  vi.stubGlobal("fetch", vi.fn((path, options) => Promise.resolve().then(() => {
    if (path === "/api/health/") return json({ status: "ok" });
    if (path === "/api/accounts/session/") return json(session);
    return api(path, options);
  })));
});
afterEach(() => { cleanup(); router?.dispose(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function get(path) {
  if (path === LIST_API) return json(accounts);
  if (path === UNIVERSITIES_API) return json([SUR, NORTE, CERRADA]);
  if (path === `${LIST_API}10/`) return json(accounts[0]);
  throw new Error(`Solicitud inesperada: GET ${path}`);
}

function mount(path = LIST) {
  router = createMemoryRouter([{ path: "/", element: <App />, children: platformRoutes }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}

const mutations = () => api.mock.calls.filter(([, options]) => options.method !== "GET");
const bodyOf = (call) => JSON.parse(call[1].body);
function interceptMutation(handler) {
  api.mockImplementation((path, options) => (options.method !== "GET" ? handler(path, options) : get(path)));
}
const row = async (email) => (await screen.findByRole("cell", { name: email })).closest("tr");
const submit = () => fireEvent.submit(screen.getByRole("form"));
const checkbox = (name) => screen.getByRole("checkbox", { name });

describe("Lista de cuentas del Directorio", () => {
  it("muestra cada cuenta con sus universidades, su estado y sus acciones", async () => {
    mount();

    const alfa = await row("alfa@example.com");
    expect(within(alfa).getByText("Universidad Cerrada (desactivada), Universidad del Sur")).toBeTruthy();
    expect(within(alfa).getByText("Activa")).toBeTruthy();
    expect(within(alfa).getByRole("link", { name: "Editar" }).getAttribute("href")).toBe(`${LIST}/10/editar`);
    expect(within(alfa).getByRole("button", { name: "Desactivar" })).toBeTruthy();
    const zeta = await row("zeta@example.com");
    expect(within(zeta).getByText("Desactivada")).toBeTruthy();
    expect(within(zeta).getByRole("button", { name: "Reactivar" })).toBeTruthy();
    expect(screen.getByText("2 cuentas registradas")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Nuevo Directorio/ }).getAttribute("href")).toBe(`${LIST}/nuevo`);
    await waitFor(() => expect(document.title).toBe("Directorio · Berliné"));
  });

  it("el panel del SuperAdmin lleva a la lista", async () => {
    mount("/superadmin");

    const link = await screen.findByRole("link", { name: "Directorio" });
    expect(link.getAttribute("href")).toBe(LIST);
  });

  it("sin cuentas lo dice y ofrece registrar una", async () => {
    accounts = [];
    mount();

    expect(await screen.findByText("No hay cuentas del Directorio")).toBeTruthy();
    expect(screen.getByText("0 cuentas registradas")).toBeTruthy();
  });

  it("usa el singular con una cuenta", async () => {
    accounts = [accounts[0]];
    mount();

    expect(await screen.findByText("1 cuenta registrada")).toBeTruthy();
  });

  it("si no carga, lo dice y deja reintentar", async () => {
    let fail = true;
    api.mockImplementation((path) => (fail && path === LIST_API ? json({}, 500) : get(path)));
    mount();

    expect(await screen.findByText("No se pudieron cargar las cuentas del Directorio.")).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByRole("cell", { name: "alfa@example.com" })).toBeTruthy();
  });
});

describe("Desactivar y reactivar", () => {
  it.each([
    ["alfa@example.com", "Desactivar", "Desactivar cuenta", 10, "deactivate", false, "desactivada"],
    ["zeta@example.com", "Reactivar", "Reactivar cuenta", 11, "activate", true, "reactivada"],
  ])("%s: %s pide confirmación y actualiza la fila", async (email, label, accept, id, action, active, result) => {
    interceptMutation(() => json({ ...accounts.find((account) => account.id === id), is_active: active }));
    mount();
    fireEvent.click(within(await row(email)).getByRole("button", { name: label }));
    expect(within(screen.getByRole("dialog")).getByText(email)).toBeTruthy();

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: accept }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mutations()).toHaveLength(1);
    expect(mutations()[0][0]).toBe(`${LIST_API}${id}/${action}/`);
    expect(within(await row(email)).getByText(active ? "Activa" : "Desactivada")).toBeTruthy();
    expect(screen.getByText(`${email}: cuenta ${result} correctamente.`)).toBeTruthy();
  });

  it("si falla, lo dice en el diálogo y no cambia la fila", async () => {
    interceptMutation(() => json({ detail: "La cuenta de Directorio no existe." }, 404));
    mount();
    fireEvent.click(within(await row("alfa@example.com")).getByRole("button", { name: "Desactivar" }));

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Desactivar cuenta" }));

    expect(await within(screen.getByRole("dialog")).findByText("La cuenta de Directorio no existe.")).toBeTruthy();
    expect(within(await row("alfa@example.com")).getByText("Activa")).toBeTruthy();
  });

  it("cancelar no envía nada", async () => {
    mount();
    fireEvent.click(within(await row("alfa@example.com")).getByRole("button", { name: "Desactivar" }));

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mutations()).toHaveLength(0);
  });
});

describe("Registrar una cuenta del Directorio", () => {
  async function fill(email = "Director@Example.com") {
    fireEvent.change(await screen.findByLabelText("Correo"), { target: { value: email } });
    fireEvent.change(screen.getByLabelText("Contraseña inicial"), { target: { value: "Contraseña de prueba 583!" } });
  }

  it("ofrece solo las universidades activas", async () => {
    mount(`${LIST}/nuevo`);

    await screen.findByRole("form", { name: "Registrar Directorio" });
    expect(checkbox("Universidad del Sur")).toBeTruthy();
    expect(checkbox("Universidad del Norte")).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /Universidad Cerrada/ })).toBeNull();
  });

  it("registra la cuenta con sus universidades y vuelve a la lista con un aviso", async () => {
    interceptMutation(() => json({ id: 12, email: "director@example.com", is_active: true, universities: [brief(NORTE), brief(SUR)] }, 201));
    mount(`${LIST}/nuevo`);
    await fill();
    fireEvent.click(checkbox("Universidad del Sur"));
    fireEvent.click(checkbox("Universidad del Norte"));

    submit();

    expect(await screen.findByText("Directorio registrado: director@example.com.")).toBeTruthy();
    expect(router.state.location.pathname).toBe(LIST);
    expect(mutations()[0][0]).toBe(LIST_API);
    expect(mutations()[0][1].method).toBe("POST");
    expect(bodyOf(mutations()[0])).toEqual({ email: "director@example.com", password: "Contraseña de prueba 583!", universities: [1, 2] });
  });

  it("sin universidades no envía nada y lo dice", async () => {
    mount(`${LIST}/nuevo`);
    await fill();

    submit();

    expect(await screen.findByText("Elige al menos una universidad.")).toBeTruthy();
    expect(mutations()).toHaveLength(0);
  });

  it("muestra los errores del servidor en cada campo", async () => {
    interceptMutation(() => json({ email: ["Ya existe una cuenta con este correo."], password: ["La contraseña es muy corta."] }, 400));
    mount(`${LIST}/nuevo`);
    await fill();
    fireEvent.click(checkbox("Universidad del Sur"));

    submit();

    expect(await screen.findByText("Ya existe una cuenta con este correo.")).toBeTruthy();
    expect(screen.getByText("La contraseña es muy corta.")).toBeTruthy();
    expect(screen.getByText("Revisa los campos indicados para continuar.")).toBeTruthy();
    expect(router.state.location.pathname).toBe(`${LIST}/nuevo`);
  });

  it("sin conexión lo dice y deja intentar de nuevo", async () => {
    interceptMutation(() => { throw new TypeError("offline"); });
    mount(`${LIST}/nuevo`);
    await fill();
    fireEvent.click(checkbox("Universidad del Sur"));

    submit();

    expect(await screen.findByText(/Comprueba tu conexión/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Registrar Directorio" }).disabled).toBe(false);
  });

  it("si no hay universidades activas lo dice", async () => {
    api.mockImplementation((path) => (path === UNIVERSITIES_API ? json([CERRADA]) : get(path)));
    mount(`${LIST}/nuevo`);

    expect(await screen.findByText(/No hay universidades activas/)).toBeTruthy();
  });

  it("si no cargan las universidades, lo dice y deja reintentar", async () => {
    let fail = true;
    api.mockImplementation((path) => (fail && path === UNIVERSITIES_API ? json({}, 500) : get(path)));
    mount(`${LIST}/nuevo`);

    expect(await screen.findByText("No se pudieron cargar las universidades.")).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByRole("form", { name: "Registrar Directorio" })).toBeTruthy();
  });

  it("Cancelar vuelve a la lista", async () => {
    mount(`${LIST}/nuevo`);

    fireEvent.click(await screen.findByRole("link", { name: "Cancelar" }));

    expect(await screen.findByRole("cell", { name: "alfa@example.com" })).toBeTruthy();
    expect(router.state.location.pathname).toBe(LIST);
  });
});

describe("Editar las universidades de una cuenta", () => {
  it("marca sus universidades, incluida la desactivada, y no ofrece cambiar el correo ni la contraseña", async () => {
    mount(`${LIST}/10/editar`);

    await screen.findByRole("form", { name: "Editar Directorio" });
    expect(checkbox("Universidad del Sur").checked).toBe(true);
    expect(checkbox("Universidad Cerrada (desactivada)").checked).toBe(true);
    expect(checkbox("Universidad del Norte").checked).toBe(false);
    expect(screen.queryByLabelText("Correo")).toBeNull();
    expect(screen.queryByLabelText("Contraseña inicial")).toBeNull();
    await waitFor(() => expect(document.title).toBe("Editar Directorio · Berliné"));
  });

  it("guarda solo las universidades y vuelve a la lista con un aviso", async () => {
    interceptMutation(() => json({ ...accounts[0], universities: [brief(NORTE), brief(SUR)] }));
    mount(`${LIST}/10/editar`);
    await screen.findByRole("form", { name: "Editar Directorio" });
    fireEvent.click(checkbox("Universidad Cerrada (desactivada)"));
    fireEvent.click(checkbox("Universidad del Norte"));

    submit();

    expect(await screen.findByText("alfa@example.com: universidades actualizadas.")).toBeTruthy();
    expect(mutations()[0][0]).toBe(`${LIST_API}10/`);
    expect(mutations()[0][1].method).toBe("PATCH");
    expect(bodyOf(mutations()[0])).toEqual({ universities: [1, 2] });
  });

  it("muestra el error del servidor en las universidades", async () => {
    interceptMutation(() => json({ universities: ["Universidad del Norte está desactivada."] }, 400));
    mount(`${LIST}/10/editar`);
    await screen.findByRole("form", { name: "Editar Directorio" });
    fireEvent.click(checkbox("Universidad del Norte"));

    submit();

    expect(await screen.findByText("Universidad del Norte está desactivada.")).toBeTruthy();
    expect(screen.getByText("No se pudieron guardar los cambios")).toBeTruthy();
  });

  it("si la cuenta no existe, lo dice sin ofrecer reintentar", async () => {
    api.mockImplementation((path) => (path === `${LIST_API}99/` ? json({ detail: "La cuenta de Directorio no existe." }, 404) : get(path)));
    mount(`${LIST}/99/editar`);

    expect(await screen.findByText("La cuenta de Directorio no existe.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("si no carga por otro error, deja reintentar", async () => {
    let fail = true;
    api.mockImplementation((path) => (fail && path === `${LIST_API}10/` ? json({}, 500) : get(path)));
    mount(`${LIST}/10/editar`);

    expect(await screen.findByText("No se pudo cargar la cuenta.")).toBeTruthy();
    fail = false;
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Reintentar" })));

    expect(await screen.findByRole("form", { name: "Editar Directorio" })).toBeTruthy();
  });
});
