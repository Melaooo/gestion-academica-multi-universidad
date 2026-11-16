import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as api from "./api";
import { apiError, renderAt, summaryState } from "./testUtils";

vi.mock("./api", () => ({
  getSectionAttendance: vi.fn(),
  recordClass: vi.fn(),
  getClass: vi.fn(),
  correctClass: vi.fn(),
  getSectionSummary: vi.fn(),
}));

const PATH = "/mis-cursos/7/asistencia/resumen";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("AttendanceSummaryPage: la asistencia consolidada de la sección (E5-04)", () => {
  it("muestra los totales y el porcentaje de cada alumno inscrito", async () => {
    api.getSectionSummary.mockResolvedValue(summaryState());

    renderAt(PATH);

    expect(await screen.findByText("4 clases registradas")).toBeTruthy();
    expect(api.getSectionSummary).toHaveBeenCalledWith("7");
    expect(screen.getByLabelText("Sigla").value).toBe("ICC4204");
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent))).toEqual([
      ["Ana Pérezana@prueba.cl", "3", "0", "1", "0", "75 %"],
      ["Beto Sotobeto@prueba.cl", "2", "1", "0", "1", "67 %"],
    ]);
    expect(screen.getByText(/cuenta los presentes sobre las clases en que el alumno tiene marca; Justificado cuenta/)).toBeTruthy();
  });

  it("un alumno sin marcas aparece sin porcentaje", async () => {
    api.getSectionSummary.mockResolvedValue(
      summaryState({
        classes: 1,
        students: [
          {
            enrollment: 13,
            student: { id: 23, email: "carla@prueba.cl", full_name: "Carla Díaz" },
            counts: { present: 0, absent: 0, excused: 0, missing: 1 },
            percentage: null,
          },
        ],
      }),
    );

    renderAt(PATH);

    expect(await screen.findByText("1 clase registrada")).toBeTruthy();
    const cells = within(screen.getAllByRole("row")[1]).getAllByRole("cell");
    expect(cells.at(-1).textContent).toBe("— sin clases con marca");
  });

  it("sin clases registradas lo dice en vez de mostrar la tabla", async () => {
    api.getSectionSummary.mockResolvedValue(summaryState({ classes: 0 }));

    renderAt(PATH);

    expect(await screen.findByText("Todavía no hay clases registradas en esta sección.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("una sección que no es del profesor muestra el error de la API", async () => {
    api.getSectionSummary.mockRejectedValue(apiError(404, { detail: "La sección no existe." }));

    renderAt(PATH);

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reintentar/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Volver a la asistencia" }).getAttribute("href")).toBe(
      "/mis-cursos/7/asistencia",
    );
  });

  it("si la carga falla por otra causa, se puede reintentar", async () => {
    api.getSectionSummary.mockRejectedValueOnce(apiError(500, null)).mockResolvedValueOnce(summaryState());

    renderAt(PATH);

    fireEvent.click(await screen.findByRole("button", { name: /Reintentar/ }));
    expect(await screen.findByText("4 clases registradas")).toBeTruthy();
  });

  it("el breadcrumb va del panel del curso a la asistencia y al resumen", async () => {
    api.getSectionSummary.mockResolvedValue(summaryState());

    renderAt(PATH, { shell: true });

    const breadcrumb = await screen.findByRole("navigation", { name: "Ubicación" });
    expect((await within(breadcrumb).findByRole("link", { name: "ICC4204" })).getAttribute("href")).toBe("/mis-cursos/7");
    expect(within(breadcrumb).getByRole("link", { name: "Asistencia" }).getAttribute("href")).toBe("/mis-cursos/7/asistencia");
    expect(within(breadcrumb).getByText("Resumen")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Resumen de asistencia" })).toBeTruthy();
  });
});

describe("AttendanceSummaryPage: casos de borde", () => {
  it("una sección que no existe, sin detalle de la API, lo dice igual", async () => {
    api.getSectionSummary.mockRejectedValue(apiError(404));

    renderAt(PATH);

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
  });
});
