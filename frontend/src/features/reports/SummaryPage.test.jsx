import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import SummaryPage from "./SummaryPage";
import { TestLayout } from "./testUtils";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function mockApi({ universities = [], periods = [], summary = {} } = {}) {
  apiFetch.mockImplementation((url) => {
    if (url.startsWith("/api/reports/universities/")) return Promise.resolve(universities);
    if (url.startsWith("/api/reports/periods/")) return Promise.resolve(periods);
    if (url.startsWith("/api/reports/summary/")) return Promise.resolve(summary);
    return Promise.reject(new Error(`url inesperada: ${url}`));
  });
}

function renderPage() {
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session: { authenticated: true, user: { roles: ["directorio"] } } }} />,
        children: [{ path: "/directorio", element: <SummaryPage /> }],
      },
    ],
    { initialEntries: ["/directorio"] },
  );
  return render(<RouterProvider router={router} />);
}

function metricValue(label) {
  return screen.getByText(label, { selector: ".sga-metric__label" }).closest(".sga-metric").querySelector(".sga-metric__value")
    .textContent;
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("SummaryPage (E10-01)", () => {
  it("muestra los indicadores del resumen", async () => {
    mockApi({
      universities: [{ id: 1, name: "Universidad de Prueba" }],
      summary: {
        universities_count: 1,
        faculties_count: 2,
        programs_count: 3,
        sections_count: 4,
        professors_count: 5,
        students_count: 6,
        average_grade: "5.5",
        attendance_percentage: 80,
      },
    });

    renderPage();

    await screen.findByText("Universidades", { selector: ".sga-metric__label" });
    expect(metricValue("Universidades")).toBe("1");
    expect(metricValue("Facultades")).toBe("2");
    expect(metricValue("Carreras")).toBe("3");
    expect(metricValue("Secciones")).toBe("4");
    expect(metricValue("Profesores")).toBe("5");
    expect(metricValue("Alumnos")).toBe("6");
    expect(metricValue("Nota promedio")).toBe("5,5");
    expect(metricValue("Asistencia")).toBe("80 %");
  });

  it("muestra guion cuando no hay nota ni asistencia", async () => {
    mockApi({
      universities: [{ id: 1, name: "Universidad de Prueba" }],
      summary: {
        universities_count: 1,
        faculties_count: 0,
        programs_count: 0,
        sections_count: 0,
        professors_count: 0,
        students_count: 0,
        average_grade: null,
        attendance_percentage: null,
      },
    });

    renderPage();

    await screen.findByText("Universidades", { selector: ".sga-metric__label" });
    expect(metricValue("Nota promedio")).toBe("—");
    expect(metricValue("Asistencia")).toBe("—");
  });

  it("muestra el filtro de universidad y período cuando hay más de una opción", async () => {
    mockApi({
      universities: [
        { id: 1, name: "Universidad de Prueba" },
        { id: 2, name: "Universidad de Ensayo" },
      ],
      periods: [{ id: 5, code: "2026-20", university_id: 1 }],
      summary: {
        universities_count: 2, faculties_count: 0, programs_count: 0, sections_count: 0,
        professors_count: 0, students_count: 0, average_grade: null, attendance_percentage: null,
      },
    });

    renderPage();

    expect(await screen.findByLabelText("Universidad")).toBeTruthy();
    expect(screen.getByLabelText("Período")).toBeTruthy();
  });

  it("avisa si no se pudo cargar", async () => {
    apiFetch.mockRejectedValue(Object.assign(new Error("500"), { status: 500 }));

    renderPage();

    expect(await screen.findByText("No se pudo cargar el resumen.")).toBeTruthy();
  });
});
