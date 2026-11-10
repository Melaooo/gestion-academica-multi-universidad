import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import EvaluationIndicators from "./EvaluationIndicators";
import { evaluationItem } from "./gradeReportFixtures";

function table() {
  return screen.getByRole("table", { name: "Indicadores por evaluación" });
}

// La fila de una evaluación, por su nombre.
function row(name) {
  return screen.getByText(name).closest("tr");
}

afterEach(cleanup);

describe("EvaluationIndicators (E10-04)", () => {
  it("muestra una fila por evaluación con sus indicadores", () => {
    const evaluations = [
      evaluationItem({ id: 1, name: "Control 1", date: "2026-09-15", weight: "40.00" }),
      evaluationItem({ id: 2, name: "Examen", weight: "60.00", average: "4.0", min: "3.0", max: "5.0" }),
    ];

    render(<EvaluationIndicators evaluations={evaluations} />);

    const headers = within(table())
      .getAllByRole("columnheader")
      .map((th) => th.textContent);
    expect(headers).toEqual(["Evaluación", "Promedio", "Mínima", "Máxima", "Rendidas", "Pendientes"]);
    expect(within(table()).getAllByRole("row")).toHaveLength(3);

    const control = row("Control 1");
    expect(within(control).getByText("15-09-2026 · 40 %")).toBeTruthy();
    expect(within(control).getByText("5,0")).toBeTruthy();
    expect(within(control).getByText("4,0")).toBeTruthy();
    expect(within(control).getByText("6,0")).toBeTruthy();
    expect(within(control).getByText("100 %")).toBeTruthy();
    expect(within(row("Examen")).getByText("60 %")).toBeTruthy();
  });

  it("cuenta las notas oficiales y las pendientes por separado", () => {
    const evaluation = evaluationItem({
      officialRate: "75.0",
      pendingRate: "25.0",
      counts: { enrollments: 4, official: 3, pending: 1 },
    });

    render(<EvaluationIndicators evaluations={[evaluation]} />);

    const cells = within(row("Control 1")).getAllByRole("cell");
    expect(within(cells[4]).getByText("75 %")).toBeTruthy();
    expect(within(cells[4]).getByText("3 de 4")).toBeTruthy();
    expect(within(cells[5]).getByText("25 %")).toBeTruthy();
    expect(within(cells[5]).getByText("1 de 4")).toBeTruthy();
  });

  it("indica 'Sin ponderación' en una evaluación sin peso y sin fecha", () => {
    render(<EvaluationIndicators evaluations={[evaluationItem({ name: "Tarea", weight: null })]} />);

    expect(within(row("Tarea")).getByText("Sin ponderación")).toBeTruthy();
  });

  it("una evaluación sin notas oficiales muestra guiones que dicen por qué", () => {
    const evaluation = evaluationItem({
      name: "Examen",
      average: null,
      min: null,
      max: null,
      officialRate: "0.0",
      counts: { enrollments: 2, official: 0, pending: 0 },
    });

    render(<EvaluationIndicators evaluations={[evaluation]} />);

    expect(within(row("Examen")).getAllByText("Sin notas oficiales registradas.")).toHaveLength(3);
    // Un 0 % de rendidas es un dato real, no un guion.
    const rendidas = within(row("Examen")).getAllByRole("cell")[4];
    expect(within(rendidas).getByText("0 %")).toBeTruthy();
    expect(within(rendidas).getByText("0 de 2")).toBeTruthy();
  });

  it("avisa cuando la sección no tiene evaluaciones", () => {
    render(<EvaluationIndicators evaluations={[]} />);

    expect(screen.getByText("Esta sección todavía no tiene evaluaciones.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
