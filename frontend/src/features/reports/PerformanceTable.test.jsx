import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FACULTIES_BODY } from "./performanceFixtures";
import PerformanceTable from "./PerformanceTable";

const LEAD_COLUMNS = [{ key: "name", label: "Facultad", render: (row) => row.name }];

// Las filas de la tabla de facultades de prueba: Derecho sin datos, Ingeniería (5,0) y Medicina (3,0).
const ROWS = FACULTIES_BODY.faculties.map(({ faculty, summary }) => ({
  id: faculty.id,
  name: faculty.name.replace("Facultad de ", ""),
  summary,
}));

function renderTable(props = {}) {
  return render(
    <PerformanceTable
      rows={ROWS}
      leadColumns={LEAD_COLUMNS}
      nameLabel="Facultad"
      caption="Rendimiento por facultad"
      title="Facultades"
      meta="3 facultades"
      empty="No hay facultades."
      {...props}
    />,
  );
}

function table() {
  return screen.getByRole("table", { name: "Rendimiento por facultad" });
}

// Los nombres de las filas, en el orden en que se ven.
function names() {
  return within(table())
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.querySelector("td").textContent);
}

function sortBy(label, direction = "Ascendente") {
  fireEvent.change(screen.getByLabelText("Ordenar por"), {
    target: { value: Array.from(screen.getByLabelText("Ordenar por").options).find((o) => o.text === label).value },
  });
  fireEvent.change(screen.getByLabelText("Orden"), { target: { value: direction === "Ascendente" ? "asc" : "desc" } });
}

afterEach(cleanup);

describe("PerformanceTable (E10-05)", () => {
  it("muestra una columna por indicador y el título y el resumen de la tarjeta", () => {
    renderTable();

    expect(screen.getByRole("heading", { name: "Facultades" })).toBeTruthy();
    expect(screen.getByText("3 facultades")).toBeTruthy();
    const headers = within(table())
      .getAllByRole("columnheader")
      .map((header) => header.textContent);
    expect(headers).toEqual([
      "Facultad",
      "Promedio",
      "Aprobación",
      "Nota mínima",
      "Nota máxima",
      "Avance medio",
      "Asistencia",
      "Con promedio",
    ]);
  });

  it("formatea las notas y los porcentajes de cada fila", () => {
    renderTable();

    const row = screen.getByText("Ingeniería").closest("tr");
    expect(within(row).getByText("5,0")).toBeTruthy();
    expect(within(row).getByText("100 %", { selector: "td[data-label='Aprobación']" })).toBeTruthy();
    expect(within(row).getByText("4,0")).toBeTruthy();
    expect(within(row).getByText("6,0")).toBeTruthy();
    expect(within(row).getByText("50 %", { selector: "td[data-label='Asistencia']" })).toBeTruthy();
    expect(within(row).getByText("2 de 2")).toBeTruthy();
  });

  it("un indicador sin valor se ve como un guion y explica por qué", () => {
    renderTable();

    const row = screen.getByText("Derecho").closest("tr");
    // Cinco indicadores de notas sin valor, y la asistencia con su propia razón.
    expect(within(row).getAllByText("Sin notas oficiales registradas.")).toHaveLength(5);
    expect(within(row).getAllByText("Sin asistencias registradas.")).toHaveLength(1);
    expect(within(row).getByText("0 de 0")).toBeTruthy();
  });

  it("empieza ordenada por nombre", () => {
    renderTable();

    expect(names()).toEqual(["Derecho", "Ingeniería", "Medicina"]);
  });

  it("ordena por un indicador de menor a mayor y los que no tienen valor van al final", () => {
    renderTable();

    sortBy("Promedio");

    expect(names()).toEqual(["Medicina", "Ingeniería", "Derecho"]);
  });

  it("al ordenar de mayor a menor los que no tienen valor siguen al final", () => {
    renderTable();

    sortBy("Promedio", "Descendente");

    expect(names()).toEqual(["Ingeniería", "Medicina", "Derecho"]);
  });

  it("ordena por asistencia", () => {
    renderTable();

    sortBy("Asistencia", "Descendente");

    expect(names()).toEqual(["Medicina", "Ingeniería", "Derecho"]);
  });

  it("puede ordenar por nombre de mayor a menor", () => {
    renderTable();

    sortBy("Facultad", "Descendente");

    expect(names()).toEqual(["Medicina", "Ingeniería", "Derecho"]);
  });

  it("ofrece el nombre del orden que recibe como opción", () => {
    renderTable({ nameLabel: "Sigla" });

    const options = Array.from(screen.getByLabelText("Ordenar por").options).map((option) => option.text);
    expect(options[0]).toBe("Sigla");
  });

  it("avisa cuando no hay filas", () => {
    renderTable({ rows: [] });

    expect(screen.getByText("No hay facultades.")).toBeTruthy();
  });
});
