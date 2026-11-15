import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { breadcrumb, pageTitle, TestLayout } from "../academics/testUtils";
import GradebookPage from "./GradebookPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const URL = "/api/grades/my-sections/5/gradebook/";
const SECTION = {
  id: 5,
  number: 2,
  is_active: true,
  course: { code: "ICC4204", name: "Ingeniería de Software" },
  period: { code: "2026-20" },
};
const CONTROL = { id: 1, name: "Control 1", date: "2026-09-15", weight: "40.00" };
const EXAMEN = { id: 2, name: "Examen", date: null, weight: "60.00" };
const TAREA = { id: 3, name: "Tarea", date: null, weight: null };
const PROFE = { id: 9, email: "profe@prueba.cl", full_name: "Rosa Profesora" };

function grade(id, value, status = "official") {
  return { id, value, status, entered_by: PROFE };
}

const ANA = {
  enrollment: 11,
  student: { id: 21, email: "ana@prueba.cl", full_name: "Ana Pérez" },
  grades: { 1: grade(101, "5.0"), 2: grade(102, "6.0"), 3: grade(103, "7.0") },
  average: "5.60",
  evaluated_weight: "100.00",
};
const BRUNO = {
  enrollment: 12,
  student: { id: 22, email: "bruno@prueba.cl", full_name: "Bruno Soto" },
  grades: { 1: grade(104, "4.5"), 2: grade(105, "3.2", "pending"), 3: grade(106, "2.0", "rejected") },
  average: "4.50",
  evaluated_weight: "40.00",
};
const CAMILA = {
  enrollment: 13,
  student: { id: 23, email: "camila@prueba.cl", full_name: "Camila Rojas" },
  grades: {},
  average: null,
  evaluated_weight: "0.00",
};

function gradebook({
  section = {},
  evaluations = [CONTROL, EXAMEN, TAREA],
  weights = { total: "100.00", valid: true },
  students = [ANA, BRUNO, CAMILA],
} = {}) {
  return { section: { ...SECTION, ...section }, scale: { min: "1.0", max: "7.0" }, evaluations, weights, students };
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

function renderPage({ shell = false } = {}) {
  const session = { authenticated: true, user: { email: "profe@prueba.cl", roles: ["professor"] } };
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session }} shell={shell} />,
        children: [{ path: "/mis-secciones/:sectionId/libro-de-notas", element: <GradebookPage /> }],
      },
    ],
    { initialEntries: ["/mis-secciones/5/libro-de-notas"] },
  );
  return render(<RouterProvider router={router} />);
}

function table() {
  return screen.getByRole("table", { name: "Notas por alumno y evaluación" });
}

// La fila de un alumno, por su encabezado de fila.
function studentRow(name) {
  return screen.getByRole("rowheader", { name: new RegExp(name) }).closest("tr");
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("GradebookPage (E6-07)", () => {
  it("resume la sección y muestra a cada alumno con sus notas por evaluación y su promedio", async () => {
    apiFetch.mockResolvedValueOnce(gradebook());

    renderPage({ shell: true });

    expect(await screen.findByText("ICC4204 · sección 2")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL);
    expect(screen.getByText("Ingeniería de Software · período 2026-20 · 3 alumnos · 3 evaluaciones")).toBeTruthy();
    expect(pageTitle()).toBe("Libro de notas");
    expect(within(breadcrumb()).getByRole("link", { name: "Mis secciones" }).getAttribute("href")).toBe("/mis-secciones");

    // Encabezados de columna con su ponderación, y el alumno como encabezado de su fila.
    const headers = within(table()).getAllByRole("columnheader").map((th) => th.textContent);
    expect(headers).toEqual(["Alumno", "Control 140 %", "Examen60 %", "TareaSin ponderación", "Promedio"]);
    expect(within(table()).getAllByRole("rowheader")).toHaveLength(3);

    const ana = within(studentRow("Ana Pérez")).getAllByRole("cell").map((cell) => cell.textContent);
    expect(ana).toEqual(["5,0", "6,0", "7,0", "5,60Evaluado: 100 %"]);
    expect(studentRow("Ana Pérez").textContent).toContain("ana@prueba.cl");
    expect(screen.queryByText(/no suman 100 %/)).toBeNull();
  });

  it("distingue por texto las notas pendientes y rechazadas, que no cuentan en el promedio", async () => {
    apiFetch.mockResolvedValueOnce(gradebook());

    renderPage();

    await screen.findByText("ICC4204 · sección 2");
    const [control, examen, tarea, promedio] = within(studentRow("Bruno Soto")).getAllByRole("cell");
    // Oficial: solo la nota.
    expect(control.textContent).toBe("4,5");
    expect(within(examen).getByText("Pendiente")).toBeTruthy();
    expect(examen.textContent).toBe("3,2Pendiente(sin validar, no cuenta en el promedio)");
    expect(within(tarea).getByText("Rechazada")).toBeTruthy();
    expect(tarea.textContent).toBe("2,0Rechazada(no cuenta en el promedio)");
    // Promedio parcial: solo con lo oficial ponderado.
    expect(promedio.textContent).toBe("4,50Evaluado: 40 %");
    expect(screen.getByText("Solo las notas oficiales cuentan en el promedio")).toBeTruthy();
    expect(screen.getByText(/1 pendiente de validación y 1 rechazada/)).toBeTruthy();
  });

  it("muestra un guion donde no hay nota y donde un alumno aún no tiene promedio", async () => {
    apiFetch.mockResolvedValueOnce(gradebook());

    renderPage();

    await screen.findByText("ICC4204 · sección 2");
    const cells = within(studentRow("Camila Rojas")).getAllByRole("cell");
    for (const cell of cells.slice(0, 3)) {
      expect(cell.textContent).toBe("— sin nota");
    }
    expect(cells[3].textContent).toBe("— sin notas oficiales con ponderaciónEvaluado: 0 %");
  });

  it("no muestra promedios y lleva a las evaluaciones cuando las ponderaciones no suman 100 %", async () => {
    apiFetch.mockResolvedValueOnce(
      gradebook({
        weights: { total: "70.00", valid: false },
        students: [{ ...ANA, average: null }],
      }),
    );

    renderPage();

    expect(await screen.findByText("Las ponderaciones no suman 100 %: los promedios no se calculan")).toBeTruthy();
    expect(screen.getByText(/Hoy suman 70 %/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Revisar ponderaciones" }).getAttribute("href")).toBe(
      "/mis-secciones/5/evaluaciones",
    );
    const cells = within(studentRow("Ana Pérez")).getAllByRole("cell");
    expect(cells[3].textContent).toBe("— sin promedio");
    expect(screen.queryByText(/Evaluado:/)).toBeNull();
    // Sin notas pendientes ni rechazadas no hay aviso sobre ellas.
    expect(screen.queryByText("Solo las notas oficiales cuentan en el promedio")).toBeNull();
  });

  it("se consulta igual cuando la sección está desactivada, con un aviso", async () => {
    apiFetch.mockResolvedValueOnce(gradebook({ section: { is_active: false } }));

    renderPage();

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
    expect(within(table()).getAllByRole("rowheader")).toHaveLength(3);
  });

  it("avisa cuando la sección no tiene evaluaciones y enlaza a crearlas", async () => {
    apiFetch.mockResolvedValueOnce(gradebook({ evaluations: [], weights: { total: "0", valid: false } }));

    renderPage();

    expect(await screen.findByText("Esta sección todavía no tiene evaluaciones.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ir a evaluaciones" }).getAttribute("href")).toBe("/mis-secciones/5/evaluaciones");
    expect(screen.queryByRole("table")).toBeNull();
    // Sin evaluaciones no hay ponderaciones que corregir.
    expect(screen.queryByText(/no suman 100 %/)).toBeNull();
  });

  it("avisa cuando la sección no tiene alumnos inscritos", async () => {
    apiFetch.mockResolvedValueOnce(gradebook({ students: [] }));

    renderPage();

    expect(await screen.findByText("Esta sección todavía no tiene alumnos inscritos.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("muestra el error de carga y reintenta", async () => {
    apiFetch.mockRejectedValueOnce(apiError(500, {})).mockResolvedValueOnce(gradebook());

    renderPage();

    expect(await screen.findByText("No se pudo cargar el libro de notas.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("ICC4204 · sección 2")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("avisa que la sección no existe cuando no es del profesor", async () => {
    apiFetch.mockRejectedValueOnce(apiError(404, { detail: "No encontrado." }));

    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("muestra la carga mientras llega el libro", () => {
    apiFetch.mockReturnValueOnce(new Promise(() => {}));

    renderPage();

    expect(screen.getByText("Cargando…")).toBeTruthy();
  });
});
