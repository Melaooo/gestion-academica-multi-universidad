import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { breadcrumb, pageTitle, TestLayout } from "../academics/testUtils";
import FacultyCoursesPerformancePage from "./FacultyCoursesPerformancePage";
import {
  COURSES_BODY,
  PERIODS,
  PERIODS_URL,
  SUPERADMIN_SESSION,
  UNIVERSITIES,
  UNIVERSITIES_URL,
  UNIVERSITY_ADMIN_SESSION,
} from "./performanceFixtures";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const COURSES_URL = "/api/reports/university/faculties/1/courses/performance/";

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

// Responde cada URL con lo que corresponde: los períodos y el reporte por curso.
function mockApi({ courses = COURSES_BODY } = {}) {
  apiFetch.mockImplementation((url) => {
    if (url === PERIODS_URL) return Promise.resolve(PERIODS);
    if (url.startsWith(COURSES_URL)) return Promise.resolve(courses);
    return Promise.reject(new Error(`URL inesperada: ${url}`));
  });
}

function renderPage({
  path = "/reportes/rendimiento/facultades/1?period=11",
  shell = false,
  session = UNIVERSITY_ADMIN_SESSION,
} = {}) {
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session }} shell={shell} />,
        children: [
          { path: "/reportes/rendimiento/facultades/:facultyId", element: <FacultyCoursesPerformancePage /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

function table() {
  return screen.findByRole("table", { name: "Rendimiento por curso de Facultad de Ingeniería" });
}

function requestedReports() {
  return apiFetch.mock.calls.map(([url]) => url).filter((url) => url.startsWith(COURSES_URL));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("FacultyCoursesPerformancePage (E10-05)", () => {
  it("pide los cursos de la facultad del período de la URL", async () => {
    mockApi();

    renderPage();

    await table();
    expect(requestedReports()).toEqual([`${COURSES_URL}?period=11`]);
    expect(screen.getByText("Facultad de Ingeniería · período 2025-10 · 2 cursos")).toBeTruthy();
  });

  it("muestra la sigla, el nombre y la carrera de cada curso con sus indicadores", async () => {
    mockApi();

    renderPage();

    await table();
    const row = screen.getByText("ICC1001").closest("tr");
    expect(within(row).getByText("Programación")).toBeTruthy();
    expect(within(row).getByText("Ingeniería Civil")).toBeTruthy();
    expect(within(row).getByText("4,5")).toBeTruthy();
    expect(within(row).getByText("90 %", { selector: "td[data-label='Asistencia']" })).toBeTruthy();
    expect(within(row).getByText("3 de 3")).toBeTruthy();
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

  it("pone el nombre de la facultad en el título y el período en las migas y en el botón de volver", async () => {
    mockApi();

    renderPage({ shell: true });

    await table();
    // El título cambia al llegar los datos, un instante después de que aparece la tabla.
    await waitFor(() => expect(pageTitle()).toBe("Rendimiento · Facultad de Ingeniería"));
    expect(
      within(breadcrumb()).getByRole("link", { name: "Rendimiento por facultad" }).getAttribute("href"),
    ).toBe("/reportes/rendimiento?period=11");
    expect(screen.getByRole("link", { name: "Volver a las facultades" }).getAttribute("href")).toBe(
      "/reportes/rendimiento?period=11",
    );
  });

  it("sin período en la URL usa el de por defecto", async () => {
    mockApi();

    renderPage({ path: "/reportes/rendimiento/facultades/1" });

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

  it("avisa cuando la facultad no tiene cursos con secciones en el período", async () => {
    mockApi({ courses: { ...COURSES_BODY, courses: [] } });

    renderPage();

    expect(
      await screen.findByText("Esta facultad no tiene cursos con secciones en el período elegido."),
    ).toBeTruthy();
  });

  it("avisa cuando la facultad no existe y no ofrece reintentar", async () => {
    apiFetch.mockImplementation((url) =>
      url === PERIODS_URL ? Promise.resolve(PERIODS) : Promise.reject(apiError(404, { detail: "La facultad no existe." })),
    );

    renderPage();

    expect(
      await screen.findByText("La facultad no existe, está desactivada o no pertenece a tu universidad."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
    expect(screen.getByRole("link", { name: "Volver a las facultades" })).toBeTruthy();
  });

  it("muestra el error de carga y reintenta", async () => {
    let reports = 0;
    apiFetch.mockImplementation((url) => {
      if (url === PERIODS_URL) return Promise.resolve(PERIODS);
      reports += 1;
      return reports === 1 ? Promise.reject(apiError(500, {})) : Promise.resolve(COURSES_BODY);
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
    if (url.startsWith(COURSES_URL)) return Promise.resolve(COURSES_BODY);
    return Promise.reject(new Error(`URL inesperada: ${url}`));
  });
}

describe("FacultyCoursesPerformancePage: SuperAdmin", () => {
  it("pide los cursos de la universidad de la URL y la conserva al volver, sin selector de universidad", async () => {
    mockSuperadminApi();

    renderPage({
      path: "/reportes/rendimiento/facultades/1?university=2&period=11",
      session: SUPERADMIN_SESSION,
      shell: true,
    });

    await table();
    expect(apiFetch).toHaveBeenCalledWith(`${PERIODS_URL}?university=2`);
    expect(requestedReports()).toEqual([`${COURSES_URL}?university=2&period=11`]);
    expect(screen.queryByLabelText("Universidad")).toBeNull();
    expect(screen.getByRole("link", { name: "Volver a las facultades" }).getAttribute("href")).toBe(
      "/reportes/rendimiento?university=2&period=11",
    );
    expect(
      within(breadcrumb()).getByRole("link", { name: "Rendimiento por facultad" }).getAttribute("href"),
    ).toBe("/reportes/rendimiento?university=2&period=11");
  });

  it("sin universidad en la URL pide elegirla en la lista y no pide el reporte", async () => {
    mockSuperadminApi();

    renderPage({ path: "/reportes/rendimiento/facultades/1", session: SUPERADMIN_SESSION });

    expect(
      await screen.findByText("Elige primero una universidad en el reporte de rendimiento por facultad."),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Volver a las facultades" }).getAttribute("href")).toBe(
      "/reportes/rendimiento",
    );
    expect(requestedReports()).toEqual([]);
  });
});
