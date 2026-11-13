import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { breadcrumb, pageTitle, TestLayout } from "../academics/testUtils";
import {
  PERIODS,
  PERIODS_URL,
  PROGRAM_COURSES_BODY,
  SUPERADMIN_SESSION,
  UNIVERSITIES,
  UNIVERSITIES_URL,
  UNIVERSITY_ADMIN_SESSION,
} from "./performanceFixtures";
import ProgramCoursesPerformancePage from "./ProgramCoursesPerformancePage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const COURSES_URL = "/api/reports/university/programs/3/courses/performance/";

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

// Responde cada URL con lo que corresponde: los períodos y el reporte por curso.
function mockApi({ courses = PROGRAM_COURSES_BODY } = {}) {
  apiFetch.mockImplementation((url) => {
    if (url === PERIODS_URL) return Promise.resolve(PERIODS);
    if (url.startsWith(COURSES_URL)) return Promise.resolve(courses);
    return Promise.reject(new Error(`URL inesperada: ${url}`));
  });
}

function renderPage({
  path = "/reportes/carreras/3?period=11",
  shell = false,
  session = UNIVERSITY_ADMIN_SESSION,
} = {}) {
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session }} shell={shell} />,
        children: [{ path: "/reportes/carreras/:programId", element: <ProgramCoursesPerformancePage /> }],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

function table() {
  return screen.findByRole("table", { name: "Rendimiento por curso de Ingeniería Civil" });
}

function requestedReports() {
  return apiFetch.mock.calls.map(([url]) => url).filter((url) => url.startsWith(COURSES_URL));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ProgramCoursesPerformancePage (E10-06)", () => {
  it("pide los cursos de la carrera del período de la URL", async () => {
    mockApi();

    renderPage();

    await table();
    expect(requestedReports()).toEqual([`${COURSES_URL}?period=11`]);
    expect(
      screen.getByText("Ingeniería Civil · Facultad de Ingeniería · período 2025-10 · 2 cursos"),
    ).toBeTruthy();
  });

  it("muestra la sigla y el nombre de cada curso con sus indicadores, sin la columna de carrera", async () => {
    mockApi();

    renderPage();

    const report = await table();
    const row = screen.getByText("ICC1001").closest("tr");
    expect(within(row).getByText("Programación")).toBeTruthy();
    expect(within(row).getByText("4,5")).toBeTruthy();
    expect(within(row).getByText("90 %", { selector: "td[data-label='Asistencia']" })).toBeTruthy();
    expect(within(row).getByText("3 de 3")).toBeTruthy();
    // Todos los cursos son de la misma carrera: repetirla en cada fila no aporta.
    expect(within(report).queryByRole("columnheader", { name: "Carrera" })).toBeNull();
  });

  it("un curso sin notas ni asistencia aparece con la razón de cada indicador", async () => {
    mockApi();

    renderPage();

    await table();
    const row = screen.getByText("ICC4204").closest("tr");
    expect(within(row).getAllByText("Sin notas oficiales registradas.")).toHaveLength(5);
    expect(within(row).getByText("Sin asistencias registradas.")).toBeTruthy();
    expect(within(row).getByText("0 de 2")).toBeTruthy();
  });

  it("pone el nombre de la carrera en el título y el período en las migas y en el botón de volver", async () => {
    mockApi();

    renderPage({ shell: true });

    await table();
    // El título cambia al llegar los datos, un instante después de que aparece la tabla.
    await waitFor(() => expect(pageTitle()).toBe("Rendimiento · Ingeniería Civil"));
    expect(
      within(breadcrumb()).getByRole("link", { name: "Rendimiento por carrera" }).getAttribute("href"),
    ).toBe("/reportes/carreras?period=11");
    expect(screen.getByRole("link", { name: "Volver a las carreras" }).getAttribute("href")).toBe(
      "/reportes/carreras?period=11",
    );
  });

  it("sin período en la URL usa el de por defecto", async () => {
    mockApi();

    renderPage({ path: "/reportes/carreras/3" });

    await table();
    expect(requestedReports()).toEqual([`${COURSES_URL}?period=12`]);
  });

  it("al cambiar el período vuelve a pedir los cursos", async () => {
    mockApi();

    const router = renderPage();

    await table();
    fireEvent.change(screen.getByLabelText("Período"), { target: { value: "12" } });

    await waitFor(() => expect(requestedReports()).toContain(`${COURSES_URL}?period=12`));
    expect(router.state.location.search).toBe("?period=12");
  });

  it("explica que solo salen los cursos con secciones en el período", async () => {
    mockApi();

    renderPage();

    await table();
    expect(screen.getByText("Cursos con secciones en el período")).toBeTruthy();
  });

  it("avisa cuando la carrera no tiene cursos con secciones en el período", async () => {
    mockApi({ courses: { ...PROGRAM_COURSES_BODY, courses: [] } });

    renderPage();

    expect(
      await screen.findByText("Esta carrera no tiene cursos con secciones en el período elegido."),
    ).toBeTruthy();
  });

  it("avisa cuando la carrera no existe y no ofrece reintentar", async () => {
    apiFetch.mockImplementation((url) =>
      url === PERIODS_URL ? Promise.resolve(PERIODS) : Promise.reject(apiError(404, { detail: "La carrera no existe." })),
    );

    renderPage();

    expect(
      await screen.findByText("La carrera no existe, está desactivada o no pertenece a tu universidad."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
    expect(screen.getByRole("link", { name: "Volver a las carreras" })).toBeTruthy();
  });

  it("muestra el error de carga y reintenta", async () => {
    let reports = 0;
    apiFetch.mockImplementation((url) => {
      if (url === PERIODS_URL) return Promise.resolve(PERIODS);
      reports += 1;
      return reports === 1 ? Promise.reject(apiError(500, {})) : Promise.resolve(PROGRAM_COURSES_BODY);
    });

    renderPage();

    expect(await screen.findByText("No se pudo cargar el reporte de rendimiento.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await table()).toBeTruthy();
  });

  it("avisa cuando no hay autorización", async () => {
    apiFetch.mockRejectedValue(apiError(403, { detail: "No tiene permiso." }));

    renderPage();

    expect(await screen.findByText("No tienes autorización para consultar este reporte.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });
});

// El SuperAdmin llega desde la lista con la universidad en la URL.
function mockSuperadminApi() {
  apiFetch.mockImplementation((url) => {
    if (url === UNIVERSITIES_URL) return Promise.resolve(UNIVERSITIES);
    if (url.startsWith(PERIODS_URL)) return Promise.resolve(PERIODS);
    if (url.startsWith(COURSES_URL)) return Promise.resolve(PROGRAM_COURSES_BODY);
    return Promise.reject(new Error(`URL inesperada: ${url}`));
  });
}

describe("ProgramCoursesPerformancePage: SuperAdmin", () => {
  it("pide los cursos de la universidad de la URL y la conserva al volver, sin selector de universidad", async () => {
    mockSuperadminApi();

    renderPage({ path: "/reportes/carreras/3?university=2&period=11", session: SUPERADMIN_SESSION });

    await table();
    expect(requestedReports()).toEqual([`${COURSES_URL}?university=2&period=11`]);
    expect(screen.queryByLabelText("Universidad")).toBeNull();
    expect(screen.getByRole("link", { name: "Volver a las carreras" }).getAttribute("href")).toBe(
      "/reportes/carreras?university=2&period=11",
    );
  });

  it("sin universidad en la URL pide elegirla en la lista y no pide el reporte", async () => {
    mockSuperadminApi();

    renderPage({ path: "/reportes/carreras/3", session: SUPERADMIN_SESSION });

    expect(
      await screen.findByText("Elige primero una universidad en el reporte de rendimiento por carrera."),
    ).toBeTruthy();
    expect(requestedReports()).toEqual([]);
  });
});
