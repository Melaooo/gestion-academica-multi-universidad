import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import NewFacultyAdminPage from "./NewFacultyAdminPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const session = {
  authenticated: true,
  user: { email: "admin@prueba.cl", roles: ["university_admin"], university: { id: 1, name: "Prueba" }, faculty: null },
};
const FACULTY = { id: 7, name: "Facultad de Ingeniería", is_active: true };

function renderPage() {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [
          { path: "/facultades/:id", element: <p>Detalle de la facultad</p> },
          { path: "/facultades/:id/administradores/nuevo", element: <NewFacultyAdminPage /> },
        ],
      },
    ],
    { initialEntries: ["/facultades/7/administradores/nuevo"] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

async function fillAndSubmit(email, password) {
  await screen.findByText(/Datos del administrador de Facultad de Ingeniería/);
  fireEvent.change(screen.getByLabelText("Correo"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Contraseña inicial"), { target: { value: password } });
  fireEvent.submit(screen.getByLabelText("Correo").closest("form"));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("NewFacultyAdminPage (E1-20)", () => {
  it("muestra el nombre de la facultad en la que se registra", async () => {
    apiFetch.mockResolvedValueOnce(FACULTY);

    renderPage();

    expect(await screen.findByText(/Datos del administrador de Facultad de Ingeniería/)).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/faculties/7/");
  });

  it("registra al administrador en la facultad seleccionada y vuelve a ella", async () => {
    apiFetch.mockResolvedValueOnce(FACULTY).mockResolvedValueOnce({ id: 3, email: "decano@prueba.cl" });

    const { router } = renderPage();
    await fillAndSubmit("decano@prueba.cl", "clave-segura-123");

    await waitFor(() => expect(router.state.location.pathname).toBe("/facultades/7"));
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/faculties/7/admins/", {
      method: "POST",
      body: { email: "decano@prueba.cl", password: "clave-segura-123" },
    });
  });

  it("muestra los errores de la API por campo y no sale de la pantalla", async () => {
    const error = Object.assign(new Error("400"), {
      status: 400,
      data: { email: ["El correo debe ser del dominio prueba.cl."], password: ["Esta contraseña es demasiado corta."] },
    });
    apiFetch.mockResolvedValueOnce(FACULTY).mockRejectedValueOnce(error);

    const { router } = renderPage();
    await fillAndSubmit("decano@otra.cl", "1234");

    expect(await screen.findByText("El correo debe ser del dominio prueba.cl.")).toBeTruthy();
    expect(screen.getByText("Esta contraseña es demasiado corta.")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/facultades/7/administradores/nuevo");
    // El foco va al primer campo con error.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Correo")));
  });

  it("muestra el detalle cuando la facultad está desactivada", async () => {
    const error = Object.assign(new Error("409"), { status: 409, data: { detail: "La facultad está desactivada." } });
    apiFetch.mockResolvedValueOnce(FACULTY).mockRejectedValueOnce(error);

    renderPage();
    await fillAndSubmit("decano@prueba.cl", "clave-segura-123");

    expect(await screen.findByText("La facultad está desactivada.")).toBeTruthy();
    // Sin errores por campo, el foco va al error general.
    await waitFor(() => expect(document.activeElement.textContent).toBe("La facultad está desactivada."));
  });

  it("no deja que el navegador rellene el correo de la cuenta nueva", async () => {
    apiFetch.mockResolvedValueOnce(FACULTY);

    renderPage();

    const email = await screen.findByLabelText("Correo");
    expect(email.getAttribute("autocomplete")).toBe("off");
    expect(email.getAttribute("autocapitalize")).toBe("none");
    expect(email.getAttribute("spellcheck")).toBe("false");
  });

  it("avisa si la facultad no existe y no deja registrar", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404, data: null }));

    renderPage();

    expect(await screen.findByText("La facultad no existe.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Registrar administrador" }).disabled).toBe(true);
  });
});

describe("NewFacultyAdminPage: casos de borde", () => {
  it("si la facultad no se puede cargar por otra causa, lo dice", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 }));
    renderPage();

    expect(await screen.findByText("No se pudo cargar la facultad.")).toBeTruthy();
  });

  it("si no se puede registrar y la API no dice por qué, lo dice igual", async () => {
    apiFetch.mockResolvedValueOnce(FACULTY).mockRejectedValueOnce(new Error("offline"));
    renderPage();
    await fillAndSubmit("decano@prueba.cl", "clave-segura-123");

    expect(await screen.findByText("No se pudo registrar el administrador.")).toBeTruthy();
  });
});
