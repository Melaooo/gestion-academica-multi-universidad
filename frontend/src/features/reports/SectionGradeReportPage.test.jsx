import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { breadcrumb, pageTitle, TestLayout } from "../academics/testUtils";
import { emptySummaryOf, overviewOf } from "./gradeReportFixtures";
import SectionGradeReportPage from "./SectionGradeReportPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const URL = "/api/reports/faculty/sections/5/grade-report/";

const ANA = {
  enrollment: 11,
  student: { id: 21, email: "ana@prueba.cl", full_name: "Ana Pérez" },
  grades: { 1: "5.0", 2: "6.0" },
  average: "5.60",
  evaluated_weight: "100.00",
};
// Su nota del examen está pendiente: la API no la manda, así que no cuenta como oficial.
const BRUNO = {
  enrollment: 12,
  student: { id: 22, email: "bruno@prueba.cl", full_name: "Bruno Soto" },
  grades: { 1: "4.5", 2: null },
  average: "4.50",
  evaluated_weight: "40.00",
};
const CAMILA = {
  enrollment: 13,
  student: { id: 23, email: "camila@prueba.cl", full_name: "Camila Rojas" },
  grades: { 1: null, 2: null },
  average: null,
  evaluated_weight: "0",
};

// Lo que devuelve la API del detalle: la tarjeta de la sección, la escala y los alumnos.
function detail({ students = [ANA, BRUNO, CAMILA], ...overview } = {}) {
  return { ...overviewOf(overview), scale: { min: "1.0", max: "7.0" }, students };
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

function renderPage({ path = "/reportes/notas/cursos/7/secciones/5", shell = false } = {}) {
  const session = { authenticated: true, user: { email: "decano@prueba.cl", roles: ["faculty_admin"] } };
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session }} shell={shell} />,
        children: [
          { path: "/reportes/notas/cursos/:courseId/secciones/:sectionId", element: <SectionGradeReportPage /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

function studentsTable() {
  return screen.getByRole("table", { name: "Notas por alumno y evaluación" });
}

// La fila de un alumno, por su encabezado de fila.
function studentRow(name) {
  return within(studentsTable()).getByRole("rowheader", { name: new RegExp(name) }).closest("tr");
}

function cellTexts(row) {
  return within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("SectionGradeReportPage (E10-04)", () => {
  it("muestra la sección con su resumen, sus evaluaciones y a cada alumno", async () => {
    apiFetch.mockResolvedValueOnce(detail());

    renderPage({ shell: true });

    expect(await screen.findByText("ICC4204 · Sección 1")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL);
    expect(screen.getByText("Ingeniería de Software · período 2026-20")).toBeTruthy();
    await waitFor(() => expect(pageTitle()).toBe("Sección 1 · ICC4204"));
    expect(within(breadcrumb()).getByRole("link", { name: "ICC4204" }).getAttribute("href")).toBe(
      "/reportes/notas/cursos/7",
    );

    // El resumen y los indicadores por evaluación de la sección.
    expect(screen.getByText("Aprobación")).toBeTruthy();
    expect(screen.getByText("4,3")).toBeTruthy();
    expect(screen.getByRole("table", { name: "Indicadores por evaluación" })).toBeTruthy();
    // Y cada alumno por separado.
    expect(within(studentsTable()).getAllByRole("rowheader")).toHaveLength(3);
  });

  it("muestra a cada alumno con sus notas oficiales por evaluación y su promedio", async () => {
    apiFetch.mockResolvedValueOnce(detail());

    renderPage();

    await screen.findByText("ICC4204 · Sección 1");
    const headers = within(studentsTable())
      .getAllByRole("columnheader")
      .map((th) => th.textContent);
    expect(headers).toEqual(["Alumno", "Control 140 %", "Examen60 %", "Promedio", "Evaluado"]);

    expect(cellTexts(studentRow("Ana Pérez"))).toEqual(["5,0", "6,0", "5,60", "100 %"]);
    expect(studentRow("Ana Pérez").textContent).toContain("ana@prueba.cl");
  });

  it("explica que el resumen redondea los promedios a un decimal", async () => {
    apiFetch.mockResolvedValueOnce(detail());

    renderPage();

    expect(await screen.findByText(/el resumen redondea cada uno a un decimal \(aprueba con 3,95 o más\)/)).toBeTruthy();
    expect(screen.getByText(/3 alumnos/)).toBeTruthy();
  });

  it("no cuenta como oficial una nota que la API no manda, y el promedio sale solo de lo oficial", async () => {
    apiFetch.mockResolvedValueOnce(detail());

    renderPage();

    await screen.findByText("ICC4204 · Sección 1");
    expect(cellTexts(studentRow("Bruno Soto"))).toEqual(["4,5", "— Sin nota oficial", "4,50", "40 %"]);
  });

  it("muestra un guion donde no hay nota y donde un alumno aún no tiene promedio", async () => {
    apiFetch.mockResolvedValueOnce(detail());

    renderPage();

    await screen.findByText("ICC4204 · Sección 1");
    expect(cellTexts(studentRow("Camila Rojas"))).toEqual([
      "— Sin nota oficial",
      "— Sin nota oficial",
      "— sin notas oficiales",
      "0 %",
    ]);
  });

  it("con ponderaciones inválidas avisa y los alumnos quedan sin promedio", async () => {
    apiFetch.mockResolvedValueOnce(
      detail({
        weights: { total: "70.00", valid: false },
        summary: emptySummaryOf("invalid_weights", { total: 1, invalidWeights: 1 }),
        students: [{ ...ANA, average: null, evaluated_weight: "40.00" }],
      }),
    );

    renderPage();

    expect(await screen.findByText("Las ponderaciones no son válidas")).toBeTruthy();
    expect(screen.getByText(/Total actual: 70 %/)).toBeTruthy();
    expect(cellTexts(studentRow("Ana Pérez"))[2]).toBe("— sin promedio por ponderaciones inválidas");
  });

  it("avisa cuando la sección está desactivada, pero igual la muestra", async () => {
    apiFetch.mockResolvedValueOnce(detail({ isActive: false }));

    renderPage();

    expect(await screen.findByText("Sección desactivada")).toBeTruthy();
    expect(within(studentsTable()).getAllByRole("rowheader")).toHaveLength(3);
  });

  it("avisa cuando la sección no tiene alumnos inscritos", async () => {
    apiFetch.mockResolvedValueOnce(detail({ students: [], summary: emptySummaryOf("no_grades", { total: 0 }) }));

    renderPage();

    expect(await screen.findByText("Esta sección todavía no tiene alumnos inscritos.")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Notas por alumno y evaluación" })).toBeNull();
  });

  it("avisa cuando la sección no tiene evaluaciones", async () => {
    apiFetch.mockResolvedValueOnce(
      detail({
        evaluations: [],
        weights: { total: "0", valid: false },
        summary: emptySummaryOf("invalid_weights", { total: 3 }),
      }),
    );

    renderPage();

    expect(await screen.findByText("Esta sección todavía no tiene evaluaciones.")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Indicadores por evaluación" })).toBeNull();
  });

  it("vuelve al curso", async () => {
    apiFetch.mockResolvedValueOnce(detail());

    renderPage();

    await screen.findByText("ICC4204 · Sección 1");
    expect(screen.getByRole("link", { name: "Volver al curso" }).getAttribute("href")).toBe("/reportes/notas/cursos/7");
  });

  it("devuelve al curso y a la lista el período con el que se llegó, sin pedir los períodos", async () => {
    apiFetch.mockResolvedValueOnce(detail());

    renderPage({ path: "/reportes/notas/cursos/7/secciones/5?period=11", shell: true });

    await screen.findByText("ICC4204 · Sección 1");
    // El breadcrumb lo declara la pantalla con los datos de la sección, ya cargados.
    await waitFor(() => expect(pageTitle()).toBe("Sección 1 · ICC4204"));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText("Período")).toBeNull();
    expect(screen.getByRole("link", { name: "Volver al curso" }).getAttribute("href")).toBe(
      "/reportes/notas/cursos/7?period=11",
    );
    expect(within(breadcrumb()).getByRole("link", { name: "ICC4204" }).getAttribute("href")).toBe(
      "/reportes/notas/cursos/7?period=11",
    );
    expect(within(breadcrumb()).getByRole("link", { name: "Reportes de notas" }).getAttribute("href")).toBe(
      "/reportes/notas?period=11",
    );
  });

  it("muestra el error de carga y reintenta", async () => {
    apiFetch.mockRejectedValueOnce(apiError(500, {})).mockResolvedValueOnce(detail());

    renderPage();

    expect(await screen.findByText("No se pudo cargar el reporte de la sección.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("ICC4204 · Sección 1")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("avisa que la sección no existe o no es de la facultad, sin ofrecer reintentar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(404, { detail: "La sección no existe." }));

    renderPage();

    expect(await screen.findByText("La sección no existe o no pertenece a tu facultad.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
    expect(screen.getByRole("link", { name: "Volver al curso" })).toBeTruthy();
  });

  it("avisa cuando no hay autorización, sin ofrecer reintentar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(403, { detail: "No tiene permiso." }));

    renderPage();

    expect(await screen.findByText("No tienes autorización para consultar este reporte.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("muestra la carga mientras llega el reporte", () => {
    apiFetch.mockReturnValueOnce(new Promise(() => {}));

    renderPage();

    expect(screen.getByText("Cargando reporte de la sección")).toBeTruthy();
  });
});
