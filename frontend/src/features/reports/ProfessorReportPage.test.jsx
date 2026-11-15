import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import ProfessorReportPage from "./ProfessorReportPage";
import { TestLayout } from "./testUtils";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function mockApi({ universities = [], periods = [], professors = [] } = {}) {
  apiFetch.mockImplementation((url) => {
    if (url.startsWith("/api/reports/universities/")) return Promise.resolve(universities);
    if (url.startsWith("/api/reports/periods/")) return Promise.resolve(periods);
    if (url.startsWith("/api/reports/professors/")) return Promise.resolve(professors);
    return Promise.reject(new Error(`url inesperada: ${url}`));
  });
}

function renderPage() {
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session: { authenticated: true, user: { roles: ["directorio"] } } }} />,
        children: [{ path: "/directorio", element: <ProfessorReportPage /> }],
      },
    ],
    { initialEntries: ["/directorio"] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ProfessorReportPage (E10-07)", () => {
  it("lista los indicadores por profesor", async () => {
    mockApi({
      universities: [{ id: 1, name: "Universidad de Prueba" }],
      periods: [{ id: 5, code: "2026-20", university_id: 1 }],
      professors: [
        {
          professor: { id: 1, email: "profe@prueba.cl", full_name: "Profesor Prueba" },
          university: { id: 1, name: "Universidad de Prueba" },
          sections_count: 2,
          average_grade: "5.5",
          attendance_percentage: 80,
        },
      ],
    });

    renderPage();

    const row = (await screen.findByText("Profesor Prueba")).closest("tr");
    expect(within(row).getByText("2")).toBeTruthy();
    expect(within(row).getByText("5,5")).toBeTruthy();
    expect(within(row).getByText("80 %")).toBeTruthy();
  });

  it("no muestra ningún filtro si solo tiene una universidad y ningún período", async () => {
    mockApi({ universities: [{ id: 1, name: "Universidad de Prueba" }], periods: [], professors: [] });

    renderPage();

    await screen.findByText("No hay profesores con secciones en el alcance seleccionado.");
    expect(screen.queryByLabelText("Universidad")).toBeNull();
  });

  it("muestra el filtro y la columna de universidad cuando tiene más de una", async () => {
    mockApi({
      universities: [
        { id: 1, name: "Universidad de Prueba" },
        { id: 2, name: "Universidad de Ensayo" },
      ],
      periods: [],
      professors: [
        {
          professor: { id: 1, email: "profea@prueba.cl", full_name: "Profesora A" },
          university: { id: 1, name: "Universidad de Prueba" },
          sections_count: 1,
          average_grade: null,
          attendance_percentage: null,
        },
      ],
    });

    renderPage();

    expect(await screen.findByLabelText("Universidad")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Universidad" })).toBeTruthy();
    const row = screen.getByText("Profesora A").closest("tr");
    expect(within(row).getByText("Universidad de Prueba")).toBeTruthy();
  });

  it("muestra guion cuando no hay nota ni asistencia", async () => {
    mockApi({
      universities: [{ id: 1, name: "Universidad de Prueba" }],
      periods: [],
      professors: [
        {
          professor: { id: 1, email: "profe@prueba.cl", full_name: "Profesor Prueba" },
          university: { id: 1, name: "Universidad de Prueba" },
          sections_count: 1,
          average_grade: null,
          attendance_percentage: null,
        },
      ],
    });

    renderPage();

    const row = (await screen.findByText("Profesor Prueba")).closest("tr");
    expect(within(row).getAllByText("—")).toHaveLength(2);
  });

  it("avisa si no se pudo cargar", async () => {
    apiFetch.mockRejectedValue(Object.assign(new Error("500"), { status: 500 }));

    renderPage();

    expect(await screen.findByText("No se pudo cargar el reporte.")).toBeTruthy();
  });
});
