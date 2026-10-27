import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as api from "./api";
import { ANA, apiError, BETO, classState, renderAt, SECTION } from "./testUtils";

vi.mock("./api", () => ({
  getSectionAttendance: vi.fn(),
  recordClass: vi.fn(),
  getClass: vi.fn(),
}));

const PATH = "/mis-cursos/7/asistencia/5";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ClassAttendancePage: la asistencia de una clase (E5-02)", () => {
  it("muestra la marca guardada de cada alumno inscrito y quién registró la clase", async () => {
    const carla = { enrollment: 13, student: { id: 23, email: "carla@prueba.cl", full_name: "Carla Díaz" } };
    api.getClass.mockResolvedValue(
      classState({
        students: [
          { ...ANA, status: "excused" },
          { ...BETO, status: "absent" },
          { ...carla, status: null },
        ],
      }),
    );

    renderAt(PATH);

    expect(await screen.findByRole("heading", { name: "Clase del 20-10-2026" })).toBeTruthy();
    expect(api.getClass).toHaveBeenCalledWith("5");
    expect(screen.getByText(/Registrada por Ana Rojas el 20-10-2026/)).toBeTruthy();
    expect(screen.getByText(/0 presentes · 1 ausente · 1 justificado · 1 sin registro/)).toBeTruthy();
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent))).toEqual([
      ["Ana Pérez", "ana@prueba.cl", "Justificado"],
      ["Beto Soto", "beto@prueba.cl", "Ausente"],
      ["Carla Díaz", "carla@prueba.cl", "Sin registro"],
    ]);
    // Solo se consulta: corregir una marca es otra historia (E5-03).
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText(/Se registró/)).toBeNull();
  });

  it("al llegar desde el formulario avisa que se registró", async () => {
    api.getClass.mockResolvedValue(classState());

    renderAt({ pathname: PATH, state: { recorded: true } });

    const notice = await screen.findByText("Se registró la asistencia del 20-10-2026.");
    expect(document.activeElement).toBe(notice.closest("[tabindex]"));
  });

  it("una clase que no es del profesor muestra el error de la API", async () => {
    api.getClass.mockRejectedValue(apiError(404, { detail: "La clase no existe." }));

    renderAt(PATH);

    expect(await screen.findByText("La clase no existe.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Volver a la asistencia" }).getAttribute("href")).toBe(
      "/mis-cursos/7/asistencia",
    );
  });

  it("una clase de otra sección que la de la URL no se muestra", async () => {
    api.getClass.mockResolvedValue(classState({ section: { ...SECTION, id: 8 } }));

    renderAt(PATH);

    expect(await screen.findByText("La clase no existe.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("si la carga falla por otra causa, se puede reintentar", async () => {
    api.getClass.mockRejectedValueOnce(apiError(500, null)).mockResolvedValueOnce(classState());

    renderAt(PATH);

    fireEvent.click(await screen.findByRole("button", { name: /Reintentar/ }));
    expect(await screen.findByRole("heading", { name: "Clase del 20-10-2026" })).toBeTruthy();
  });
});
