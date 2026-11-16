import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

import App from "../../App";
import { platformRoutes } from "./routes";
import { installDialogMock } from "./test/dialog";
import UniversityForm from "./UniversityForm";

// Casos de borde de las pantallas de la plataforma: los inicios de sesión (E1-01 y E1-10),
// «Mi universidad» (E1-05, E1-09 y E1-30) y las pantallas del SuperAdmin (E1-05 y E1-07).
installDialogMock();
const SESSION_URL = "/api/accounts/session/";
const U = "/api/institutions/universities/1/";
const prueba = { id: 1, name: "Universidad de Prueba", domain: "prueba.cl", is_active: true, uses_support_roles: true, palette: "terracotta" };
const superadmin = { authenticated: true, user: { email: "superadmin@berline.cl", roles: ["superadmin"], university: null } };
const admin = { authenticated: true, user: { email: "admin@prueba.cl", roles: ["university_admin"], university: prueba } };
const professor = { authenticated: true, user: { email: "profesor@prueba.cl", roles: ["professor"], university: prueba } };
const loggedOut = { authenticated: false };
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
// `sessions`: las respuestas de /api/accounts/session/ en orden; la última se repite. Un Error
// simula que la consulta no llega.
let sessions, api, router;

beforeEach(() => {
  sessions = [loggedOut];
  api = vi.fn((path) => {
    throw new Error(`Solicitud inesperada: ${path}`);
  });
  vi.stubGlobal(
    "fetch",
    vi.fn((path, options) =>
      Promise.resolve().then(() => {
        if (path !== SESSION_URL) return api(path, options);
        const next = sessions.length > 1 ? sessions.shift() : sessions[0];
        if (next instanceof Error) throw next;
        return json(next);
      }),
    ),
  );
});
afterEach(() => {
  cleanup();
  router?.dispose();
  vi.unstubAllGlobals();
});

function mount(path) {
  router = createMemoryRouter([{ path: "/", element: <App />, children: platformRoutes }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}

async function login(email = "persona@prueba.cl") {
  fireEvent.change(await screen.findByLabelText(/Correo/), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: "clave" } });
  fireEvent.click(screen.getByRole("button", { name: "Iniciar sesión" }));
}

describe("inicio de sesión institucional (E1-10)", () => {
  it("con la sesión ya iniciada lleva al panel sin invitar a cambiar la contraseña", async () => {
    sessions = [professor];
    mount("/login");

    await waitFor(() => expect(router.state.location.pathname).toBe("/inicio"));
    expect(router.state.location.state).toBeNull();
  });

  it("muestra el motivo que da la API, o uno general si no da ninguno", async () => {
    api.mockReturnValueOnce(json({ detail: "Correo o contraseña incorrectos." }, 400)).mockReturnValueOnce(json({}, 500));
    mount("/login");

    await login();
    expect(await screen.findByText("Correo o contraseña incorrectos.")).toBeTruthy();

    await login();
    expect(await screen.findByText("No se pudo iniciar sesión. Intenta de nuevo.")).toBeTruthy();
  });
});

describe("inicio de sesión del SuperAdmin (E1-01)", () => {
  it("explica un rechazo por CSRF, el límite de intentos sin detalle, un error de campo como texto y un rechazo sin motivo", async () => {
    api
      .mockReturnValueOnce(json({ detail: "CSRF Failed: token incorrecto." }, 403))
      .mockReturnValueOnce(json({}, 429))
      .mockReturnValueOnce(json({ email: "Introduzca un correo válido." }, 400))
      .mockReturnValueOnce(json({}, 400));
    mount("/superadmin/login");

    await login("superadmin@berline.cl");
    expect(await screen.findByText("No pudimos validar la solicitud. Recarga la página e intenta nuevamente.")).toBeTruthy();

    await login("superadmin@berline.cl");
    expect(await screen.findByText("Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.")).toBeTruthy();

    await login("superadmin@berline.cl");
    expect(await screen.findByText("Introduzca un correo válido.")).toBeTruthy();

    await login("superadmin@berline.cl");
    expect(await screen.findByText("No se pudo iniciar sesión. Revisa los datos e intenta nuevamente.")).toBeTruthy();
  });
});

describe("Mi universidad (E1-05 y E1-09)", () => {
  it("quien no es Admin de Universidad vuelve al panel sin consultar la universidad", async () => {
    sessions = [professor];
    api.mockImplementation(() => json([]));
    mount("/mi-universidad");

    await waitFor(() => expect(router.state.location.pathname).toBe("/inicio"));
    expect(api.mock.calls.some(([path]) => path === U)).toBe(false);
  });

  it("muestra una universidad desactivada y sin roles de apoyo", async () => {
    sessions = [admin];
    api.mockImplementation(() => json({ ...prueba, is_active: false, uses_support_roles: false }));
    mount("/mi-universidad");

    expect(await screen.findByText("Desactivada")).toBeTruthy();
    expect(screen.getByText("Deshabilitados")).toBeTruthy();
  });

  it("si no se puede cargar, lo dice y se puede reintentar", async () => {
    sessions = [admin];
    api.mockReturnValueOnce(json({}, 500)).mockImplementation(() => json(prueba));
    mount("/mi-universidad");

    expect(await screen.findByText("No se pudo cargar la universidad.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Activa")).toBeTruthy();
  });
});

describe("UniversityForm", () => {
  it("marca el error de los roles de apoyo en el interruptor y ofrece cancelar si se indica adónde", async () => {
    api.mockImplementation(() => json({ uses_support_roles: ["Hay ayudantes asignados en secciones activas."] }, 400));
    router = createMemoryRouter([{ path: "/", element: <UniversityForm university={prueba} onSaved={vi.fn()} cancelTo="/inicio" /> }]);
    render(<RouterProvider router={router} />);

    expect(screen.getByRole("link", { name: "Cancelar" }).getAttribute("href")).toBe("/inicio");
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    const message = await screen.findByText("Hay ayudantes asignados en secciones activas.");
    const toggle = screen.getByRole("switch", { name: "Usa ayudantes y correctores" });
    expect(toggle.getAttribute("aria-invalid")).toBe("true");
    expect(toggle.getAttribute("aria-describedby")).toBe(message.id);
  });
});

describe("pantallas del SuperAdmin", () => {
  it("si no se puede cargar la universidad, editar y registrar un administrador lo dicen", async () => {
    sessions = [superadmin];
    api.mockImplementation(() => json({}, 500));

    mount("/superadmin/universidades/1/editar");
    expect(await screen.findByText("No se pudo cargar la universidad.")).toBeTruthy();
    cleanup();
    router.dispose();

    mount("/superadmin/universidades/1/administradores/nuevo");
    expect(await screen.findByText("No se pudo cargar la universidad.")).toBeTruthy();
  });

  it("si la universidad ya no existe, registrar un administrador lo dice", async () => {
    sessions = [superadmin];
    api.mockImplementation(() => json({}, 404));
    mount("/superadmin/universidades/1/administradores/nuevo");

    expect(await screen.findByText("No se encontró la universidad o la cuenta solicitada. Actualiza la página.")).toBeTruthy();
  });

  it("si un 403 no deja comprobar la sesión por falta de conexión, lo dice", async () => {
    sessions = [superadmin, new TypeError("offline")];
    api.mockImplementation(() => json({ detail: "Las credenciales de autenticación no se proveyeron." }, 403));
    mount("/superadmin/universidades/1/editar");

    expect(
      await screen.findByText("No pudimos comprobar tu sesión por un problema de conexión. Revisa tu conexión e inténtalo nuevamente."),
    ).toBeTruthy();
  });

  it("muestra el error de rol al registrar un administrador", async () => {
    sessions = [superadmin];
    api.mockImplementation((path, options) =>
      options.method === "POST" ? json({ role: ["La cuenta ya tiene otro rol."] }, 400) : json(prueba),
    );
    mount("/superadmin/universidades/1/administradores/nuevo");
    fireEvent.change(await screen.findByLabelText("Correo institucional"), { target: { value: "nueva@prueba.cl" } });
    fireEvent.change(screen.getByLabelText("Contraseña inicial"), { target: { value: "Contraseña de prueba 583!" } });

    fireEvent.submit(screen.getByRole("form", { name: "Registrar administrador" }));

    expect(await screen.findByText("La cuenta ya tiene otro rol.")).toBeTruthy();
  });

  it("un segundo clic en «Cerrar sesión» mientras cierra no hace otra solicitud", async () => {
    sessions = [superadmin];
    api.mockImplementation((path) => (path === "/api/accounts/superadmin/logout/" ? new Promise(() => {}) : json([])));
    mount("/superadmin");
    const logout = await screen.findByRole("button", { name: "Cerrar sesión" });

    act(() => {
      logout.click();
      logout.click();
    });

    const logouts = () => api.mock.calls.filter(([path]) => path === "/api/accounts/superadmin/logout/");
    await waitFor(() => expect(logouts()).toHaveLength(1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(logouts()).toHaveLength(1);
  });
});
