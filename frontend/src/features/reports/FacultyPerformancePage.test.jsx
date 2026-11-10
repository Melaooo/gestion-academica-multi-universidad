import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { breadcrumb, pageTitle, TestLayout } from "../academics/testUtils";
import FacultyPerformancePage from "./FacultyPerformancePage";
import { FACULTIES_BODY, FACULTIES_URL, PERIODS, PERIODS_URL } from "./performanceFixtures";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

// Responde cada URL con lo que corresponde: los períodos y el reporte por facultad.
function mockApi({ periods = PERIODS, faculties = FACULTIES_BODY } = {}) {
  apiFetch.mockImplementation((url) => {
    if (url === PERIODS_URL) return Promise.resolve(periods);
    if (url.startsWith(FACULTIES_URL)) return Promise.resolve(faculties);
    return Promise.reject(new Error(`URL inesperada: ${url}`));
  });
}

function renderPage({ path = "/reportes/rendimiento", shell = false } = {}) {
  const session = { authenticated: true, user: { email: "rector@prueba.cl", roles: ["university_admin"] } };
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session }} shell={shell} />,
        children: [{ path: "/reportes/rendimiento", element: <FacultyPerformancePage /> }],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

function table() {
  return screen.findByRole("table", { name: "Rendimiento por facultad" });
}

// Las URL del reporte por facultad que se han pedido.
function requestedReports() {
  return apiFetch.mock.calls.map(([url]) => url).filter((url) => url.startsWith(FACULTIES_URL));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("FacultyPerformancePage (E10-05)", () => {
  it("pide el reporte del período por defecto y lo muestra en la tabla", async () => {
    mockApi();

    renderPage({ shell: true });

    const rows = within(await table()).getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(requestedReports()).toEqual([`${FACULTIES_URL}?period=12`]);
    expect(screen.getByLabelText("Período").value).toBe("12");
    expect(screen.getByText("Universidad de Prueba · período 2026-20 · 3 facultades")).toBeTruthy();
    expect(pageTitle()).toBe("Rendimiento por facultad");
    expect(within(breadcrumb()).getByRole("link", { name: "Inicio" }).getAttribute("href")).toBe("/inicio");
  });

  it("muestra los indicadores de cada facultad", async () => {
    mockApi();

    renderPage();

    await table();
    const row = screen.getByRole("link", { name: "Facultad de Ingeniería" }).closest("tr");
    expect(within(row).getByText("5,0")).toBeTruthy();
    expect(within(row).getByText("50 %", { selector: "td[data-label='Asistencia']" })).toBeTruthy();
    expect(within(row).getByText("2 de 2")).toBeTruthy();
  });

  it("una facultad sin datos aparece con la razón de cada indicador", async () => {
    mockApi();

    renderPage();

    await table();
    const row = screen.getByRole("link", { name: "Facultad de Derecho" }).closest("tr");
    expect(within(row).getAllByText("Sin notas oficiales registradas.")).toHaveLength(5);
    expect(within(row).getByText("Sin asistencias registradas.")).toBeTruthy();
  });

  it("enlaza cada facultad a sus cursos conservando el período", async () => {
    mockApi();

    renderPage();

    await table();
    expect(screen.getByRole("link", { name: "Facultad de Ingeniería" }).getAttribute("href")).toBe(
      "/reportes/rendimiento/facultades/1?period=12",
    );
  });

  it("al cambiar el período lo pone en la URL y vuelve a pedir el reporte", async () => {
    mockApi();

    const router = renderPage();

    await table();
    fireEvent.change(screen.getByLabelText("Período"), { target: { value: "11" } });

    await waitFor(() => expect(requestedReports()).toContain(`${FACULTIES_URL}?period=11`));
    expect(router.state.location.search).toBe("?period=11");
  });

  it("«Todos los períodos» pide el reporte sin filtro y queda en la URL como all", async () => {
    mockApi();

    const router = renderPage();

    await table();
    fireEvent.change(screen.getByLabelText("Período"), { target: { value: "" } });

    await waitFor(() => expect(requestedReports()).toContain(FACULTIES_URL));
    expect(router.state.location.search).toBe("?period=all");
  });

  it("respeta el período de la URL", async () => {
    mockApi();

    renderPage({ path: "/reportes/rendimiento?period=11" });

    await table();
    expect(requestedReports()).toEqual([`${FACULTIES_URL}?period=11`]);
    expect(screen.getByLabelText("Período").value).toBe("11");
  });

  it("con period=all en la URL pide todos los períodos", async () => {
    mockApi();

    renderPage({ path: "/reportes/rendimiento?period=all" });

    await table();
    expect(requestedReports()).toEqual([FACULTIES_URL]);
    expect(screen.getByLabelText("Período").value).toBe("");
  });

  it("un período de la URL que no existe usa el de por defecto", async () => {
    mockApi();

    renderPage({ path: "/reportes/rendimiento?period=999" });

    await table();
    expect(requestedReports()).toEqual([`${FACULTIES_URL}?period=12`]);
  });

  it("sin un período por defecto pide todos los períodos", async () => {
    mockApi({ periods: PERIODS.map((period) => ({ ...period, is_default: false })) });

    renderPage();

    await table();
    expect(requestedReports()).toEqual([FACULTIES_URL]);
  });

  it("no pide el reporte hasta saber el período", () => {
    apiFetch.mockReturnValue(new Promise(() => {}));

    renderPage();

    expect(screen.getByText("Cargando rendimiento por facultad")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith(PERIODS_URL);
  });

  it("avisa que los promedios son a la fecha", async () => {
    mockApi();

    renderPage();

    await table();
    expect(screen.getByText("Promedios a la fecha")).toBeTruthy();
  });

  it("avisa cuando la universidad no tiene facultades activas", async () => {
    mockApi({ faculties: { ...FACULTIES_BODY, faculties: [] } });

    renderPage();

    expect(await screen.findByText("Esta universidad no tiene facultades activas.")).toBeTruthy();
  });

  it("muestra el error de carga del reporte y reintenta", async () => {
    let reports = 0;
    apiFetch.mockImplementation((url) => {
      if (url === PERIODS_URL) return Promise.resolve(PERIODS);
      reports += 1;
      return reports === 1 ? Promise.reject(apiError(500, {})) : Promise.resolve(FACULTIES_BODY);
    });

    renderPage();

    expect(await screen.findByText("No se pudo cargar el reporte de rendimiento.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await table()).toBeTruthy();
  });

  it("muestra el error si no cargan los períodos y no pide el reporte", async () => {
    apiFetch.mockRejectedValue(apiError(500, {}));

    renderPage();

    expect(await screen.findByText("No se pudo cargar el reporte de rendimiento.")).toBeTruthy();
    expect(requestedReports()).toEqual([]);
  });

  it("avisa cuando no hay autorización y no ofrece reintentar", async () => {
    apiFetch.mockRejectedValue(apiError(403, { detail: "No tiene permiso." }));

    renderPage();

    expect(await screen.findByText("No tienes autorización para consultar este reporte.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });
});
