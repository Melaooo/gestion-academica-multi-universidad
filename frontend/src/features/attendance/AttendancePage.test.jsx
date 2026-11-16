import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as api from "./api";
import { apiError, blockedState, PROFESSOR, renderAt, sectionState, studentState } from "./testUtils";

vi.mock("./api", () => ({
  getSectionAttendance: vi.fn(),
  recordClass: vi.fn(),
  getClass: vi.fn(),
  correctClass: vi.fn(),
  getSectionSummary: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function registered(fields) {
  return {
    id: 5,
    date: "2026-10-22",
    recorded_by: PROFESSOR,
    created_at: "2026-10-22T11:05:00-03:00",
    counts: { present: 1, absent: 1, excused: 0, missing: 0 },
    ...fields,
  };
}

describe("AttendancePage: las clases registradas (E5-02)", () => {
  it("muestra cada clase con sus totales y enlaza a su detalle", async () => {
    api.getSectionAttendance.mockResolvedValue(
      sectionState({
        classes: [
          registered(),
          registered({ id: 4, date: "2026-10-20", counts: { present: 0, absent: 0, excused: 1, missing: 1 } }),
        ],
      }),
    );

    renderAt("/mis-cursos/7/asistencia");

    const link = await screen.findByRole("link", { name: "22-10-2026" });
    expect(api.getSectionAttendance).toHaveBeenCalledWith("7");
    expect(link.getAttribute("href")).toBe("/mis-cursos/7/asistencia/5");
    expect(screen.getByLabelText("Sigla").value).toBe("ICC4204");
    expect(screen.getByText("2 clases")).toBeTruthy();

    const rows = screen.getAllByRole("row").slice(1);
    expect(within(rows[0]).getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
      "22-10-2026",
      "1",
      "1",
      "0",
      "0",
      "Ana Rojas",
    ]);
    expect(within(rows[1]).getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
      "20-10-2026",
      "0",
      "0",
      "1",
      "1",
      "Ana Rojas",
    ]);
  });

  it("ofrece registrar una clase en una sección que la recibe", async () => {
    api.getSectionAttendance.mockResolvedValue(sectionState());

    renderAt("/mis-cursos/7/asistencia");

    const button = await screen.findByRole("link", { name: "Registrar clase" });
    expect(button.getAttribute("href")).toBe("/mis-cursos/7/asistencia/nueva");
    expect(screen.getByText("Todavía no hay clases registradas en esta sección.")).toBeTruthy();
    // Sin clases no hay nada que resumir.
    expect(screen.queryByRole("link", { name: "Ver resumen" })).toBeNull();
  });

  it("con clases registradas enlaza al resumen por alumno (E5-04), también donde ya no se registra", async () => {
    api.getSectionAttendance.mockResolvedValue(sectionState({ classes: [registered()] }));

    renderAt("/mis-cursos/7/asistencia");

    expect((await screen.findByRole("link", { name: "Ver resumen" })).getAttribute("href")).toBe(
      "/mis-cursos/7/asistencia/resumen",
    );

    cleanup();
    api.getSectionAttendance.mockResolvedValue(blockedState("La sección está desactivada.", { classes: [registered()] }));
    renderAt("/mis-cursos/7/asistencia");

    expect(await screen.findByRole("link", { name: "Ver resumen" })).toBeTruthy();
  });

  it("en una sección que no recibe clases dice por qué y solo se consulta", async () => {
    api.getSectionAttendance.mockResolvedValue(blockedState("La sección está desactivada.", { classes: [registered()] }));

    renderAt("/mis-cursos/7/asistencia");

    const notice = (await screen.findByText("La sección está desactivada.")).closest('[role="status"]');
    expect(within(notice).getByText("No se pueden registrar clases en esta sección.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Registrar clase" })).toBeNull();
    expect(screen.getByRole("link", { name: "22-10-2026" })).toBeTruthy();
  });

  it("en un período que todavía no empieza dice cuándo comienza y no ofrece registrar", async () => {
    api.getSectionAttendance.mockResolvedValue(blockedState("El período 2027-10 comienza el 01/03/2027."));

    renderAt("/mis-cursos/7/asistencia");

    expect(await screen.findByText("El período 2027-10 comienza el 01/03/2027.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Registrar clase" })).toBeNull();
  });

  it("sin alumnos inscritos no ofrece registrar y lo explica", async () => {
    api.getSectionAttendance.mockResolvedValue(sectionState({ students: [] }));

    renderAt("/mis-cursos/7/asistencia");

    await screen.findByText(/La sección no tiene alumnos inscritos/);
    expect(screen.queryByRole("link", { name: "Registrar clase" })).toBeNull();
  });

  it("una sección que no es del profesor muestra el error de la API", async () => {
    api.getSectionAttendance.mockRejectedValue(apiError(404, { detail: "La sección no existe." }));

    renderAt("/mis-cursos/7/asistencia");

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reintentar/ })).toBeNull();
  });

  it("si la carga falla por otra causa, se puede reintentar", async () => {
    api.getSectionAttendance.mockRejectedValueOnce(apiError(500, null)).mockResolvedValueOnce(sectionState());

    renderAt("/mis-cursos/7/asistencia");

    fireEvent.click(await screen.findByRole("button", { name: /Reintentar/ }));
    expect(await screen.findByRole("link", { name: "Registrar clase" })).toBeTruthy();
  });

  it("el breadcrumb va del panel del curso a la asistencia", async () => {
    api.getSectionAttendance.mockResolvedValue(sectionState());

    renderAt("/mis-cursos/7/asistencia", { shell: true });

    // El código del curso llega con la sección, después del primer render.
    const breadcrumb = await screen.findByRole("navigation", { name: "Ubicación" });
    expect((await within(breadcrumb).findByRole("link", { name: "ICC4204" })).getAttribute("href")).toBe("/mis-cursos/7");
    expect(within(breadcrumb).getByText("Asistencia")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Asistencia" })).toBeTruthy();
  });
});

describe("AttendancePage: la asistencia del alumno (E5-05 y E5-06)", () => {
  it("muestra su porcentaje, sus totales y su marca en cada clase, sin lo del profesor", async () => {
    api.getSectionAttendance.mockResolvedValue(studentState());

    renderAt("/mis-cursos/7/asistencia");

    expect(await screen.findByText("50 %")).toBeTruthy();
    expect(screen.getByText("Sobre 2 clases con marca")).toBeTruthy();
    expect(screen.getByText(/Justificado cuenta como ausencia/)).toBeTruthy();
    expect(screen.getByLabelText("Sigla").value).toBe("ICC4204");
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent))).toEqual([
      // La corrección se hizo el 27 en Chile, aunque en UTC ya era el 28.
      ["22-10-2026", "JustificadoCorregida el 27-10-2026"],
      ["20-10-2026", "Presente"],
      ["15-10-2026", "Sin registro"],
    ]);
    // Ni registrar, ni el resumen, ni el detalle de cada clase, que son del profesor.
    expect(screen.queryByRole("link", { name: "Registrar clase" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Ver resumen" })).toBeNull();
    expect(screen.queryByRole("link", { name: "22-10-2026" })).toBeNull();
  });

  it("sin clases registradas no tiene porcentaje y lo dice", async () => {
    api.getSectionAttendance.mockResolvedValue(
      studentState({ classes: [], counts: { present: 0, absent: 0, excused: 0, missing: 0 }, percentage: null }),
    );

    renderAt("/mis-cursos/7/asistencia");

    expect(await screen.findByText("Todavía no tienes clases con marca")).toBeTruthy();
    expect(screen.getByText("Todavía no hay clases registradas en esta sección.")).toBeTruthy();
  });
});

describe("AttendancePage: casos de borde", () => {
  it("una sección que no existe, sin detalle de la API, lo dice igual", async () => {
    api.getSectionAttendance.mockRejectedValue(apiError(404));

    renderAt("/mis-cursos/7/asistencia");

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
  });

  it("al alumno con una sola clase se la cuenta en singular", async () => {
    api.getSectionAttendance.mockResolvedValue(
      studentState({
        classes: [{ id: 5, date: "2026-10-20", status: "present", corrected_at: null }],
        counts: { present: 1, absent: 0, excused: 0, missing: 0 },
        percentage: 100,
      }),
    );

    renderAt("/mis-cursos/7/asistencia");

    expect(await screen.findByText("Sobre 1 clase con marca")).toBeTruthy();
    expect(screen.getByText("1 clase registrada")).toBeTruthy();
  });
});
