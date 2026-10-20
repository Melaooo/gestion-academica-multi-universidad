import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import App from "../../App";
import { platformRoutes } from "./routes";

const anonymous = { authenticated: false };
const superadmin = { authenticated: true, user: { email: "superadmin@berline.cl", roles: ["superadmin"], university: null } };
const institutional = { authenticated: true, user: { email: "admin@prueba.cl", roles: ["university_admin"], university: { id: 1, name: "Prueba" } } };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
let currentSession, loginResponse, logoutResponse, institutionalLogoutResponse, sessionResponse, routers;

function renderApp(path = "/superadmin/login") {
  const router = createMemoryRouter([{ path: "/", element: <App />, children: platformRoutes }], { initialEntries: [path] });
  routers.push(router);
  render(<RouterProvider router={router} />);
  return router;
}
async function submitLogin() {
  fireEvent.change(await screen.findByLabelText("Correo electrónico"), { target: { value: "superadmin@berline.cl" } });
  fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "clave-de-prueba" } });
  fireEvent.submit(screen.getByRole("form", { name: "Iniciar sesión como SuperAdmin" }));
}
const findHome = () => screen.findByRole("heading", { level: 1, name: "Panel de la plataforma" });
const findLogin = () => screen.findByRole("heading", { level: 1, name: "Administración de la plataforma" });
const canvas = () => within(document.getElementById("sga-content"));

beforeEach(() => {
  routers = [];
  currentSession = anonymous;
  loginResponse = () => json(superadmin);
  logoutResponse = () => new Response(null, { status: 204 });
  institutionalLogoutResponse = () => new Response(null, { status: 204 });
  sessionResponse = () => json(currentSession);
  document.cookie = "csrftoken=token-inicial; path=/";
  vi.stubGlobal("fetch", vi.fn((path) => {
    if (path === "/api/health/") return Promise.resolve(json({ status: "ok" }));
    if (path === "/api/accounts/session/") return Promise.resolve(sessionResponse());
    if (path === "/api/accounts/superadmin/login/") return Promise.resolve(loginResponse());
    if (path === "/api/accounts/superadmin/logout/") return Promise.resolve(logoutResponse());
    if (path === "/api/accounts/logout/") return Promise.resolve(institutionalLogoutResponse());
    if (path === "/api/institutions/universities/") return Promise.resolve(json([]));
    throw new Error(`Solicitud inesperada: ${path}`);
  }));
});
afterEach(() => {
  cleanup();
  routers.forEach((router) => router.dispose());
  document.cookie = "csrftoken=; Max-Age=0; path=/";
  vi.unstubAllGlobals();
});

describe("Acceso SuperAdmin", () => {
  it("envía credenciales, cookies y CSRF y navega al inicio", async () => {
    const router = renderApp();
    await submitLogin();
    await findHome();
    expect(router.state.location.pathname).toBe("/superadmin");
    expect(fetch).toHaveBeenCalledWith("/api/accounts/superadmin/login/", expect.objectContaining({
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json", "X-CSRFToken": "token-inicial" },
      body: JSON.stringify({ email: "superadmin@berline.cl", password: "clave-de-prueba" }),
    }));
    expect(screen.getByText("superadmin@berline.cl")).toBeTruthy();
  });
  it.each([[400, "Correo o contraseña incorrectos."], [429, "Demasiados intentos fallidos. Intenta de nuevo en 10 minutos."]])("muestra el error real %s sin iniciar sesión", async (status, detail) => {
    loginResponse = () => json({ detail }, status);
    const router = renderApp();
    await submitLogin();
    expect((await screen.findByRole("alert")).textContent).toContain(detail);
    expect(router.state.location.pathname).toBe("/superadmin/login");
    expect(screen.getByRole("button", { name: "Iniciar sesión" }).disabled).toBe(false);
  });
  it.each(["CSRF Failed: CSRF token missing.", "CSRF Failed: Origin checking failed."])("presenta un mensaje claro ante %s", async detail => {
    loginResponse = () => json({ detail }, 403);renderApp();await submitLogin();
    expect((await screen.findByRole("alert")).textContent).toContain("No pudimos validar la solicitud");
    expect(document.body.textContent).not.toContain("CSRF Failed:");
  });
  it("informa un fallo de conexión y permite reintentar", async () => {
    loginResponse = () => Promise.reject(new TypeError("Failed to fetch"));
    renderApp();
    await submitLogin();
    expect((await screen.findByRole("alert")).textContent).toContain("Comprueba tu conexión");
    loginResponse = () => json(superadmin);
    await submitLogin();
    await findHome();
  });
  it("informa un error 502 sin JSON", async () => {
    loginResponse = () => new Response("Bad Gateway", { status: 502 });
    renderApp();
    await submitLogin();
    expect((await screen.findByRole("alert")).textContent).toContain("No pudimos conectar");
  });
  it("asocia los errores de validación con sus campos", async () => {
    loginResponse = () => json({ email: ["Correo inválido."] }, 400);
    renderApp();
    await submitLogin();
    await screen.findAllByRole("alert");
    const input = screen.getByLabelText("Correo electrónico");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(input.getAttribute("aria-describedby")).textContent).toBe("Correo inválido.");
  });
  it("impide envíos duplicados mientras el login está pendiente", async () => {
    let resolveLogin;
    loginResponse = () => new Promise((resolve) => { resolveLogin = resolve; });
    renderApp();
    await submitLogin();
    fireEvent.submit(screen.getByRole("form"));
    expect(screen.getByRole("button", { name: "Iniciando sesión…" }).disabled).toBe(true);
    expect(fetch.mock.calls.filter(([path]) => path.endsWith("superadmin/login/"))).toHaveLength(1);
    await act(async () => resolveLogin(json(superadmin)));
    await findHome();
  });
  it("redirige al SuperAdmin que ya tiene sesión", async () => {
    currentSession = superadmin;
    const router = renderApp();
    await findHome();
    expect(router.state.location.pathname).toBe("/superadmin");
  });
  it.each([anonymous, institutional])("protege las rutas ante una sesión sin rol SuperAdmin: %j", async (session) => {
    currentSession = session;
    const router = renderApp("/superadmin/universidades");
    await findLogin();
    expect(router.state.location.pathname).toBe("/superadmin/login");
    expect(fetch.mock.calls.some(([path]) => path === "/api/institutions/universities/")).toBe(false);
  });
  it("muestra la carga inicial y permite recuperar un fallo al comprobar sesión", async () => {
    let rejectSession;
    sessionResponse = () => new Promise((resolve, reject) => { rejectSession = reject; });
    renderApp();
    expect(screen.getByRole("status").textContent).toBe("Comprobando tu sesión…");
    await act(async () => rejectSession(new TypeError("Failed to fetch")));
    await screen.findByText("No pudimos comprobar tu sesión");
    expect(screen.queryByRole("form")).toBeNull();
    sessionResponse = () => json(anonymous);
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    await findLogin();
  });
});


describe("Marco y navegación", () => {
  beforeEach(() => { currentSession = superadmin; });
  it("dibuja el área dentro del marco con el panel de Administración y conserva la sesión al navegar", async () => {
    const router = renderApp("/superadmin");
    await findHome();
    const nav = screen.getByRole("navigation", { name: "Administración" });
    fireEvent.click(within(nav).getByRole("link", { name: "Universidades" }));
    await screen.findByText("No hay universidades registradas.");
    expect(router.state.location.pathname).toBe("/superadmin/universidades");
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Universidades"));
    expect(screen.getByRole("button", { name: "Salir" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement.id).toBe("superadmin-content"));
    expect(within(nav).getByRole("link", { name: "Universidades" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "Panel" }).getAttribute("aria-current")).toBeNull();
  });
  it("los accesos rápidos llevan a las rutas existentes", async () => {
    const router = renderApp("/superadmin");
    const register = await screen.findByRole("link", { name: /Registrar universidad/ });
    expect(screen.getByRole("link", { name: /Gestionar administradores/ }).getAttribute("href")).toBe("/superadmin/universidades");
    fireEvent.click(register);
    await screen.findByRole("heading", { level: 1, name: "Registrar universidad" });
    expect(router.state.location.pathname).toBe("/superadmin/universidades/nueva");
  });
  it("muestra las métricas reales de universidades", async () => {
    renderApp("/superadmin");
    await findHome();
    await waitFor(() => expect(canvas().getAllByText("0")).toHaveLength(3));
  });
  it("cierra sesión desde el panel con el endpoint SuperAdmin y el token CSRF actual", async () => {
    const router = renderApp("/superadmin");
    await findHome();
    document.cookie = "csrftoken=token-rotado; path=/";
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    await findLogin();
    expect(fetch).toHaveBeenCalledWith("/api/accounts/superadmin/logout/", expect.objectContaining({ method: "POST", credentials: "include", headers: { "X-CSRFToken": "token-rotado" } }));
    await act(async () => router.navigate("/superadmin"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/superadmin/login"));
  });
  it("cierra sesión desde una ruta hija con el botón Salir del marco", async () => {
    const router = renderApp("/superadmin/universidades");
    await screen.findByText("No hay universidades registradas.");
    document.cookie = "csrftoken=token-rotado; path=/";
    fireEvent.click(screen.getByRole("button", { name: "Salir" }));
    await findLogin();
    expect(router.state.location.pathname).toBe("/superadmin/login");
    expect(fetch).toHaveBeenCalledWith("/api/accounts/superadmin/logout/", expect.objectContaining({ method: "POST", credentials: "include", headers: { "X-CSRFToken": "token-rotado" } }));
  });
  it("mantiene la sesión si Salir no llega al servidor, muestra el error en el marco y permite reintentar", async () => {
    logoutResponse = () => Promise.reject(new TypeError("Failed to fetch"));
    const router = renderApp("/superadmin/universidades");
    await screen.findByText("No hay universidades registradas.");
    fireEvent.click(screen.getByRole("button", { name: "Salir" }));
    expect((await canvas().findByRole("alert")).textContent).toContain("No se pudo confirmar el cierre de sesión");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(router.state.location.pathname).toBe("/superadmin/universidades");
    logoutResponse = () => new Response(null, { status: 204 });
    fireEvent.click(screen.getByRole("button", { name: "Salir" }));
    await findLogin();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("cierra la sesión local con Salir si el servidor responde con un error", async () => {
    logoutResponse = () => json({ detail: "Las credenciales de autenticación no se proveyeron." }, 403);
    const router = renderApp("/superadmin/universidades");
    await screen.findByText("No hay universidades registradas.");
    fireEvent.click(screen.getByRole("button", { name: "Salir" }));
    await findLogin();
    expect(router.state.location.pathname).toBe("/superadmin/login");
  });
  it("mantiene la sesión institucional si Cerrar sesión no llega al servidor", async () => {
    currentSession = institutional;
    institutionalLogoutResponse = () => Promise.reject(new TypeError("Failed to fetch"));
    const router = renderApp("/inicio");
    fireEvent.click(await screen.findByRole("button", { name: "Cerrar sesión" }));
    expect((await canvas().findByRole("alert")).textContent).toContain("Comprueba tu conexión");
    expect(router.state.location.pathname).toBe("/inicio");
    await waitFor(() => expect(canvas().getByRole("button", { name: "Cerrar sesión" }).disabled).toBe(false));
  });
  it("mantiene la sesión local ante un logout fallido y permite reintentar", async () => {
    logoutResponse = () => Promise.reject(new TypeError("Failed to fetch"));
    const router = renderApp("/superadmin");
    fireEvent.click(await screen.findByRole("button", { name: "Cerrar sesión" }));
    expect((await screen.findByRole("alert")).textContent).toContain("No se pudo confirmar el cierre");
    expect(router.state.location.pathname).toBe("/superadmin");
    logoutResponse = () => new Response(null, { status: 204 });
    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));
    await findLogin();
  });
  it("bloquea el logout mientras está pendiente", async () => {
    let resolveLogout;
    logoutResponse = () => new Promise((resolve) => { resolveLogout = resolve; });
    renderApp("/superadmin");
    fireEvent.click(await screen.findByRole("button", { name: "Cerrar sesión" }));
    const button = screen.getByRole("button", { name: "Cerrando sesión…" });
    fireEvent.click(button);
    expect(button.disabled).toBe(true);
    expect(fetch.mock.calls.filter(([path]) => path.endsWith("superadmin/logout/"))).toHaveLength(1);
    await act(async () => resolveLogout(new Response(null, { status: 204 })));
    await findLogin();
  });
  it("muestra a un usuario institucional el panel de su universidad y no el de Administración", async () => {
    currentSession = institutional;
    renderApp("/inicio");
    await screen.findByRole("navigation", { name: "Prueba" });
    expect(screen.queryByRole("navigation", { name: "Administración" })).toBeNull();
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Panel"));
    expect(canvas().getByRole("link", { name: "Mi universidad" })).toBeTruthy();
  });
});
