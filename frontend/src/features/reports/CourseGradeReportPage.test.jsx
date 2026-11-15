import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { breadcrumb, pageTitle, TestLayout } from "../academics/testUtils";
import CourseGradeReportPage from "./CourseGradeReportPage";
import { COURSE, emptySummaryOf, overviewOf, summaryOf } from "./gradeReportFixtures";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const URL = "/api/reports/faculty/courses/7/grade-report/";
const PERIODS_URL = "/api/reports/faculty/periods/";
// Los períodos que ofrece la API (la forma de `faculty_periods`): 2026-20 es el de por defecto.
const PERIODS = [
  { id: 12, code: "2026-20", university_id: 1, is_default: true },
  { id: 11, code: "2025-10", university_id: 1, is_default: false },
];

function report({ sections = [overviewOf()], summary = summaryOf({ average: "4.7" }), pending = 0 } = {}) {
  return { course: COURSE, summary, pending_grades: pending, sections };
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

// Responde cada URL con lo que corresponde: los períodos y el reporte del curso (`body`, o una función
// de la URL pedida para responder distinto según el período). Con `failure`, el reporte falla.
function mockApi(body = report(), { periods = PERIODS, failure = null } = {}) {
  apiFetch.mockImplementation((url) => {
    if (url === PERIODS_URL) return Promise.resolve(periods);
    if (url.startsWith(URL)) {
      if (failure) return Promise.reject(failure);
      return Promise.resolve(typeof body === "function" ? body(url) : body);
    }
    return Promise.reject(new Error(`URL inesperada: ${url}`));
  });
}

function renderPage({ path = "/reportes/notas/cursos/7", shell = false } = {}) {
  const session = { authenticated: true, user: { email: "decano@prueba.cl", roles: ["faculty_admin"] } };
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session }} shell={shell} />,
        children: [{ path: "/reportes/notas/cursos/:courseId", element: <CourseGradeReportPage /> }],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

// Las URL del reporte del curso que se han pedido.
function requestedReports() {
  return apiFetch.mock.calls.map(([url]) => url).filter((url) => url.startsWith(URL));
}

// La tarjeta (<section>) que tiene ese título.
function card(title) {
  return screen.getByRole("heading", { name: title }).closest("section");
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("CourseGradeReportPage (E10-04)", () => {
  it("resume el curso y muestra arriba el resumen de todo el curso", async () => {
    mockApi(report());

    renderPage({ shell: true });

    expect(await screen.findByText("ICC4204 · Ingeniería de Software")).toBeTruthy();
    expect(requestedReports()).toEqual([`${URL}?period=12`]);
    expect(screen.getByLabelText("Período").value).toBe("12");
    expect(screen.getByText("Ingeniería Civil en Computación · Facultad de Ingeniería")).toBeTruthy();
    // El título y el breadcrumb los declara la pantalla con los datos del curso, ya cargados.
    await waitFor(() => expect(pageTitle()).toBe("Reporte · ICC4204"));
    expect(within(breadcrumb()).getByRole("link", { name: "Reportes de notas" }).getAttribute("href")).toBe(
      "/reportes/notas?period=12",
    );

    const summary = card("Resumen del curso");
    expect(within(summary).getByText("Junta las inscripciones de 1 sección. Las evaluaciones se ven dentro de cada sección.")).toBeTruthy();
    expect(within(summary).getByText("4,7")).toBeTruthy();
    expect(within(summary).getByText("Aprobación")).toBeTruthy();
  });

  it("muestra una tarjeta por sección con sus evaluaciones y un enlace al detalle", async () => {
    mockApi(
      report({
        sections: [
          overviewOf({ id: 5, number: 1 }),
          overviewOf({ id: 6, number: 2, periodCode: "2025-10", summary: summaryOf({ total: 1, withAverage: 1 }) }),
        ],
      }),
    );

    renderPage();

    const primera = await screen.findByRole("heading", { name: "Sección 1" });
    expect(primera).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Sección 2" })).toBeTruthy();

    expect(within(card("Sección 1")).getByText("período 2026-20 · 3 inscripciones · 2 evaluaciones")).toBeTruthy();
    expect(within(card("Sección 2")).getByText("período 2025-10 · 1 inscripción · 2 evaluaciones")).toBeTruthy();

    // Cada sección trae la tabla de indicadores de sus propias evaluaciones.
    expect(screen.getAllByRole("table", { name: "Indicadores por evaluación" })).toHaveLength(2);
    expect(within(card("Sección 1")).getByRole("link", { name: "Ver detalle" }).getAttribute("href")).toBe(
      "/reportes/notas/cursos/7/secciones/5?period=12",
    );
    expect(within(card("Sección 2")).getByRole("link", { name: "Ver detalle" }).getAttribute("href")).toBe(
      "/reportes/notas/cursos/7/secciones/6?period=12",
    );
  });

  it("las tarjetas de sección no repiten el resumen de notas: eso vive en el detalle", async () => {
    mockApi(report({ sections: [overviewOf({ id: 5, number: 1 }), overviewOf({ id: 6, number: 2 })] }));

    renderPage();

    await screen.findByRole("heading", { name: "Sección 2" });
    for (const title of ["Sección 1", "Sección 2"]) {
      const section = card(title);
      // Ninguna tarjeta de métricas (promedio, aprobación, avance…). La columna «Promedio» de la
      // tabla de evaluaciones no es una métrica, por eso se busca la tarjeta y no el texto.
      expect(section.querySelector(".sga-metric")).toBeNull();
      // Pero sí traen los indicadores de sus evaluaciones.
      expect(within(section).getByRole("table", { name: "Indicadores por evaluación" })).toBeTruthy();
    }
    // El resumen del curso, arriba, se mantiene.
    expect(within(card("Resumen del curso")).getByText("Aprobación")).toBeTruthy();
  });

  it("no muestra la lista de alumnos: esa vive en el detalle de la sección", async () => {
    mockApi(report());

    renderPage();

    await screen.findByRole("heading", { name: "Sección 1" });
    expect(screen.queryByRole("table", { name: "Notas por alumno y evaluación" })).toBeNull();
  });

  it("avisa cuántas notas están pendientes de validación", async () => {
    mockApi(report({ pending: 3 }));

    renderPage();

    expect(await screen.findByText("Notas pendientes de validación")).toBeTruthy();
    expect(screen.getByText(/Hay 3 notas pendientes de validación en este curso/)).toBeTruthy();
    expect(screen.getByText(/No cuentan en ningún promedio hasta que se aprueben/)).toBeTruthy();
  });

  it("habla en singular cuando hay una sola nota pendiente", async () => {
    mockApi(report({ pending: 1 }));

    renderPage();

    expect(await screen.findByText(/Hay 1 nota pendiente de validación en este curso/)).toBeTruthy();
  });

  it("no avisa de pendientes cuando no hay ninguna", async () => {
    mockApi(report({ pending: 0 }));

    renderPage();

    await screen.findByRole("heading", { name: "Sección 1" });
    expect(screen.queryByText("Notas pendientes de validación")).toBeNull();
  });

  it("sin ninguna métrica en el curso muestra un solo mensaje en el resumen", async () => {
    mockApi(report({ summary: emptySummaryOf("no_grades", { total: 2, noGrades: 2 }) }));

    renderPage();

    const summary = await screen.findByRole("heading", { name: "Resumen del curso" });
    expect(summary).toBeTruthy();
    expect(within(card("Resumen del curso")).getByText("Sin métricas para mostrar en este curso.")).toBeTruthy();
    expect(card("Resumen del curso").querySelector(".sga-metric")).toBeNull();
  });

  it("avisa cuando una sección está desactivada, pero igual la muestra", async () => {
    mockApi(report({ sections: [overviewOf({ isActive: false })] }));

    renderPage();

    expect(await screen.findByText("Sección desactivada")).toBeTruthy();
    expect(within(card("Sección 1")).getByRole("table", { name: "Indicadores por evaluación" })).toBeTruthy();
  });

  it("con ponderaciones inválidas la sección avisa y no muestra el resumen, pero sí sus evaluaciones", async () => {
    mockApi(
      report({
        sections: [
          overviewOf({
            weights: { total: "70.00", valid: false },
            summary: emptySummaryOf("invalid_weights", { total: 2, invalidWeights: 2 }),
          }),
        ],
      }),
    );

    renderPage();

    expect(await screen.findByText("Las ponderaciones no son válidas")).toBeTruthy();
    expect(screen.getByText(/Total actual: 70 %/)).toBeTruthy();
    expect(within(card("Sección 1")).queryByText("Aprobación")).toBeNull();
    expect(within(card("Sección 1")).getByRole("table", { name: "Indicadores por evaluación" })).toBeTruthy();
  });

  it("avisa cuando una sección no tiene evaluaciones", async () => {
    mockApi(
      report({
        sections: [
          overviewOf({
            evaluations: [],
            weights: { total: "0", valid: false },
            summary: emptySummaryOf("invalid_weights", { total: 0 }),
          }),
        ],
      }),
    );

    renderPage();

    expect(await screen.findByText("Esta sección todavía no tiene evaluaciones.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    // Sin evaluaciones no hay ponderaciones que corregir.
    expect(screen.queryByText("Las ponderaciones no son válidas")).toBeNull();
  });

  it("avisa cuando el curso no tiene secciones en el período y no muestra un resumen vacío", async () => {
    mockApi(report({ sections: [], summary: emptySummaryOf("no_grades", { total: 0 }) }));

    renderPage();

    expect(await screen.findByText("Este curso no tiene secciones en el período elegido.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Resumen del curso" })).toBeNull();
  });

  it("sin ningún período avisa que el curso todavía no tiene secciones y no hay selector", async () => {
    mockApi(report({ sections: [], summary: emptySummaryOf("no_grades", { total: 0 }) }), { periods: [] });

    renderPage();

    expect(await screen.findByText("Este curso todavía no tiene secciones.")).toBeTruthy();
    expect(requestedReports()).toEqual([URL]);
    expect(screen.queryByLabelText("Período")).toBeNull();
  });

  it("el selector no ofrece «Todos los períodos» y al cambiarlo vuelve a pedir el reporte de ese período", async () => {
    mockApi((url) =>
      url.endsWith("?period=11")
        ? report({ sections: [overviewOf({ id: 6, number: 1, periodCode: "2025-10" })] })
        : report({ sections: [overviewOf({ id: 5, number: 1 })] }),
    );

    const router = renderPage();

    await screen.findByText("período 2026-20 · 3 inscripciones · 2 evaluaciones");
    const select = screen.getByLabelText("Período");
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(["2026-20", "2025-10"]);

    fireEvent.change(select, { target: { value: "11" } });

    expect(await screen.findByText("período 2025-10 · 3 inscripciones · 2 evaluaciones")).toBeTruthy();
    expect(requestedReports()).toEqual([`${URL}?period=12`, `${URL}?period=11`]);
    expect(router.state.location.search).toBe("?period=11");
    expect(screen.getByRole("link", { name: "Ver detalle" }).getAttribute("href")).toBe(
      "/reportes/notas/cursos/7/secciones/6?period=11",
    );
    expect(screen.getByRole("link", { name: "Volver a reportes" }).getAttribute("href")).toBe("/reportes/notas?period=11");
  });

  it("respeta el período de la URL, con el que llega desde la lista de cursos", async () => {
    mockApi();

    renderPage({ path: "/reportes/notas/cursos/7?period=11" });

    await screen.findByText("ICC4204 · Ingeniería de Software");
    expect(requestedReports()).toEqual([`${URL}?period=11`]);
    expect(screen.getByLabelText("Período").value).toBe("11");
  });

  it("muestra el error si no cargan los períodos y no pide el reporte", async () => {
    apiFetch.mockRejectedValue(apiError(500, {}));

    renderPage();

    expect(await screen.findByText("No se pudo cargar el reporte de notas.")).toBeTruthy();
    expect(requestedReports()).toEqual([]);
  });

  it("vuelve al listado de reportes", async () => {
    mockApi(report());

    renderPage();

    await screen.findByText("ICC4204 · Ingeniería de Software");
    expect(screen.getByRole("link", { name: "Volver a reportes" }).getAttribute("href")).toBe("/reportes/notas?period=12");
  });

  it("muestra el error de carga y reintenta", async () => {
    let requests = 0;
    apiFetch.mockImplementation((url) => {
      if (url === PERIODS_URL) return Promise.resolve(PERIODS);
      requests += 1;
      return requests === 1 ? Promise.reject(apiError(500, {})) : Promise.resolve(report());
    });

    renderPage();

    expect(await screen.findByText("No se pudo cargar el reporte de notas.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("ICC4204 · Ingeniería de Software")).toBeTruthy();
    expect(requestedReports()).toHaveLength(2);
  });

  it("avisa que el curso no existe o no es de la facultad, sin ofrecer reintentar", async () => {
    mockApi(report(), { failure: apiError(404, { detail: "El curso no existe." }) });

    renderPage();

    expect(await screen.findByText("El curso no existe o no pertenece a tu facultad.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("avisa cuando no hay autorización, sin ofrecer reintentar", async () => {
    apiFetch.mockRejectedValue(apiError(403, { detail: "No tiene permiso." }));

    renderPage();

    expect(await screen.findByText("No tienes autorización para consultar este reporte.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("muestra la carga mientras llega el reporte", () => {
    apiFetch.mockReturnValue(new Promise(() => {}));

    renderPage();

    expect(screen.getByText("Cargando reporte de notas")).toBeTruthy();
  });
});
