import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import SectionAuditPage, { auditChecks } from "./SectionAuditPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const PROFE = { id: 9, email: "profe@prueba.cl", full_name: "Paula Profesora" };
const ANA = { id: 101, email: "ana@prueba.cl", full_name: "Ana Pérez" };
const BRUNO = { id: 102, email: "bruno@prueba.cl", full_name: "Bruno Soto" };

function audit({ section = {}, grades = {}, attendance = {}, students = 2 } = {}) {
  return {
    section: {
      id: 1,
      number: 1,
      is_active: true,
      record_closed: false,
      course: { code: "ICC4204", name: "Ingeniería de Software" },
      period: { code: "2026-20" },
      program: "Ingeniería Civil",
      grades_deadline: "2026-12-11",
      professor: PROFE,
      changes_count: 1,
      course_id: 4,
      ...section,
    },
    students,
    grades: {
      evaluations: [
        { id: 1, name: "Control 1", date: null, weight: "40.00" },
        { id: 2, name: "Examen", date: null, weight: "60.00" },
      ],
      weights: { total: "100.00", valid: true },
      counts: { official: 4, pending: 0, rejected: 0 },
      incomplete: [],
      ...grades,
    },
    attendance: { classes: 10, average: 85, minimum: 70, below: [], corrections: [], ...attendance },
  };
}

function change(id, student, evaluation, previous, next, reason, enrolled = true) {
  return {
    id,
    evaluation: { id: 1, name: evaluation },
    student,
    enrolled,
    previous_value: previous,
    new_value: next,
    changed_by: PROFE,
    // Mediodía UTC: el mismo día en cualquier zona horaria del continente.
    changed_at: `2026-11-0${id}T15:00:00Z`,
    reason,
  };
}

const FIRST = change(1, ANA, "Control 1", "5.0", "6.0", "Error al transcribir.");
const SECOND = change(2, BRUNO, "Examen", "3.5", "4.0", "Recorrección.");

function mockApi(auditData, changes = [FIRST, SECOND]) {
  apiFetch.mockImplementation((url) =>
    Promise.resolve(url.endsWith("/audit/") ? auditData : { section: auditData.section, changes }),
  );
}

function renderPage() {
  const router = createMemoryRouter(
    [{ element: <Outlet context={{}} />, children: [{ path: "/auditoria/:sectionId", element: <SectionAuditPage /> }] }],
    { initialEntries: ["/auditoria/1"] },
  );
  render(<RouterProvider router={router} />);
}

function card(title) {
  return screen.getByRole("heading", { name: title }).closest("section");
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("SectionAuditPage (E7-03)", () => {
  it("muestra el acta, las notas, la asistencia y la sección sin problemas pendientes", async () => {
    mockApi(audit());
    renderPage();

    expect(await screen.findByText("El acta está abierta: se cierra al terminar el 11-12-2026.")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/grades/records/1/audit/");
    expect(apiFetch).toHaveBeenCalledWith("/api/grades/records/1/changes/");
    expect(screen.getByText("Sin problemas pendientes")).toBeTruthy();
    expect(within(card("Notas")).getByText("100 %")).toBeTruthy();
    expect(within(card("Notas")).getByRole("link", { name: "Ver reporte de notas" }).getAttribute("href")).toBe(
      "/reportes/notas/cursos/4/secciones/1",
    );
    expect(within(card("Asistencia")).getByText("85 %")).toBeTruthy();
  });

  it("con el acta cerrada lo dice", async () => {
    mockApi(audit({ section: { record_closed: true } }));
    renderPage();

    expect(await screen.findByText("El acta se cerró al terminar el 11-12-2026.")).toBeTruthy();
  });

  it("marca los problemas pendientes y lista a los alumnos sin nota oficial", async () => {
    mockApi(
      audit({
        grades: {
          weights: { total: "80.00", valid: false },
          counts: { official: 1, pending: 2, rejected: 1 },
          incomplete: [{ student: BRUNO, missing: ["Control 1", "Examen"] }],
        },
        attendance: { classes: 0, average: null },
      }),
    );
    renderPage();

    expect(await screen.findByText("4 problemas pendientes")).toBeTruthy();
    const checks = within(screen.getByRole("list", { name: "Revisión automática" })).getAllByRole("listitem");
    expect(checks.map((item) => item.textContent)).toEqual([
      "Sí: Tiene evaluaciones",
      "No: Las ponderaciones suman 100 %",
      "No: Sin notas pendientes de validación",
      "No: Cada alumno tiene nota oficial en cada evaluación",
      "No: Tiene clases de asistencia registradas",
      "Sí: Ningún alumno bajo la asistencia mínima (70 %)",
    ]);
    const missing = within(card("Notas")).getByText("Bruno Soto").closest("tr");
    expect(within(missing).getByText("Control 1, Examen")).toBeTruthy();
    expect(within(card("Asistencia")).getByText("—")).toBeTruthy();
  });

  it("marca y lista a los alumnos bajo la asistencia mínima de la universidad", async () => {
    mockApi(audit({ attendance: { minimum: 75, below: [{ student: BRUNO, percentage: 69 }] } }));
    renderPage();

    expect(await screen.findByText("1 problema pendiente")).toBeTruthy();
    const check = within(screen.getByRole("list", { name: "Revisión automática" })).getByText(
      "Ningún alumno bajo la asistencia mínima (75 %)",
    );
    expect(check.closest("li").textContent).toBe("No: Ningún alumno bajo la asistencia mínima (75 %)");
    const row = within(card("Asistencia")).getByText("Bruno Soto").closest("tr");
    expect(within(row).getByText("69 %")).toBeTruthy();
    expect(within(card("Asistencia")).getByText("Mínimo de la universidad: 75 %")).toBeTruthy();
  });

  it("muestra los cambios de notas en orden, con los retirados marcados, y los busca", async () => {
    mockApi(audit(), [FIRST, { ...SECOND, enrolled: false }]);
    renderPage();

    await screen.findByText("Sin problemas pendientes");
    const [, first, second] = within(card("Cambios de notas")).getAllByRole("row");
    expect(within(first).getByText("Ana Pérez")).toBeTruthy();
    expect(within(first).getByText("5,0 → 6,0")).toBeTruthy();
    expect(within(first).getByText("Error al transcribir.")).toBeTruthy();
    expect(within(first).getByText(/01-11-2026/)).toBeTruthy();
    expect(within(first).queryByText("Retirado")).toBeNull();
    expect(within(second).getByText("Retirado")).toBeTruthy();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "examen" } });
    expect(within(card("Cambios de notas")).queryByText("Ana Pérez")).toBeNull();
    expect(within(card("Cambios de notas")).getByText("Bruno Soto")).toBeTruthy();
  });

  it("muestra las correcciones de asistencia", async () => {
    mockApi(
      audit({
        attendance: {
          corrections: [
            {
              id: 1,
              date: "2026-09-01",
              student: BRUNO,
              enrolled: true,
              previous_status: "Ausente",
              new_status: "Justificado",
              changed_by: PROFE,
              changed_at: "2026-09-02T15:00:00Z",
            },
          ],
        },
      }),
      [],
    );
    renderPage();

    const row = (await within(await screen.findByRole("heading", { name: "Correcciones de asistencia" }).then((h) => h.closest("section"))).findByText("Bruno Soto")).closest("tr");
    expect(within(row).getByText("Ausente → Justificado")).toBeTruthy();
    expect(within(row).getByText("Clase del 01-09-2026")).toBeTruthy();
    expect(screen.getByText("Ninguna nota oficial de esta sección se ha modificado.")).toBeTruthy();
  });

  it("avisa si la sección no existe o es de otra facultad", async () => {
    apiFetch.mockRejectedValue(Object.assign(new Error("404"), { status: 404, data: { detail: "La sección no existe." } }));
    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
  });
});

describe("auditChecks", () => {
  it("sin evaluaciones no da por buenas las ponderaciones ni las notas", () => {
    const checks = auditChecks(audit({ grades: { evaluations: [], weights: { total: "0", valid: false } } }));

    expect(checks.filter((check) => !check.ok).map((check) => check.label)).toEqual([
      "Tiene evaluaciones",
      "Las ponderaciones suman 100 %",
      "Cada alumno tiene nota oficial en cada evaluación",
    ]);
  });

  it("una sección sin alumnos no necesita clases registradas", () => {
    const checks = auditChecks(audit({ students: 0, attendance: { classes: 0 } }));

    expect(checks.find((check) => check.label === "Tiene clases de asistencia registradas").ok).toBe(true);
  });
});

describe("SectionAuditPage: casos de borde", () => {
  it("una sección que no existe, sin detalle de la API, lo dice igual", async () => {
    apiFetch.mockRejectedValue(Object.assign(new Error("404"), { status: 404 }));
    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
  });

  it("si la revisión no se puede cargar por otra causa, lo dice y reintenta", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 }));
    renderPage();

    expect(await screen.findByText("No se pudo cargar la revisión de la sección.")).toBeTruthy();
    mockApi(audit());
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText(/ICC4204 · sección 1/)).toBeTruthy();
  });

  it("una sección sin profesor lo dice en sus datos", async () => {
    mockApi(audit({ section: { professor: null } }));
    renderPage();

    expect(await screen.findByText(/sin profesor/)).toBeTruthy();
  });
});
