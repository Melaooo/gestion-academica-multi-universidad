import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { breadcrumb, pageTitle, TestLayout } from "../academics/testUtils";
import {
  PERIODS,
  PERIODS_URL,
  PROGRAMS_BODY,
  PROGRAMS_URL,
  SUPERADMIN_SESSION,
  UNIVERSITIES,
  UNIVERSITIES_URL,
  UNIVERSITY_ADMIN_SESSION,
} from "./performanceFixtures";
import ProgramPerformancePage from "./ProgramPerformancePage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

// Responde cada URL con lo que corresponde: los períodos y el reporte por carrera.
function mockApi({ programs = PROGRAMS_BODY } = {}) {
  apiFetch.mockImplementation((url) => {
    if (url === PERIODS_URL) return Promise.resolve(PERIODS);
    if (url.startsWith(PROGRAMS_URL)) return Promise.resolve(programs);
    return Promise.reject(new Error(`URL inesperada: ${url}`));
  });
}

function renderPage({ path = "/reportes/carreras", shell = false, session = UNIVERSITY_ADMIN_SESSION } = {}) {
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session }} shell={shell} />,
        children: [{ path: "/reportes/carreras", element: <ProgramPerformancePage /> }],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

function table() {
  return screen.findByRole("table", { name: "Rendimiento por carrera" });
}

// Las URL del reporte por carrera que se han pedido.
function requestedReports() {
  return apiFetch.mock.calls.map(([url]) => url).filter((url) => url.startsWith(PROGRAMS_URL));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ProgramPerformancePage (E10-06)", () => {
  it("pide el reporte del período por defecto y lo muestra en la tabla", async () => {
    mockApi();

    renderPage({ shell: true });

    const rows = within(await table()).getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(requestedReports()).toEqual([`${PROGRAMS_URL}?period=12`]);
    expect(screen.getByLabelText("Período").value).toBe("12");
    expect(screen.getByText("Universidad de Prueba · período 2026-20 · 3 carreras")).toBeTruthy();
    expect(pageTitle()).toBe("Rendimiento por carrera");
    expect(within(breadcrumb()).getByRole("link", { name: "Inicio" }).getAttribute("href")).toBe("/inicio");
  });

  it("muestra cada carrera con su facultad y sus indicadores", async () => {
    mockApi();

    renderPage();

    await table();
    const row = screen.getByRole("link", { name: "Ingeniería Civil" }).closest("tr");
    expect(within(row).getByText("Facultad de Ingeniería")).toBeTruthy();
    expect(within(row).getByText("5,0")).toBeTruthy();
    expect(within(row).getByText("50 %", { selector: "td[data-label='Asistencia']" })).toBeTruthy();
    expect(within(row).getByText("2 de 2")).toBeTruthy();
  });

  it("una carrera sin datos aparece con la razón de cada indicador", async () => {
    mockApi();

    renderPage();

    await table();
    const row = screen.getByRole("link", { name: "Derecho" }).closest("tr");
    expect(within(row).getAllByText("Sin notas oficiales registradas.")).toHaveLength(5);
    expect(within(row).getByText("Sin asistencias registradas.")).toBeTruthy();
  });

  it("enlaza cada carrera a sus cursos conservando el período", async () => {
    mockApi();

    renderPage();

    await table();
    expect(screen.getByRole("link", { name: "Ingeniería Civil" }).getAttribute("href")).toBe(
      "/reportes/carreras/3?period=12",
    );
  });

  it("al cambiar el período lo pone en la URL y vuelve a pedir el reporte", async () => {
    mockApi();

    const router = renderPage();

    await table();
    fireEvent.change(screen.getByLabelText("Período"), { target: { value: "11" } });

    await waitFor(() => expect(requestedReports()).toContain(`${PROGRAMS_URL}?period=11`));
    expect(router.state.location.search).toBe("?period=11");
  });

  it("no pide el reporte hasta saber el período", () => {
    apiFetch.mockReturnValue(new Promise(() => {}));

    renderPage();

    expect(screen.getByText("Cargando rendimiento por carrera")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith(PERIODS_URL);
  });

  it("avisa que los promedios son a la fecha", async () => {
    mockApi();

    renderPage();

    await table();
    expect(screen.getByText("Promedios a la fecha")).toBeTruthy();
  });

  it("avisa cuando la universidad no tiene carreras activas", async () => {
    mockApi({ programs: { ...PROGRAMS_BODY, programs: [] } });

    renderPage();

    expect(await screen.findByText("Esta universidad no tiene carreras activas.")).toBeTruthy();
  });

  it("muestra el error de carga del reporte y reintenta", async () => {
    let reports = 0;
    apiFetch.mockImplementation((url) => {
      if (url === PERIODS_URL) return Promise.resolve(PERIODS);
      reports += 1;
      return reports === 1 ? Promise.reject(apiError(500, {})) : Promise.resolve(PROGRAMS_BODY);
    });

    renderPage();

    expect(await screen.findByText("No se pudo cargar el reporte de rendimiento.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await table()).toBeTruthy();
  });

  it("avisa cuando no hay autorización y no ofrece reintentar", async () => {
    apiFetch.mockRejectedValue(apiError(403, { detail: "No tiene permiso." }));

    renderPage();

    expect(await screen.findByText("No tienes autorización para consultar este reporte.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });
});

// El SuperAdmin elige la universidad: los períodos y el reporte se piden con `?university=`.
function mockSuperadminApi() {
  apiFetch.mockImplementation((url) => {
    if (url === UNIVERSITIES_URL) return Promise.resolve(UNIVERSITIES);
    if (url.startsWith(PERIODS_URL)) return Promise.resolve(PERIODS);
    if (url.startsWith(PROGRAMS_URL)) {
      return Promise.resolve({ ...PROGRAMS_BODY, university: { id: 2, name: "Universidad del Norte" } });
    }
    return Promise.reject(new Error(`URL inesperada: ${url}`));
  });
}

describe("ProgramPerformancePage: SuperAdmin", () => {
  it("el Admin de Universidad no ve el selector de universidad", async () => {
    mockApi();

    renderPage();

    await table();
    expect(screen.queryByLabelText("Universidad")).toBeNull();
  });

  it("sin universidad elegida solo ve los filtros y no pide el reporte", async () => {
    mockSuperadminApi();

    renderPage({ session: SUPERADMIN_SESSION });

    await screen.findByLabelText("Universidad");
    expect(screen.getByLabelText("Período").disabled).toBe(true);
    expect(screen.queryByRole("table")).toBeNull();
    expect(requestedReports()).toEqual([]);
  });

  it("al elegir una universidad pide su reporte y la conserva en los enlaces", async () => {
    mockSuperadminApi();

    const router = renderPage({ session: SUPERADMIN_SESSION });

    fireEvent.change(await screen.findByLabelText("Universidad"), { target: { value: "2" } });

    await table();
    expect(requestedReports()).toEqual([`${PROGRAMS_URL}?university=2&period=12`]);
    expect(router.state.location.search).toBe("?university=2");
    const [link] = within(await table()).getAllByRole("link");
    expect(link.getAttribute("href")).toMatch(/\?university=2&period=12$/);
  });
});
