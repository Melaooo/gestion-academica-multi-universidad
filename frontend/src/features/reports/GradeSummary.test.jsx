import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import GradeSummary from "./GradeSummary";
import { emptySummaryOf, indicator, summaryOf } from "./gradeReportFixtures";

// La tarjeta de una métrica, por su etiqueta.
function metric(label) {
  return screen.getByText(label).closest(".sga-metric");
}

afterEach(cleanup);

describe("GradeSummary (E10-04)", () => {
  it("muestra el promedio, la aprobación, el avance, el mínimo y el máximo", () => {
    render(<GradeSummary summary={summaryOf()} scope="este curso" />);

    expect(within(metric("Promedio")).getByText("4,3")).toBeTruthy();
    expect(within(metric("Promedio")).getByText("3 de 3 inscripciones")).toBeTruthy();
    expect(within(metric("Aprobación")).getByText("66,7 %")).toBeTruthy();
    expect(within(metric("Avance medio")).getByText("80 %")).toBeTruthy();
    expect(within(metric("Nota mínima")).getByText("3,0")).toBeTruthy();
    expect(within(metric("Nota máxima")).getByText("6,0")).toBeTruthy();
  });

  it("cuenta las inscripciones sin promedio y dice por qué", () => {
    const summary = summaryOf({ total: 5, withAverage: 2, noGrades: 1, invalidWeights: 2 });

    render(<GradeSummary summary={summary} scope="este curso" />);

    expect(within(metric("Promedio")).getByText("2 de 5 inscripciones")).toBeTruthy();
    expect(within(metric("Sin promedio")).getByText("3")).toBeTruthy();
    expect(within(metric("Sin promedio")).getByText("1 sin notas · 2 con ponderaciones inválidas")).toBeTruthy();
  });

  it("dice 'todas con promedio' cuando ninguna inscripción queda fuera", () => {
    render(<GradeSummary summary={summaryOf()} scope="este curso" />);

    expect(within(metric("Sin promedio")).getByText("0")).toBeTruthy();
    expect(within(metric("Sin promedio")).getByText("todas con promedio")).toBeTruthy();
  });

  it("un 0 % de aprobación es un valor y no un guion", () => {
    render(<GradeSummary summary={summaryOf({ passingRate: "0.0" })} scope="este curso" />);

    expect(within(metric("Aprobación")).getByText("0 %")).toBeTruthy();
  });

  it("sin ninguna métrica muestra un solo mensaje, no los recuadros", () => {
    const summary = emptySummaryOf("no_grades", { total: 2, noGrades: 2 });

    const { container } = render(<GradeSummary summary={summary} scope="este curso" />);

    expect(screen.getByText("Sin métricas para mostrar en este curso.")).toBeTruthy();
    expect(screen.getByText("Para empezar a verlas deben haber notas oficiales registradas.")).toBeTruthy();
    expect(container.querySelector(".sga-metric")).toBeNull();
  });

  it("el mensaje distingue las ponderaciones inválidas", () => {
    const summary = emptySummaryOf("invalid_weights", { total: 1, invalidWeights: 1 });

    render(<GradeSummary summary={summary} scope="esta sección" />);

    expect(screen.getByText("Sin métricas para mostrar en esta sección.")).toBeTruthy();
    expect(
      screen.getByText("Las ponderaciones no suman 100 %. Los promedios no se calculan hasta que sumen 100 %."),
    ).toBeTruthy();
  });

  it("un indicador que falta solo muestra su razón en el recuadro", () => {
    const summary = { ...summaryOf(), min: indicator(null, "no_grades") };

    render(<GradeSummary summary={summary} scope="este curso" />);

    expect(within(metric("Nota mínima")).getByText("—")).toBeTruthy();
    expect(within(metric("Nota mínima")).getByText("Sin notas oficiales registradas.")).toBeTruthy();
    expect(within(metric("Nota máxima")).getByText("6,0")).toBeTruthy();
  });
});
