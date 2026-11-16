import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import EditProgramAdminPage from "./EditProgramAdminPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const session = {
  authenticated: true,
  user: { email: "decano@prueba.cl", roles: ["faculty_admin"], university: { id: 1, name: "Prueba" } },
};
const FACULTY = { id: 7, name: "Facultad de Ingeniería" };
const ADMIN = {
  id: 5,
  email: "jefe@prueba.cl",
  is_active: true,
  program: { id: 3, name: "Ingeniería Civil", is_active: true, faculty: FACULTY },
};
const PROGRAMS = [
  { id: 3, name: "Ingeniería Civil", is_active: true, faculty: FACULTY },
  { id: 4, name: "Arquitectura", is_active: true, faculty: FACULTY },
  { id: 6, name: "Antigua", is_active: false, faculty: FACULTY },
];

function renderPage() {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [
          { path: "/mi-facultad", element: <p>Mi facultad</p> },
          { path: "/facultades/:id/administradores-carrera/:adminId/editar", element: <EditProgramAdminPage /> },
        ],
      },
    ],
    { initialEntries: ["/facultades/7/administradores-carrera/5/editar"] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("EditProgramAdminPage (E1-23)", () => {
  it("muestra el correo y la carrera actuales, y ofrece solo las carreras activas", async () => {
    apiFetch.mockResolvedValueOnce(ADMIN).mockResolvedValueOnce(PROGRAMS);

    renderPage();

    const email = await screen.findByLabelText("Correo");
    expect(email.value).toBe("jefe@prueba.cl");
    expect(email.getAttribute("autocapitalize")).toBe("none");
    expect(email.getAttribute("spellcheck")).toBe("false");
    expect(screen.getByLabelText("Carrera").value).toBe("3");
    expect(screen.getByRole("option", { name: "Arquitectura" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Antigua" })).toBeNull();
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/program-admins/5/");
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/programs/?faculty=7");
  });

  it("guarda los cambios y vuelve a la facultad", async () => {
    apiFetch.mockResolvedValueOnce(ADMIN).mockResolvedValueOnce(PROGRAMS).mockResolvedValueOnce(ADMIN);

    const { router } = renderPage();
    await screen.findByLabelText("Correo");
    fireEvent.change(screen.getByLabelText("Correo"), { target: { value: "nuevo@prueba.cl" } });
    fireEvent.change(screen.getByLabelText("Carrera"), { target: { value: "4" } });
    fireEvent.submit(screen.getByLabelText("Correo").closest("form"));

    await waitFor(() => expect(router.state.location.pathname).toBe("/mi-facultad"));
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/program-admins/5/", {
      method: "PATCH",
      body: { email: "nuevo@prueba.cl", program: 4 },
    });
  });

  it("muestra los errores de la API por campo y no sale de la pantalla", async () => {
    const error = Object.assign(new Error("400"), {
      status: 400,
      data: { email: ["El correo debe ser del dominio prueba.cl."], program: ["La carrera está desactivada."] },
    });
    apiFetch.mockResolvedValueOnce(ADMIN).mockResolvedValueOnce(PROGRAMS).mockRejectedValueOnce(error);

    const { router } = renderPage();
    await screen.findByLabelText("Correo");
    fireEvent.submit(screen.getByLabelText("Correo").closest("form"));

    expect(await screen.findByText("El correo debe ser del dominio prueba.cl.")).toBeTruthy();
    expect(screen.getByText("La carrera está desactivada.")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/facultades/7/administradores-carrera/5/editar");
  });

  it("avisa si el administrador no existe", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404, data: null }));

    renderPage();

    expect(await screen.findByText("El administrador no existe.")).toBeTruthy();
  });
});

describe("EditProgramAdminPage: casos de borde", () => {
  it("si no se puede cargar el administrador por otra causa, lo dice (Admin de Universidad)", async () => {
    const admin = { authenticated: true, user: { email: "admin@prueba.cl", roles: ["university_admin"], university: { id: 1, name: "Prueba" } } };
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 })).mockResolvedValueOnce(PROGRAMS);
    const router = createMemoryRouter(
      [{ element: <Outlet context={{ session: admin }} />, children: [{ path: "/facultades/:id/administradores-carrera/:adminId/editar", element: <EditProgramAdminPage /> }] }],
      { initialEntries: ["/facultades/7/administradores-carrera/5/editar"] },
    );
    render(<RouterProvider router={router} />);

    expect(await screen.findByText("No se pudo cargar el administrador.")).toBeTruthy();
  });

  it("si no se puede editar y la API no dice por qué, lo dice igual", async () => {
    apiFetch.mockResolvedValueOnce(ADMIN).mockResolvedValueOnce(PROGRAMS).mockRejectedValueOnce(new Error("offline"));
    renderPage();
    await screen.findByLabelText("Correo");

    fireEvent.submit(screen.getByLabelText("Correo").closest("form"));

    expect(await screen.findByText("No se pudo editar el administrador.")).toBeTruthy();
  });
});
