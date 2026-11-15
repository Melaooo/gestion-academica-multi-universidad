import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import GradeHistoryPage from "./GradeHistoryPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const SECTION = {
  id: 1,
  number: 1,
  course: { code: "ICC4204", name: "Ingeniería de Software" },
  period: { code: "2026-20" },
};
const PROFE = { id: 9, email: "profe@prueba.cl", full_name: "Paula Profesora" };

function change(id, student, evaluation, previous, next, reason) {
  return {
    id,
    evaluation: { id: 1, name: evaluation },
    student: { id: id + 100, email: `${student.split(" ")[0].toLowerCase()}@prueba.cl`, full_name: student },
    previous_value: previous,
    new_value: next,
    changed_by: PROFE,
    // Mediodía UTC: el mismo día en cualquier zona horaria del continente.
    changed_at: `2026-11-0${id}T15:00:00Z`,
    reason,
    enrolled: true,
  };
}

const FIRST = change(1, "Ana Pérez", "Control 1", "5.0", "6.0", "Error al transcribir.");
const SECOND = change(2, "Bruno Soto", "Examen", "3.5", "4.0", "Recorrección.");

function renderPage() {
  const router = createMemoryRouter(
    [{ element: <Outlet context={{}} />, children: [{ path: "/auditoria/:sectionId", element: <GradeHistoryPage /> }] }],
    { initialEntries: ["/auditoria/1"] },
  );
  render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("GradeHistoryPage (E7-02)", () => {
  it("muestra cada cambio en orden: fecha, alumno, valores, quién y el motivo", async () => {
    apiFetch.mockResolvedValue({ section: SECTION, changes: [FIRST, SECOND] });
    renderPage();

    expect(apiFetch).toHaveBeenCalledWith("/api/grades/records/1/changes/");
    const [, first, second] = await screen.findAllByRole("row");
    expect(within(first).getByText("Ana Pérez")).toBeTruthy();
    expect(within(first).getByText("Control 1")).toBeTruthy();
    expect(within(first).getByText("5,0 → 6,0")).toBeTruthy();
    expect(within(first).getByText("Paula Profesora")).toBeTruthy();
    expect(within(first).getByText("Error al transcribir.")).toBeTruthy();
    expect(within(first).getByText(/01-11-2026/)).toBeTruthy();
    expect(within(second).getByText("Bruno Soto")).toBeTruthy();
    expect(screen.getByText(/2 cambios/)).toBeTruthy();
  });

  it("marca como retirado al alumno que ya no está inscrito", async () => {
    apiFetch.mockResolvedValue({ section: SECTION, changes: [FIRST, { ...SECOND, enrolled: false }] });
    renderPage();

    const [, first, second] = await screen.findAllByRole("row");
    expect(within(first).queryByText("Retirado")).toBeNull();
    expect(within(second).getByText("Retirado")).toBeTruthy();
    expect(within(second).getByText("Bruno Soto")).toBeTruthy();
  });

  it("busca por alumno o evaluación", async () => {
    apiFetch.mockResolvedValue({ section: SECTION, changes: [FIRST, SECOND] });
    renderPage();
    await screen.findByText("Ana Pérez");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "examen" } });

    expect(screen.queryByText("Ana Pérez")).toBeNull();
    expect(screen.getByText("Bruno Soto")).toBeTruthy();
  });

  it("avisa si ninguna nota se ha modificado", async () => {
    apiFetch.mockResolvedValue({ section: SECTION, changes: [] });
    renderPage();

    expect(await screen.findByText("Ninguna nota oficial de esta sección se ha modificado.")).toBeTruthy();
  });

  it("avisa si la sección no existe o es de otra facultad", async () => {
    apiFetch.mockRejectedValue(Object.assign(new Error("404"), { status: 404, data: { detail: "La sección no existe." } }));
    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
  });
});
