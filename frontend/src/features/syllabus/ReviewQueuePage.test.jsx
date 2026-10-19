import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as api from "./api";
import ReviewQueuePage from "./ReviewQueuePage";
import { apiError, renderE3, section, session } from "./testUtils";

vi.mock("./api", () => ({
  getReviewableStructures: vi.fn(),
  getStructureForReview: vi.fn(),
  approveStructure: vi.fn(),
  rejectStructure: vi.fn(),
}));

const SECTION = section();
const STRUCTURE_SUMMARY = {
  id: 9,
  section: SECTION,
  status: "in_review",
  submitted_at: "2026-10-16T11:20:00-03:00",
  submitted_by: "profesor@prueba.cl",
};
const STRUCTURE = {
  ...STRUCTURE_SUMMARY,
  units: [{ order: 1, title: "Requisitos", description: "" }],
  schedule: [{ date: "2027-01-10", activity: "Fuera del período", unit: 1 }],
};

function renderPage() {
  return renderE3([{ path: "/coordinacion/por-aprobar", element: <ReviewQueuePage /> }], "/coordinacion/por-aprobar", {
    session: session(["program_admin"], "jefe@prueba.cl"),
  });
}

function mockQueue(structures = [STRUCTURE_SUMMARY]) {
  api.getReviewableStructures.mockResolvedValue(structures);
  api.getStructureForReview.mockResolvedValue(STRUCTURE);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ReviewQueuePage (E3-07, E3-08, E3-09)", () => {
  it("lista solo los pendientes y cuenta los aprobados y rechazados de su carrera", async () => {
    mockQueue([
      STRUCTURE_SUMMARY,
      { ...STRUCTURE_SUMMARY, id: 10, status: "approved" },
      { ...STRUCTURE_SUMMARY, id: 11, status: "approved" },
      { ...STRUCTURE_SUMMARY, id: 12, status: "rejected" },
      { ...STRUCTURE_SUMMARY, id: 13, status: "superseded" },
    ]);

    renderPage();

    const rows = (await screen.findAllByRole("row")).slice(1);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(within(row).getAllByRole("cell")[1].textContent).toBe("Cronograma");
    expect(within(row).getByText("Sección 1 · 2026-20")).toBeTruthy();
    expect(within(row).getByText("profesor@prueba.cl")).toBeTruthy();
    const stats = [...document.querySelectorAll(".org-stat")].map((card) => [
      card.querySelector(".org-stat-label").textContent,
      card.querySelector(".org-stat-value").textContent,
    ]);
    expect(stats).toEqual([
      ["Pendientes", "1"],
      ["Aprobados", "2"],
      ["Rechazados", "1"],
    ]);
    expect(api.getReviewableStructures).toHaveBeenCalledWith();
    expect(document.querySelector(".org-breadcrumb").textContent).toBe("Inicio / Cursos / Syllabus");
  });

  it("aprueba un cronograma tras confirmar y lo saca de la lista", async () => {
    mockQueue();
    api.approveStructure.mockResolvedValue({ ...STRUCTURE, status: "approved" });

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Revisar cronograma de ICC4204" }));
    mockQueue([]);
    fireEvent.click(screen.getByRole("button", { name: "Aprobar propuesta" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, aprobar" }));

    expect(await screen.findByText("Cronograma de ICC4204 aprobado.")).toBeTruthy();
    expect(api.approveStructure).toHaveBeenCalledWith(9);
    expect(await screen.findByText("No hay propuestas pendientes de revisión.")).toBeTruthy();
  });

  it("revisa un cronograma: chequeos de su contenido y rechazo con motivo obligatorio", async () => {
    mockQueue();
    api.rejectStructure.mockResolvedValue({ ...STRUCTURE, status: "rejected" });

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Revisar cronograma de ICC4204" }));

    expect(await screen.findByText("Tiene unidades ✓")).toBeTruthy();
    expect(screen.getByText("Fechas dentro del período ✗")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ver cronograma completo (1 unidad, 1 actividad)" }).getAttribute("href")).toBe(
      "/coordinacion/cronogramas/9",
    );

    fireEvent.click(screen.getByRole("button", { name: "Rechazar con observaciones" }));
    fireEvent.click(screen.getByRole("button", { name: "Rechazar propuesta" }));
    expect(screen.getByText("El motivo de rechazo es obligatorio.")).toBeTruthy();
    expect(api.rejectStructure).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Motivo del rechazo"), { target: { value: " Revisa las fechas. " } });
    fireEvent.click(screen.getByRole("button", { name: "Rechazar propuesta" }));

    expect(await screen.findByText(/Cronograma de ICC4204 rechazado/)).toBeTruthy();
    expect(api.rejectStructure).toHaveBeenCalledWith(9, "Revisa las fechas.");
  });

  it("con un 409 muestra el detail y vuelve a cargar la lista", async () => {
    mockQueue();
    api.approveStructure.mockRejectedValue(apiError(409, { detail: "Solo se puede resolver una propuesta en revisión." }));

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Revisar cronograma de ICC4204" }));
    fireEvent.click(screen.getByRole("button", { name: "Aprobar propuesta" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, aprobar" }));

    await waitFor(() => expect(api.getReviewableStructures).toHaveBeenCalledTimes(2));
  });

  it("avisa si no hay pendientes", async () => {
    mockQueue([]);

    renderPage();

    expect(await screen.findByText("No hay propuestas pendientes de revisión.")).toBeTruthy();
  });

  it("avisa si no se pudieron cargar", async () => {
    api.getReviewableStructures.mockRejectedValue(new Error("500"));

    renderPage();

    expect(await screen.findByText("No se pudieron cargar las propuestas pendientes.")).toBeTruthy();
  });
});
