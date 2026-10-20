import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import SectionStudentsPage from "./SectionStudentsPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const SECTION = {
  id: 5,
  number: 2,
  is_active: true,
  course: { code: "ICC4204", name: "Ingeniería de Software" },
  period: { code: "2026-20" },
};

function renderPage() {
  const session = { authenticated: true, user: { email: "profe@prueba.cl", roles: ["professor"] } };
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [{ path: "/mis-secciones/:sectionId/alumnos", element: <SectionStudentsPage /> }],
      },
    ],
    { initialEntries: ["/mis-secciones/5/alumnos"] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("SectionStudentsPage (E2-21)", () => {
  it("lista los alumnos inscritos con su nombre y correo", async () => {
    apiFetch.mockResolvedValueOnce({
      section: SECTION,
      students: [
        { id: 1, student: { id: 10, email: "ana@prueba.cl", full_name: "Ana Rojas" } },
        { id: 2, student: { id: 11, email: "beto@prueba.cl", full_name: "Beto Soto" } },
      ],
    });

    renderPage();

    expect(await screen.findByText("Ana Rojas")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/my-sections/5/students/");
    expect(screen.getByText("beto@prueba.cl")).toBeTruthy();
    expect(screen.getByText("ICC4204 · sección 2")).toBeTruthy();
  });

  it("avisa cuando la sección no tiene alumnos", async () => {
    apiFetch.mockResolvedValueOnce({ section: SECTION, students: [] });

    renderPage();

    expect(await screen.findByText("Esta sección todavía no tiene alumnos inscritos.")).toBeTruthy();
  });

  it("avisa que la sección no existe cuando no es del profesor", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404 }));

    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
    // Una sección que no existe no se reintenta.
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("muestra un error genérico si falla la carga y deja reintentar", async () => {
    apiFetch
      .mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 }))
      .mockResolvedValueOnce({ section: SECTION, students: [] });

    renderPage();

    expect(await screen.findByText("No se pudieron cargar los alumnos.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByText("Esta sección todavía no tiene alumnos inscritos.")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });
});
