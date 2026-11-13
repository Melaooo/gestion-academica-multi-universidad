import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { breadcrumb, pageTitle, TestLayout } from "../academics/testUtils";
import CourseGradeReportsPage from "./CourseGradeReportsPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const URL = "/api/reports/faculty/courses/";
const PERIODS_URL = "/api/reports/faculty/periods/";
// Los períodos que ofrece la API (la forma de `faculty_periods`): 2026-20 es el de por defecto.
const PERIODS = [
  { id: 12, code: "2026-20", university_id: 1, is_default: true },
  { id: 11, code: "2025-10", university_id: 1, is_default: false },
];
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

// Responde cada URL con lo que corresponde: los períodos y la lista de cursos. `courses` puede ser una
// función de la URL pedida, para responder distinto según el período.
function mockApi({ periods = PERIODS, courses = [ICC4204, MAT1000] } = {}) {
  apiFetch.mockImplementation((url) => {
    if (url === PERIODS_URL) return Promise.resolve(periods);
    if (url.startsWith(URL)) return Promise.resolve(typeof courses === "function" ? courses(url) : courses);
    return Promise.reject(new Error(`URL inesperada: ${url}`));
  });
}

function renderPage({ path = "/reportes/notas", shell = false } = {}) {
  const session = { authenticated: true, user: { email: "decano@prueba.cl", roles: ["faculty_admin"] } };
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session }} shell={shell} />,
        children: [{ path: "/reportes/notas", element: <CourseGradeReportsPage /> }],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

function table() {
  return screen.getByRole("table", { name: "Cursos disponibles para reportes de notas" });
}

// Las URL de la lista de cursos que se han pedido.
function requestedCourses() {
  return apiFetch.mock.calls.map(([url]) => url).filter((url) => url.startsWith(URL));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("CourseGradeReportsPage (E10-04)", () => {
  it("lista los cursos de la facultad del período por defecto y enlaza al reporte de cada uno", async () => {
    mockApi();

    renderPage({ shell: true });

    expect(await screen.findByText("2 de 2")).toBeTruthy();
    expect(requestedCourses()).toEqual([`${URL}?period=12`]);
    expect(screen.getByLabelText("Período").value).toBe("12");
    expect(pageTitle()).toBe("Reportes de notas");
    expect(within(breadcrumb()).getByRole("link", { name: "Inicio" }).getAttribute("href")).toBe("/inicio");

    expect(within(table()).getAllByRole("row")).toHaveLength(3);
    const row = screen.getByRole("link", { name: "ICC4204" }).closest("tr");
    expect(within(row).getByText("Ingeniería de Software")).toBeTruthy();
    expect(within(row).getByText("Ingeniería Civil en Computación")).toBeTruthy();
    expect(screen.getByRole("link", { name: "ICC4204" }).getAttribute("href")).toBe("/reportes/notas/cursos/7?period=12");
    expect(within(row).getByRole("link", { name: "Ver reporte" }).getAttribute("href")).toBe(
      "/reportes/notas/cursos/7?period=12",
    );
  });

  it("filtra los cursos por sigla, nombre o carrera", async () => {
    mockApi();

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
    mockApi({ courses: [ICC4204] });

    renderPage();

    await screen.findByText("1 de 1");
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar cursos" }), { target: { value: "zzz" } });

    expect(screen.getByText("Ningún curso coincide con la búsqueda.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("avisa cuando no hay cursos con secciones en el período elegido", async () => {
    mockApi({ courses: [] });

    renderPage();

    expect(await screen.findByText("No hay cursos con secciones en el período elegido.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("sin ningún período, la facultad no tiene cursos que reportar y no hay selector", async () => {
    mockApi({ periods: [], courses: [] });

    renderPage();

    expect(await screen.findByText("No hay cursos disponibles para reportar.")).toBeTruthy();
    expect(requestedCourses()).toEqual([URL]);
    expect(screen.queryByLabelText("Período")).toBeNull();
  });

  it("muestra la carga y no pide los cursos hasta saber el período", () => {
    apiFetch.mockReturnValue(new Promise(() => {}));

    renderPage();

    expect(screen.getByText("Cargando cursos")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith(PERIODS_URL);
  });

  it("el selector no ofrece «Todos los períodos» y al cambiarlo pone el período en la URL y vuelve a pedir", async () => {
    mockApi({ courses: (url) => (url.endsWith("?period=11") ? [MAT1000] : [ICC4204, MAT1000]) });

    const router = renderPage();

    await screen.findByText("2 de 2");
    const select = screen.getByLabelText("Período");
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual(["2026-20", "2025-10"]);

    fireEvent.change(select, { target: { value: "11" } });

    expect(await screen.findByText("1 de 1")).toBeTruthy();
    expect(requestedCourses()).toEqual([`${URL}?period=12`, `${URL}?period=11`]);
    expect(router.state.location.search).toBe("?period=11");
    expect(screen.getByRole("link", { name: "MAT1000" }).getAttribute("href")).toBe("/reportes/notas/cursos/8?period=11");
  });

  it("respeta el período de la URL", async () => {
    mockApi();

    renderPage({ path: "/reportes/notas?period=11" });

    await screen.findByText("2 de 2");
    expect(requestedCourses()).toEqual([`${URL}?period=11`]);
    expect(screen.getByLabelText("Período").value).toBe("11");
  });

  it("un período de la URL que no existe, o «all», usa el de por defecto", async () => {
    mockApi();

    renderPage({ path: "/reportes/notas?period=999" });
    await screen.findByText("2 de 2");
    expect(requestedCourses()).toEqual([`${URL}?period=12`]);

    cleanup();
    vi.clearAllMocks();
    renderPage({ path: "/reportes/notas?period=all" });
    await screen.findByText("2 de 2");
    expect(requestedCourses()).toEqual([`${URL}?period=12`]);
  });

  it("sin un período por defecto elige el más reciente, que la API manda primero", async () => {
    mockApi({ periods: PERIODS.map((period) => ({ ...period, is_default: false })) });

    renderPage();

    await screen.findByText("2 de 2");
    expect(requestedCourses()).toEqual([`${URL}?period=12`]);
    expect(screen.getByLabelText("Período").value).toBe("12");
  });

  it("muestra el error de carga y reintenta", async () => {
    let requests = 0;
    apiFetch.mockImplementation((url) => {
      if (url === PERIODS_URL) return Promise.resolve(PERIODS);
      requests += 1;
      return requests === 1 ? Promise.reject(apiError(500, {})) : Promise.resolve([ICC4204]);
    });

    renderPage();

    expect(await screen.findByText("No se pudieron cargar los cursos.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("link", { name: "ICC4204" })).toBeTruthy();
    expect(requestedCourses()).toHaveLength(2);
  });

  it("muestra el error si no cargan los períodos y no pide los cursos", async () => {
    apiFetch.mockRejectedValue(apiError(500, {}));

    renderPage();

    expect(await screen.findByText("No se pudieron cargar los cursos.")).toBeTruthy();
    expect(requestedCourses()).toEqual([]);
  });

  it("avisa cuando no hay autorización y no ofrece reintentar", async () => {
    apiFetch.mockRejectedValue(apiError(403, { detail: "No tiene permiso." }));

    renderPage();

    expect(await screen.findByText("No tienes autorización para consultar reportes de notas.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });
});
