import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import NewProgramAdminPage from "./NewProgramAdminPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const session = {
  authenticated: true,
  user: { email: "admin@prueba.cl", roles: ["university_admin"], university: { id: 1, name: "Prueba" }, faculty: null, program: null },
};
const PROGRAM = { id: 3, name: "Ingeniería Civil", is_active: true, faculty: { id: 7, name: "Facultad de Ingeniería", is_active: true } };

function renderPage() {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [
          { path: "/facultades/:id/carreras/:programId", element: <p>Detalle de la carrera</p> },
          { path: "/facultades/:id/carreras/:programId/administradores/nuevo", element: <NewProgramAdminPage /> },
        ],
      },
    ],
    { initialEntries: ["/facultades/7/carreras/3/administradores/nuevo"] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

async function fillAndSubmit(email, password) {
  await screen.findByText(/Datos del administrador de Ingeniería Civil/);
  fireEvent.change(screen.getByLabelText("Correo"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Contraseña inicial"), { target: { value: password } });
  fireEvent.submit(screen.getByLabelText("Correo").closest("form"));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("NewProgramAdminPage (E1-21)", () => {
  it("muestra el nombre de la carrera en la que se registra", async () => {
    apiFetch.mockResolvedValueOnce(PROGRAM);

    renderPage();

    expect(await screen.findByText(/Datos del administrador de Ingeniería Civil/)).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/programs/3/");
  });

  it("pasa por la facultad en el breadcrumb del Admin de Universidad", async () => {
    apiFetch.mockResolvedValueOnce(PROGRAM);

    renderPage();

    expect(await screen.findByRole("link", { name: "Facultad de Ingeniería" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Facultad de Ingeniería" }).getAttribute("href")).toBe("/facultades/7");
    expect(screen.getByRole("link", { name: "Ingeniería Civil" }).getAttribute("href")).toBe("/facultades/7/carreras/3");
  });

  it("registra al administrador en la carrera seleccionada y vuelve a ella", async () => {
    apiFetch.mockResolvedValueOnce(PROGRAM).mockResolvedValueOnce({ id: 3, email: "jefe@prueba.cl" });

    const { router } = renderPage();
    await fillAndSubmit("jefe@prueba.cl", "clave-segura-123");

    await waitFor(() => expect(router.state.location.pathname).toBe("/facultades/7/carreras/3"));
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/programs/3/admins/", {
      method: "POST",
      body: { email: "jefe@prueba.cl", password: "clave-segura-123" },
    });
  });

  it("muestra los errores de la API por campo y no sale de la pantalla", async () => {
    const error = Object.assign(new Error("400"), {
      status: 400,
      data: { email: ["El correo debe ser del dominio prueba.cl."], password: ["Esta contraseña es demasiado corta."] },
    });
    apiFetch.mockResolvedValueOnce(PROGRAM).mockRejectedValueOnce(error);

    const { router } = renderPage();
    await fillAndSubmit("jefe@otra.cl", "1234");

    expect(await screen.findByText("El correo debe ser del dominio prueba.cl.")).toBeTruthy();
    expect(screen.getByText("Esta contraseña es demasiado corta.")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/facultades/7/carreras/3/administradores/nuevo");
  });

  it("muestra el detalle cuando la carrera está desactivada", async () => {
    const error = Object.assign(new Error("409"), { status: 409, data: { detail: "La carrera está desactivada." } });
    apiFetch.mockResolvedValueOnce(PROGRAM).mockRejectedValueOnce(error);

    renderPage();
    await fillAndSubmit("jefe@prueba.cl", "clave-segura-123");

    expect(await screen.findByText("La carrera está desactivada.")).toBeTruthy();
  });

  it("avisa si la carrera no existe y no deja registrar", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404, data: null }));

    renderPage();

    expect(await screen.findByText("La carrera no existe.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Registrar" }).disabled).toBe(true);
  });
});
