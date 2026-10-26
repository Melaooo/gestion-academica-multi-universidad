import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { breadcrumb, pageTitle, TestLayout } from "../academics/testUtils";
import MyGradesPage from "./MyGradesPage";
import { gradesRoutes } from "./routes";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const URL = "/api/grades/my-grades/";
const SOFTWARE = {
  id: 5,
  number: 2,
  is_active: true,
  course: { code: "ICC4204", name: "Ingeniería de Software" },
  period: { code: "2026-20" },
};
const DATOS = { ...SOFTWARE, id: 8, number: 1, course: { code: "ICC2304", name: "Bases de Datos" } };

function entry(fields) {
  return {
    section: SOFTWARE,
    evaluations: [
      { id: 1, name: "Control 1", date: "2026-09-15", weight: "40.00", grade: "5.0" },
      { id: 2, name: "Examen", date: null, weight: "60.00", grade: null },
      { id: 3, name: "Tarea", date: "2026-10-01", weight: null, grade: "6.5" },
    ],
    weights: { total: "100.00", valid: true },
    average: "5.00",
    evaluated_weight: "40.00",
    ...fields,
  };
}

function myGrades(sections) {
  return { scale: { min: "1.0", max: "7.0" }, sections };
}

function student(roles = ["student"]) {
  return { authenticated: true, user: { email: "ana@prueba.cl", roles, university: { id: 1, name: "Universidad de Prueba" } } };
}

function renderPage({ shell = false } = {}) {
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session: student() }} shell={shell} />,
        children: [{ path: "/mis-notas", element: <MyGradesPage /> }],
      },
    ],
    { initialEntries: ["/mis-notas"] },
  );
  return render(<RouterProvider router={router} />);
}

function sectionCard(name) {
  return screen.getByRole("article", { name });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("MyGradesPage (E6-12)", () => {
  it("muestra cada sección inscrita con sus evaluaciones, sus notas y el promedio parcial", async () => {
    apiFetch.mockResolvedValueOnce(myGrades([entry()]));

    renderPage({ shell: true });

    const card = await screen.findByRole("article", { name: "ICC4204 · Ingeniería de Software" });
    expect(apiFetch).toHaveBeenCalledWith(URL);
    expect(pageTitle()).toBe("Mis notas");
    expect(within(breadcrumb()).getByRole("link", { name: "Inicio" }).getAttribute("href")).toBe("/inicio");
    expect(within(card).getByText("Sección 2 · período 2026-20")).toBeTruthy();

    const rows = within(within(card).getByRole("table", { name: "Notas de ICC4204 · Ingeniería de Software" })).getAllByRole("row");
    expect(rows.map((row) => row.textContent)).toEqual([
      "EvaluaciónFechaPonderaciónNota",
      "Control 115-09-202640 %5,0",
      "Examen— sin fecha60 %Sin nota aún",
      "Tarea01-10-2026— sin ponderación6,5",
    ]);
    // El promedio, con dos decimales y sobre qué parte de la ponderación ya se evaluó.
    expect(within(card).getByText("5,00")).toBeTruthy();
    expect(within(card).getByText("sobre el 40 % evaluado")).toBeTruthy();
  });

  it("deja activo el ítem «Notas» del panel del alumno", async () => {
    apiFetch.mockResolvedValueOnce(myGrades([entry()]));

    renderPage({ shell: true });

    await screen.findByRole("article", { name: "ICC4204 · Ingeniería de Software" });
    const panel = screen.getByRole("navigation", { name: "Mis cursos" });
    expect(within(panel).getByRole("link", { name: "Notas" }).className).toContain("is-active");
  });

  it("no aclara la parte evaluada cuando ya se evaluó todo lo ponderado", async () => {
    apiFetch.mockResolvedValueOnce(myGrades([entry({ average: "5.60", evaluated_weight: "100.00" })]));

    renderPage();

    expect(await screen.findByText("5,60")).toBeTruthy();
    expect(screen.queryByText(/evaluado/)).toBeNull();
  });

  it("muestra las notas pero no el promedio cuando las ponderaciones no son válidas", async () => {
    apiFetch.mockResolvedValueOnce(
      myGrades([entry({ weights: { total: "70.00", valid: false }, average: null, evaluated_weight: "40.00" })]),
    );

    renderPage();

    const card = await screen.findByRole("article", { name: "ICC4204 · Ingeniería de Software" });
    expect(within(card).getByText("El promedio aún no está disponible")).toBeTruthy();
    expect(within(card).getByText("5,0")).toBeTruthy();
    expect(within(card).queryByText(/evaluado/)).toBeNull();
  });

  it("avisa cuando aún no hay notas que cuenten en el promedio", async () => {
    apiFetch.mockResolvedValueOnce(myGrades([entry({ average: null, evaluated_weight: "0.00" })]));

    renderPage();

    expect(await screen.findByText("Aún no tienes notas que cuenten en el promedio")).toBeTruthy();
  });

  it("muestra una tarjeta por sección, también la que aún no tiene evaluaciones", async () => {
    apiFetch.mockResolvedValueOnce(
      myGrades([
        entry(),
        entry({ section: DATOS, evaluations: [], weights: { total: "0", valid: false }, average: null, evaluated_weight: "0" }),
      ]),
    );

    renderPage();

    await screen.findByRole("article", { name: "ICC4204 · Ingeniería de Software" });
    const datos = sectionCard("ICC2304 · Bases de Datos");
    expect(within(datos).getByText("Sección 1 · período 2026-20")).toBeTruthy();
    expect(within(datos).getByText("Esta sección todavía no tiene evaluaciones.")).toBeTruthy();
    expect(within(datos).queryByRole("table")).toBeNull();
  });

  it("avisa cuando el alumno no está inscrito en ninguna sección", async () => {
    apiFetch.mockResolvedValueOnce(myGrades([]));

    renderPage();

    expect(await screen.findByText("No estás inscrito en ninguna sección.")).toBeTruthy();
  });

  it("muestra el error de carga y reintenta", async () => {
    apiFetch.mockRejectedValueOnce(new Error("falló")).mockResolvedValueOnce(myGrades([entry()]));

    renderPage();

    expect(await screen.findByText("No se pudieron cargar tus notas.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("article", { name: "ICC4204 · Ingeniería de Software" })).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("muestra la carga mientras llegan las notas", () => {
    apiFetch.mockReturnValueOnce(new Promise(() => {}));

    renderPage();

    expect(screen.getByText("Cargando…")).toBeTruthy();
  });

  it("solo deja entrar al alumno: otro rol vuelve al inicio sin pedir nada", async () => {
    const router = createMemoryRouter(
      [
        {
          element: <Outlet context={{ session: student(["professor"]) }} />,
          children: [...gradesRoutes, { path: "/inicio", element: <p>Inicio</p> }],
        },
      ],
      { initialEntries: ["/mis-notas"] },
    );
    render(<RouterProvider router={router} />);

    expect(await screen.findByText("Inicio")).toBeTruthy();
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
