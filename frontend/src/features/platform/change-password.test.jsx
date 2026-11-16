import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

import App from "../../App";
import { railFor, roleFor } from "../../components/navigation";
import { platformRoutes } from "./routes";

// E1-29 · Cambiar mi contraseña: pantalla, acceso desde la navegación y aviso tras el login.
const PASSWORD_URL = "/api/accounts/password/";
const university = { id: 1, name: "Universidad de Prueba", uses_support_roles: true };
const professor = { authenticated: true, user: { email: "profesor@prueba.cl", roles: ["professor"], university, faculty: null, program: null } };
const superadmin = { authenticated: true, user: { email: "superadmin@example.com", roles: ["superadmin"], university: null, faculty: null, program: null } };
const directorio = { authenticated: true, user: { email: "directorio@example.com", roles: ["directorio"], university: null, faculty: null, program: null } };
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
let session, api, router;

beforeEach(() => {
  session = professor;
  api = vi.fn((path, options) => {
    if (path === "/api/accounts/login/") return json(professor);
    if (path === PASSWORD_URL) return new Response(null, { status: 204 });
    if (options.method === "GET") return json([]);
    throw new Error(`Solicitud inesperada: ${options.method} ${path}`);
  });
  vi.stubGlobal("fetch", vi.fn((path, options) => Promise.resolve().then(() => (path === "/api/accounts/session/" ? json(session) : api(path, options)))));
});
afterEach(() => { cleanup(); router?.dispose(); vi.unstubAllGlobals(); });

function mount(path) {
  router = createMemoryRouter([{ path: "/", element: <App />, children: platformRoutes }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}

async function login() {
  session = { authenticated: false };
  mount("/login");
  fireEvent.change(await screen.findByLabelText("Correo institucional"), { target: { value: "profesor@prueba.cl" } });
  fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "admin-prueba" } });
  fireEvent.click(screen.getByRole("button", { name: "Iniciar sesión" }));
  return screen.findByText("Te recomendamos cambiar tu contraseña");
}

async function fill({ current = "admin-prueba", next = "otra clave segura 456", confirmation = next } = {}) {
  fireEvent.change(await screen.findByLabelText("Contraseña actual"), { target: { value: current } });
  fireEvent.change(screen.getByLabelText("Nueva contraseña"), { target: { value: next } });
  fireEvent.change(screen.getByLabelText("Confirmar nueva contraseña"), { target: { value: confirmation } });
  fireEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
}

describe("aviso tras el inicio de sesión institucional", () => {
  it("invita a cambiar la contraseña y se puede omitir", async () => {
    const prompt = (await login()).closest(".sga-notice");
    expect(router.state.location.pathname).toBe("/inicio");

    fireEvent.click(within(prompt).getByRole("button", { name: "Omitir" }));

    await waitFor(() => expect(screen.queryByText("Te recomendamos cambiar tu contraseña")).toBeNull());
    expect(router.state.location.pathname).toBe("/inicio");
    expect(router.state.location.state).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Panel" })).toBeTruthy();
  });

  it("lleva a la pantalla de cambio de contraseña", async () => {
    const prompt = (await login()).closest(".sga-notice");

    fireEvent.click(within(prompt).getByRole("link", { name: "Cambiar contraseña" }));

    await screen.findByLabelText("Contraseña actual");
    expect(router.state.location.pathname).toBe("/mi-cuenta/contrasena");
  });

  it("no aparece al volver al panel con la sesión ya iniciada", async () => {
    mount("/inicio");

    await screen.findByRole("heading", { level: 1, name: "Panel" });
    expect(screen.queryByText("Te recomendamos cambiar tu contraseña")).toBeNull();
  });
});

describe("pantalla Cambiar mi contraseña", () => {
  it("se abre desde Cuenta en la navegación", async () => {
    mount("/inicio");

    fireEvent.click(await screen.findByRole("link", { name: "Cuenta" }));

    await screen.findByLabelText("Contraseña actual");
    expect(screen.getByRole("heading", { level: 1, name: "Cambiar mi contraseña" })).toBeTruthy();
  });

  it("envía la contraseña actual, la nueva y su confirmación, y limpia el formulario", async () => {
    mount("/mi-cuenta/contrasena");

    await fill();

    await screen.findByText("Contraseña cambiada");
    const [path, options] = api.mock.calls.find(([url]) => url === PASSWORD_URL);
    expect(path).toBe(PASSWORD_URL);
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual({
      current_password: "admin-prueba",
      new_password: "otra clave segura 456",
      new_password_confirmation: "otra clave segura 456",
    });
    expect(screen.getByLabelText("Contraseña actual").value).toBe("");
    expect(screen.getByLabelText("Nueva contraseña").value).toBe("");
    expect(router.state.location.pathname).toBe("/mi-cuenta/contrasena");
  });

  it("muestra los errores de la API en su campo y enfoca el primero", async () => {
    api.mockImplementation((path, options) =>
      path === PASSWORD_URL
        ? json({ current_password: ["La contraseña actual no es correcta."], new_password_confirmation: ["La confirmación no coincide con la nueva contraseña."] }, 400)
        : json([], options.method === "GET" ? 200 : 405),
    );
    mount("/mi-cuenta/contrasena");

    await fill({ current: "otra", confirmation: "distinta" });

    await screen.findByText("La contraseña actual no es correcta.");
    const current = screen.getByLabelText("Contraseña actual");
    expect(current.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText("Confirmar nueva contraseña").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByLabelText("Nueva contraseña").getAttribute("aria-invalid")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(current));
    expect(screen.queryByText("Contraseña cambiada")).toBeNull();
  });

  it("si la solicitud no llega, lo dice sin perder lo escrito", async () => {
    api.mockImplementation((path) => {
      if (path === PASSWORD_URL) throw new TypeError("offline");
      return json([]);
    });
    mount("/mi-cuenta/contrasena");

    await fill();

    await screen.findByText("No se pudo cambiar la contraseña. Intenta de nuevo.");
    expect(screen.getByLabelText("Contraseña actual").value).toBe("admin-prueba");
  });

  it("el SuperAdmin no entra", async () => {
    session = superadmin;
    mount("/mi-cuenta/contrasena");

    await waitFor(() => expect(router.state.location.pathname).toBe("/superadmin"));
    expect(screen.queryByLabelText("Contraseña actual")).toBeNull();
  });

  it("el Directorio también la cambia, y Cancelar lo devuelve a su resumen", async () => {
    session = directorio;
    mount("/mi-cuenta/contrasena");

    await fill();

    await screen.findByText("Contraseña cambiada");
    expect(api.mock.calls.some(([url, options]) => url === PASSWORD_URL && options.method === "POST")).toBe(true);
    expect(router.state.location.pathname).toBe("/mi-cuenta/contrasena");
    expect(screen.getByRole("link", { name: "Cancelar" }).getAttribute("href")).toBe("/directorio");
  });
});

describe("navegación", () => {
  it("Cuenta lleva a cambiar la contraseña, salvo para el SuperAdmin", () => {
    expect(railFor(professor, "/mi-cuenta/contrasena").find((item) => item.label === "Cuenta")).toMatchObject({ to: "/mi-cuenta/contrasena", active: true });
    expect(railFor(superadmin, "/superadmin").find((item) => item.label === "Cuenta").disabled).toBe(true);
  });

  it("al Directorio también le habilita Cuenta, y en esa pantalla sigue con su panel", () => {
    expect(railFor(directorio, "/directorio").find((item) => item.label === "Cuenta")).toMatchObject({ to: "/mi-cuenta/contrasena", active: false });
    expect(railFor(directorio, "/mi-cuenta/contrasena").find((item) => item.label === "Cuenta").active).toBe(true);
    expect(roleFor(directorio, "/mi-cuenta/contrasena")).toBe("directorio");
  });

  it("en la pantalla de la cuenta, Panel no queda activo para un administrador", () => {
    const admin = { ...professor, user: { ...professor.user, roles: ["university_admin"] } };
    expect(railFor(admin, "/mi-cuenta/contrasena").find((item) => item.label === "Panel").active).toBe(false);
  });
});
