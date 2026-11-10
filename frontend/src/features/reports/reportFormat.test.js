import { describe, expect, it } from "vitest";

import { formatPercent } from "../grades/format";
import { formatGrade } from "../grades/gradeFormat";
import { formatIndicator, reasonText } from "./reportFormat";

describe("reportFormat (E10-04)", () => {
    it("formatea el valor de un indicador con el formato que se le pasa", () => {
        expect(formatIndicator({ value: "5.0", reason: null }, formatGrade)).toBe("5,0");
        expect(formatIndicator({ value: "66.7", reason: null }, formatPercent)).toBe("66,7 %");
    });

    it("muestra un guion cuando el indicador no tiene valor", () => {
        expect(formatIndicator({ value: null, reason: "no_grades" }, formatGrade)).toBe("—");
    });

    it("un cero es un valor y no un guion", () => {
        expect(formatIndicator({ value: "0.0", reason: null }, formatPercent)).toBe("0 %");
    });

    it("explica por qué falta cada indicador", () => {
        expect(reasonText("no_grades")).toBe("Sin notas oficiales registradas.");
        expect(reasonText("invalid_weights")).toBe("Las ponderaciones no suman 100 %.");
        expect(reasonText("no_attendance")).toBe("Sin asistencias registradas.");
    });

    it("no se rompe con una razón desconocida", () => {
        expect(reasonText("otra_cosa")).toBe("Sin datos para mostrar.");
    });
});
