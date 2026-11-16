import { describe, expect, it } from "vitest";

import { parseWeight, summarizeWeights } from "./format";
import { collectGrades, gradeErrors } from "./gradeEntry";

// Cálculos de las ponderaciones (E6-04) y del ingreso de notas (E6-06 y E6-08).
const SCALE = { min: "1.0", max: "7.0" };

describe("parseWeight y summarizeWeights", () => {
  it("una ponderación de 0 o de más de 100 no es válida", () => {
    expect(parseWeight("0")).toBeNaN();
    expect(parseWeight("100,01")).toBeNaN();
    expect(parseWeight("100")).toBe(10000);
  });

  it("una evaluación sin campo en el borrador no tiene ponderación", () => {
    const summary = summarizeWeights([{ id: 1 }, { id: 2 }], { 1: "100" });

    expect(summary).toEqual({ total: 10000, weighted: 1, invalid: [], ready: true });
  });
});

describe("collectGrades", () => {
  it("un alumno sin campo en el borrador no envía nota", () => {
    const rows = [
      { enrollment: 11, initial: null, locked: false },
      { enrollment: 12, initial: null, locked: false },
    ];

    expect(collectGrades(rows, { 11: "5,5" }, SCALE)).toEqual({ grades: [{ enrollment: 11, value: 5.5 }], invalid: [] });
  });
});

describe("gradeErrors", () => {
  it("un error de un ítem que no se envió queda como mensaje general", () => {
    const sent = [{ enrollment: 11, value: 5.5 }];

    expect(gradeErrors({ grades: { 0: { value: ["Fuera de escala."] }, 3: ["Ítem desconocido."] } }, sent)).toEqual({
      byEnrollment: { 11: "Fuera de escala." },
      general: ["Ítem desconocido."],
    });
  });

  it("sin errores por ítem usa el detalle de la API", () => {
    expect(gradeErrors({ detail: "La sección está desactivada." }, [])).toEqual({
      byEnrollment: {},
      general: ["La sección está desactivada."],
    });
  });
});
