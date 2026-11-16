import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { correctClass, getClass, getSectionAttendance, getSectionSummary, recordClass } from "./api";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

afterEach(() => vi.resetAllMocks());

describe("api de la asistencia (E5)", () => {
  it("pide la asistencia de la sección", async () => {
    await getSectionAttendance(7);

    expect(apiFetch).toHaveBeenCalledWith("/api/attendance/sections/7/");
  });

  it("registra una clase con POST y el cuerpo recibido", async () => {
    const body = { date: "2026-10-20", records: [{ enrollment: 1, status: "present" }] };

    await recordClass(7, body);

    expect(apiFetch).toHaveBeenCalledWith("/api/attendance/sections/7/", { method: "POST", body });
  });

  it("pide una clase con la marca de cada alumno", async () => {
    await getClass(4);

    expect(apiFetch).toHaveBeenCalledWith("/api/attendance/classes/4/");
  });

  it("corrige las marcas de una clase con PUT", async () => {
    const body = { records: [{ enrollment: 1, status: "absent" }] };

    await correctClass(4, body);

    expect(apiFetch).toHaveBeenCalledWith("/api/attendance/classes/4/", { method: "PUT", body });
  });

  it("pide la asistencia consolidada de la sección", async () => {
    await getSectionSummary(7);

    expect(apiFetch).toHaveBeenCalledWith("/api/attendance/sections/7/summary/");
  });
});
