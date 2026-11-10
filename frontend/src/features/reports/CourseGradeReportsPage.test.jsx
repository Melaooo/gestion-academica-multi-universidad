import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { breadcrumb, pageTitle, TestLayout } from "../academics/testUtils";
import CourseGradeReportsPage from "./CourseGradeReportsPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const URL = "/api/reports/faculty/courses/";
const FACULTAD = { id: 1, name: "Facultad de Ingeniería" };
const ICC4204 = {
  id: 7,
  code: "ICC4204",
  name: "Ingeniería de Software",
  is_active: true,
  program: { id: 3, name: "Ingeniería Civil en Computación" },
  faculty: FACULTAD,
};
const MAT1000 = {
  id: 8,
  code: "MAT1000",
  name: "Cálculo I",
  is_active: true,
  program: { id: 4, name: "Ingeniería Civil Industrial" },
  faculty: FACULTAD,
};

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

function renderPage({ shell = false } = {}) {
  const session = { authenticated: true, user: { email: "decano@prueba.cl", roles: ["faculty_admin"] } };
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session }} shell={shell} />,
        children: [{ path: "/reportes/notas", element: <CourseGradeReportsPage /> }],
      },
    ],
    { initialEntries: ["/reportes/notas"] },
  );
  return render(<RouterProvider router={router} />);
}

function table() {
  return screen.getByRole("table", { name: "Cursos disponibles para reportes de notas" });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("CourseGradeReportsPage (E10-04)", () => {
  it("lista los cursos de la facultad con su carrera y enlaza al reporte de cada uno", async () => {
    apiFetch.mockResolvedValueOnce([ICC4204, MAT1000]);

    renderPage({ shell: true });

    expect(await screen.findByText("2 de 2")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL);
    expect(pageTitle()).toBe("Reportes de notas");
    expect(within(breadcrumb()).getByRole("link", { name: "Inicio" }).getAttribute("href")).toBe("/inicio");

    expect(within(table()).getAllByRole("row")).toHaveLength(3);
    const row = screen.getByRole("link", { name: "ICC4204" }).closest("tr");
    expect(within(row).getByText("Ingeniería de Software")).toBeTruthy();
    expect(within(row).getByText("Ingeniería Civil en Computación")).toBeTruthy();
    expect(screen.getByRole("link", { name: "ICC4204" }).getAttribute("href")).toBe("/reportes/notas/cursos/7");
    expect(within(row).getByRole("link", { name: "Ver reporte" }).getAttribute("href")).toBe("/reportes/notas/cursos/7");
  });

  it("filtra los cursos por sigla, nombre o carrera", async () => {
    apiFetch.mockResolvedValueOnce([ICC4204, MAT1000]);

    renderPage();

    await screen.findByText("2 de 2");
    const search = screen.getByRole("searchbox", { name: "Buscar cursos" });

    fireEvent.change(search, { target: { value: "cálculo" } });
    expect(screen.getByText("1 de 2")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "ICC4204" })).toBeNull();
    expect(screen.getByRole("link", { name: "MAT1000" })).toBeTruthy();

    fireEvent.change(search, { target: { value: "icc" } });
    expect(screen.getByRole("link", { name: "ICC4204" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "MAT1000" })).toBeNull();

    fireEvent.change(search, { target: { value: "industrial" } });
    expect(screen.getByRole("link", { name: "MAT1000" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "ICC4204" })).toBeNull();
  });

  it("avisa cuando ningún curso coincide con la búsqueda", async () => {
    apiFetch.mockResolvedValueOnce([ICC4204]);

    renderPage();

    await screen.findByText("1 de 1");
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar cursos" }), { target: { value: "zzz" } });

    expect(screen.getByText("Ningún curso coincide con la búsqueda.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("avisa cuando la facultad no tiene cursos", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderPage();

    expect(await screen.findByText("No hay cursos disponibles para reportar.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("muestra la carga mientras llegan los cursos", () => {
    apiFetch.mockReturnValueOnce(new Promise(() => {}));

    renderPage();

    expect(screen.getByText("Cargando cursos")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("muestra el error de carga y reintenta", async () => {
    apiFetch.mockRejectedValueOnce(apiError(500, {})).mockResolvedValueOnce([ICC4204]);

    renderPage();

    expect(await screen.findByText("No se pudieron cargar los cursos.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("link", { name: "ICC4204" })).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("avisa cuando no hay autorización y no ofrece reintentar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(403, { detail: "No tiene permiso." }));

    renderPage();

    expect(await screen.findByText("No tienes autorización para consultar reportes de notas.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });
});
