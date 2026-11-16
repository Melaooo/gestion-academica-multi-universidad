import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

import App from "../../App";
import { apiFetch } from "../../api/client";
import { onForbidden } from "../../api/forbidden";
import { reportsRoutes } from "../reports/routes";
import { platformRoutes } from "./routes";

// Entrega 3, sección 4.2: la sesión vence tras 15 minutos sin actividad, y desde entonces la API
// responde 403. App vuelve a consultar la sesión y, si ya no existe, lleva al login con el aviso.
const SESSION_URL = "/api/accounts/session/";
const EXPIRED = "Tu sesión expiró. Inicia sesión nuevamente para continuar";
const university = { id: 1, name: "Universidad de Prueba", uses_support_roles: true };
const professor = { authenticated: true, user: { email: "profesor@prueba.cl", roles: ["professor"], university, faculty: null, program: null } };
const directorio = { authenticated: true, user: { email: "directorio@example.com", roles: ["directorio"], university: null, faculty: null, program: null } };
const superadmin = { authenticated: true, user: { email: "superadmin@example.com", roles: ["superadmin"], university: null, faculty: null, program: null } };
const loggedOut = { authenticated: false };
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const forbidden = (detail = "Las credenciales de autenticación no se proveyeron.") => json({ detail }, 403);
// App se suscribe a los 403 en un efecto, que React puede correr un poco después de mostrar la
// pantalla. Con onForbidden espiado, una prueba puede esperar a que esté suscrito.
vi.mock("../../api/forbidden", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, onForbidden: vi.fn(actual.onForbidden) };
});

// `session` es lo que responde /api/accounts/session/; un Error simula que la consulta no llega.
let session, sessionCheck, api, router;

beforeEach(() => {
  onForbidden.mockClear();
  sessionCheck = vi.fn(() => (session instanceof Error ? Promise.reject(session) : json(session)));
  api = vi.fn((path, options) => (options.method === "GET" ? json([]) : forbidden()));
  vi.stubGlobal("fetch", vi.fn((path, options) => Promise.resolve().then(() => (path === SESSION_URL ? sessionCheck() : api(path, options)))));
});
afterEach(() => { cleanup(); router?.dispose(); vi.unstubAllGlobals(); });

function mount(path) {
  router = createMemoryRouter([{ path: "/", element: <App />, children: [...platformRoutes, ...reportsRoutes] }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}

// Cambiar la contraseña es una solicitud que la API rechaza con 403 si la sesión venció.
async function changePassword() {
  fireEvent.change(await screen.findByLabelText("Contraseña actual"), { target: { value: "profesor-prueba" } });
  fireEvent.change(screen.getByLabelText("Nueva contraseña"), { target: { value: "otra clave segura 456" } });
  fireEvent.change(screen.getByLabelText("Confirmar nueva contraseña"), { target: { value: "otra clave segura 456" } });
  fireEvent.click(screen.getByRole("button", { name: "Cambiar contraseña" }));
}

// Deja terminar la consulta de la sesión antes de comprobar que no cambió nada.
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

describe("sesión vencida por inactividad", () => {
  it("al usuario institucional lo lleva al login con el aviso", async () => {
    session = professor;
    mount("/mi-cuenta/contrasena");
    await screen.findByLabelText("Contraseña actual");
    session = loggedOut;

    await changePassword();

    expect(await screen.findByText(EXPIRED)).toBeTruthy();
    expect(router.state.location.pathname).toBe("/login");
    expect(screen.getByRole("button", { name: "Iniciar sesión" })).toBeTruthy();
    expect(sessionCheck).toHaveBeenCalledTimes(2);
  });

  it("al Directorio lo lleva a su propio login con el aviso", async () => {
    session = directorio;
    mount("/mi-cuenta/contrasena");
    await screen.findByLabelText("Contraseña actual");
    session = loggedOut;

    await changePassword();

    expect(await screen.findByText(EXPIRED)).toBeTruthy();
    expect(router.state.location.pathname).toBe("/directorio/login");
  });

  it("varios 403 a la vez consultan la sesión una sola vez", async () => {
    session = professor;
    mount("/mi-cuenta/contrasena");
    await screen.findByLabelText("Contraseña actual");
    // Los 403 de esta prueba no pasan por la pantalla: se espera a que App los escuche.
    await waitFor(() => expect(onForbidden).toHaveBeenCalled());
    session = loggedOut;

    await act(() => Promise.allSettled([apiFetch("/api/uno/", { method: "POST" }), apiFetch("/api/dos/", { method: "POST" })]));

    expect(await screen.findByText(EXPIRED)).toBeTruthy();
    expect(sessionCheck).toHaveBeenCalledTimes(2);
  });

  it("si la sesión sigue, el 403 era falta de permiso y la pantalla se queda", async () => {
    session = professor;
    api.mockImplementation(() => forbidden("No tienes permiso para realizar esta acción."));
    mount("/mi-cuenta/contrasena");

    await changePassword();

    expect(await screen.findByText("No tienes permiso para realizar esta acción.")).toBeTruthy();
    await waitFor(() => expect(sessionCheck).toHaveBeenCalledTimes(2));
    await settle();
    expect(router.state.location.pathname).toBe("/mi-cuenta/contrasena");
    expect(screen.queryByText(EXPIRED)).toBeNull();
  });

  it("si la consulta de la sesión no llega, la mantiene", async () => {
    session = professor;
    mount("/mi-cuenta/contrasena");
    await screen.findByLabelText("Contraseña actual");
    session = new TypeError("offline");

    await changePassword();

    await waitFor(() => expect(sessionCheck).toHaveBeenCalledTimes(2));
    await settle();
    expect(router.state.location.pathname).toBe("/mi-cuenta/contrasena");
    expect(screen.getByLabelText("Contraseña actual")).toBeTruthy();
  });

  it("el SuperAdmin no pasa por aquí: su área lo comprueba por su cuenta", async () => {
    session = superadmin;
    mount("/superadmin");
    await screen.findByRole("heading", { level: 1 });

    await act(() => apiFetch("/api/uno/", { method: "POST" }).catch(() => {}));
    await settle();

    expect(sessionCheck).toHaveBeenCalledTimes(1);
  });

  it("al cerrar la sesión desde su cuenta, el Directorio vuelve a su login", async () => {
    session = directorio;
    api.mockImplementation((path) => (path === "/api/accounts/directorio/logout/" ? new Response(null, { status: 204 }) : forbidden()));
    mount("/mi-cuenta/contrasena");
    await screen.findByLabelText("Contraseña actual");

    fireEvent.click(screen.getByRole("button", { name: "Salir" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/directorio/login"));
    expect(screen.queryByText(EXPIRED)).toBeNull();
  });
});
