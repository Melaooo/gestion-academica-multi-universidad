import { describe, expect, it } from "vitest";

import { emptyEntry, emptyUnit, errorsByKey, moveUnit, removeUnit, toContent, toForm } from "./structureForm";

const STRUCTURE = {
  units: [
    { order: 1, title: "Requisitos", description: "Levantamiento." },
    { order: 2, title: "Diseño", description: "" },
  ],
  schedule: [
    { date: "2026-08-12", activity: "Introducción", unit: null },
    { date: "2026-08-19", activity: "Historias de usuario", unit: 1 },
    { date: "2026-09-02", activity: "Arquitectura", unit: 2 },
  ],
};

describe("structureForm", () => {
  it("vuelve al mismo contenido al pasar por el editor sin cambios", () => {
    expect(toContent(toForm(STRUCTURE))).toEqual({
      units: [
        { title: "Requisitos", description: "Levantamiento." },
        { title: "Diseño", description: "" },
      ],
      schedule: [
        { date: "2026-08-12", activity: "Introducción", unit: null },
        { date: "2026-08-19", activity: "Historias de usuario", unit: 1 },
        { date: "2026-09-02", activity: "Arquitectura", unit: 2 },
      ],
    });
  });

  it("renumera las unidades del cronograma al reordenarlas", () => {
    const form = moveUnit(toForm(STRUCTURE), 1, -1);

    const content = toContent(form);
    expect(content.units.map((u) => u.title)).toEqual(["Diseño", "Requisitos"]);
    expect(content.schedule.map((e) => e.unit)).toEqual([null, 2, 1]);
  });

  it("no mueve una unidad fuera de la lista", () => {
    const form = toForm(STRUCTURE);

    expect(moveUnit(form, 0, -1)).toBe(form);
    expect(moveUnit(form, 1, 1)).toBe(form);
  });

  it("deja sin unidad las filas de una unidad quitada y renumera las demás", () => {
    const form = toForm(STRUCTURE);

    const content = toContent(removeUnit(form, form.units[0].key));

    expect(content.units.map((u) => u.title)).toEqual(["Diseño"]);
    expect(content.schedule.map((e) => e.unit)).toEqual([null, null, 1]);
  });

  it("crea filas vacías con keys distintas", () => {
    const [a, b] = [emptyUnit(), emptyEntry()];

    expect(a).toMatchObject({ title: "", description: "" });
    expect(b).toMatchObject({ date: "", activity: "", unitKey: "" });
    expect(a.key).not.toBe(b.key);
  });

  it("pasa los errores por posición a la key de cada fila", () => {
    const form = toForm(STRUCTURE);
    const data = {
      units: { 1: { title: ["Este campo no puede estar en blanco."] } },
      schedule: { 0: { date: ["La fecha debe estar dentro del período."] } },
    };

    const errors = errorsByKey(data, form);

    expect(errors.units).toEqual({ [form.units[1].key]: data.units[1] });
    expect(errors.schedule).toEqual({ [form.schedule[0].key]: data.schedule[0] });
  });

  it("deja aparte los errores de la lista completa y el detail", () => {
    const errors = errorsByKey({ units: ["Se esperaba una lista."], detail: "Error." }, toForm(STRUCTURE));

    expect(errors.unitsList).toEqual(["Se esperaba una lista."]);
    expect(errors.units).toEqual({});
    expect(errors.detail).toBe("Error.");
  });
});
