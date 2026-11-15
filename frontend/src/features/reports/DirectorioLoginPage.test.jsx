import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import DirectorioLoginPage from "./DirectorioLoginPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function renderPage({ session = { authenticated: false }, sessionExpired = false } = {}) {
  const setSession = vi.fn();
  const clearSessionExpired = vi.fn();
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session, setSession, sessionExpired, clearSessionExpired }} />,
        children: [
          { path: "/directorio/login", element: <DirectorioLoginPage /> },
          { path: "/directorio", element: <p>Resumen del Directorio</p> },
          { path: "/login", element: <p>Acceso institucional</p> },
        ],
      },
    ],
    { initialEntries: ["/directorio/login"] },
  );
  render(<RouterProvider router={router} />);
  return { router, setSession, clearSessionExpired };
}

function submit(email = "d@berline.cl", password = "clave") {
  fireEvent.change(screen.getByLabelText("Correo electrónico"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Contraseña"), { target: { value: password } });
  fireEvent.submit(screen.getByRole("form", { name: "Iniciar sesión como Directorio" }));
}

function failWith(status, data) {
  apiFetch.mockRejectedValueOnce(Object.assign(new Error(String(status)), { status, data }));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("DirectorioLoginPage (E10-07)", () => {
  it("inicia sesión con el correo y la contraseña y guarda la sesión", async () => {
    const data = { authenticated: true, user: { email: "d@berline.cl", roles: ["directorio"], university: null } };
    apiFetch.mockResolvedValueOnce(data);
    const { setSession } = renderPage();

    submit();

    await waitFor(() => expect(setSession).toHaveBeenCalledWith(data));
    expect(apiFetch).toHaveBeenCalledWith("/api/accounts/directorio/login/", {
      method: "POST",
      body: { email: "d@berline.cl", password: "clave" },
    });
  });

  it("con la sesión del Directorio ya iniciada pasa al resumen", () => {
    const { router } = renderPage({ session: { authenticated: true, user: { email: "d@berline.cl", roles: ["directorio"], university: null } } });

    expect(router.state.location.pathname).toBe("/directorio");
  });

  it("ofrece volver al acceso institucional", () => {
    renderPage();

    expect(screen.getByRole("link", { name: "Acceso institucional" }).getAttribute("href")).toBe("/login");
  });

  it("avisa que la sesión expiró y lo marca como visto", () => {
    const { clearSessionExpired } = renderPage({ sessionExpired: true });

    expect(screen.getByText("Tu sesión expiró. Inicia sesión nuevamente para continuar")).toBeTruthy();
    expect(clearSessionExpired).toHaveBeenCalled();
  });

  it("muestra el detalle que manda la API", async () => {
    failWith(400, { detail: "Credenciales incorrectas." });
    renderPage();

    submit();

    expect(await screen.findByText("Credenciales incorrectas.")).toBeTruthy();
  });

  it("muestra los errores de cada campo y pide revisarlos", async () => {
    failWith(400, { email: ["Introduce un correo válido."], password: ["Este campo es obligatorio."] });
    renderPage();

    submit();

    expect(await screen.findByText("Revisa los campos indicados para continuar.")).toBeTruthy();
    expect(screen.getByText("Introduce un correo válido.")).toBeTruthy();
    expect(screen.getByText("Este campo es obligatorio.")).toBeTruthy();
  });

  it.each([
    [403, "No pudimos validar la solicitud. Recarga la página e intenta nuevamente."],
    [429, "Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo."],
    [500, "No pudimos conectar con el servicio. Comprueba tu conexión e intenta nuevamente."],
    [undefined, "No pudimos conectar con el servicio. Comprueba tu conexión e intenta nuevamente."],
    [401, "No se pudo iniciar sesión. Revisa los datos e intenta nuevamente."],
  ])("con el estado %s dice el motivo", async (status, message) => {
    failWith(status, undefined);
    renderPage();

    submit();

    expect(await screen.findByText(message)).toBeTruthy();
  });
});
