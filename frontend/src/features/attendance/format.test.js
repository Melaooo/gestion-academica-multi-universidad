import { describe, expect, it } from "vitest";

import { dateBounds, personName } from "./format";

const PERIOD = { start_date: "2026-08-03", end_date: "2026-12-11" };

describe("dateBounds: las fechas que acepta una clase (E5-01)", () => {
  it("dentro del período parte en hoy, y no deja pasar de hoy", () => {
    expect(dateBounds(PERIOD, "2026-10-27")).toEqual({ min: "2026-08-03", max: "2026-10-27", initial: "2026-10-27" });
  });

  it("con el período terminado, el máximo es su último día y no propone fecha", () => {
    expect(dateBounds(PERIOD, "2027-01-05")).toEqual({ min: "2026-08-03", max: "2026-12-11", initial: "" });
  });

  it("antes de que empiece el período, no propone fecha", () => {
    expect(dateBounds(PERIOD, "2026-07-20").initial).toBe("");
  });
});

describe("personName", () => {
  it("usa el nombre, o el correo si la cuenta no tiene", () => {
    expect(personName({ full_name: "Ana Pérez", email: "ana@prueba.cl" })).toBe("Ana Pérez");
    expect(personName({ full_name: "", email: "ana@prueba.cl" })).toBe("ana@prueba.cl");
  });
});
