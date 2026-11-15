import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import MySectionsPage from "./MySectionsPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function section(fields) {
  return {
    id: 5,
    number: 2,
    is_active: true,
    student_count: 31,
    course: { id: 1, code: "ICC4204", name: "Ingeniería de Software" },
    period: { id: 1, code: "2026-20" },
    program: { id: 3, name: "Ingeniería Civil" },
    faculty: { id: 7, name: "Facultad de Ingeniería" },
    university: { id: 1, name: "Universidad de Prueba" },
    ...fields,
  };
}

function renderPage() {
  const session = { authenticated: true, user: { email: "profe@prueba.cl", roles: ["professor"] } };
  const router = createMemoryRouter(
    [{ element: <Outlet context={{ session }} />, children: [{ path: "/mis-secciones", element: <MySectionsPage /> }] }],
    { initialEntries: ["/mis-secciones"] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("MySectionsPage (E2-20)", () => {
  it("muestra cada sección como una tarjeta con su curso, período, carrera, universidad y alumnos", async () => {
    apiFetch.mockResolvedValueOnce([section()]);

    renderPage();

    const title = await screen.findByRole("heading", { name: "ICC4204 · Ingeniería de Software" });
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/my-sections/");
    const card = title.closest("article");
    expect(within(card).getByText("Sección 2 · 31 inscritos · 2026-20")).toBeTruthy();
    for (const text of ["Ingeniería Civil", "Universidad de Prueba", "Activa"]) {
      expect(card.textContent).toContain(text);
    }
  });

  it("enlaza cada sección a su gestión académica", async () => {
    apiFetch.mockResolvedValueOnce([section()]);

    renderPage();

    // Los enlaces se repiten en cada tarjeta: su nombre accesible dice de qué sección son.
    const link = await screen.findByRole("link", { name: "Cronograma de ICC4204 · sección 2" });
    expect(link.getAttribute("href")).toBe("/mis-cursos/5/cronograma");
    expect(link.textContent).toBe("Cronograma");
    expect(screen.getByRole("link", { name: "Alumnos de ICC4204 · sección 2" }).getAttribute("href")).toBe(
      "/mis-secciones/5/alumnos",
    );
    expect(
      screen.getByRole("link", { name: "Ayudantes y correctores de ICC4204 · sección 2" }).getAttribute("href"),
    ).toBe("/mis-secciones/5/apoyo");
    expect(screen.getByRole("link", { name: "Evaluaciones de ICC4204 · sección 2" }).getAttribute("href")).toBe(
      "/mis-secciones/5/evaluaciones",
    );
    expect(screen.getByRole("link", { name: "Libro de notas de ICC4204 · sección 2" }).getAttribute("href")).toBe(
      "/mis-secciones/5/libro-de-notas",
    );
    expect(screen.getByRole("link", { name: "Excepciones de ICC4204 · sección 2" }).getAttribute("href")).toBe(
      "/mis-secciones/5/excepciones",
    );
  });

  it("marca como desactivada una sección desactivada", async () => {
    apiFetch.mockResolvedValueOnce([section({ is_active: false })]);

    renderPage();

    expect(await screen.findByText("Desactivada")).toBeTruthy();
  });

  it("avisa cuando el profesor no tiene secciones", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderPage();

    expect(await screen.findByText("No tienes secciones asignadas.")).toBeTruthy();
  });

  it("muestra el error cuando no se pueden cargar", async () => {
    apiFetch.mockRejectedValueOnce(new Error("falló"));

    renderPage();

    expect(await screen.findByText("No se pudieron cargar tus secciones.")).toBeTruthy();
  });
});
