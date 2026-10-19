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
  getReviewableSyllabi: vi.fn(),
  getSyllabusForReview: vi.fn(),
  approveSyllabus: vi.fn(),
  rejectSyllabus: vi.fn(),
  syllabusFileUrl: (file) => `http://api${file.url}`,
}));

const SECTION = section();
const STRUCTURE_SUMMARY = {
  id: 9,
  section: SECTION,
  status: "in_review",
  submitted_at: "2026-10-16T11:20:00-03:00",
  submitted_by: "profesor@prueba.cl",
};
const SYLLABUS_SUMMARY = {
  id: 3,
  course: { id: 5, code: "ICC2304", name: "Bases de Datos", is_active: true },
  status: "in_review",
  submitted_at: "2026-10-17T09:00:00-03:00",
  submitted_by: "profesor@prueba.cl",
};
const SYLLABUS = {
  ...SYLLABUS_SUMMARY,
  file: { name: "Syllabus_ICC2304.pdf", size: 1200, url: "/api/syllabus/syllabi/3/file/" },
  change_reason: "Se agrega una evaluación.",
  rejection_reason: "Falta la bibliografía.",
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

function mockQueue(structures = [STRUCTURE_SUMMARY], syllabi = []) {
  api.getReviewableStructures.mockResolvedValue(structures);
  api.getStructureForReview.mockResolvedValue(STRUCTURE);
  api.getReviewableSyllabi.mockResolvedValue(syllabi);
  api.getSyllabusForReview.mockResolvedValue(SYLLABUS);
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
      card.querySelector(".org-stat-caption").textContent,
    ]);
    expect(stats).toEqual([
      ["Pendientes", "1", "por revisar: 0 syllabus · 1 cronograma"],
      ["Aprobados", "2", "vigentes: 0 syllabus · 2 cronogramas"],
      ["Rechazados", "1", "por corregir: 0 syllabus · 1 cronograma"],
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
    api.getReviewableSyllabi.mockRejectedValue(new Error("500"));

    renderPage();

    expect(await screen.findByText("No se pudieron cargar las propuestas pendientes.")).toBeTruthy();
  });

  it("junta syllabus y cronogramas en una tabla con su tipo, y los cuenta juntos", async () => {
    mockQueue(
      [STRUCTURE_SUMMARY, { ...STRUCTURE_SUMMARY, id: 10, status: "approved" }],
      [SYLLABUS_SUMMARY, { ...SYLLABUS_SUMMARY, id: 4, status: "approved" }, { ...SYLLABUS_SUMMARY, id: 5, status: "rejected" }],
    );

    renderPage();

    const rows = (await screen.findAllByRole("row")).slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[1].textContent)).toEqual(["Cronograma", "Syllabus"]);
    expect(within(rows[1]).getByText("Todo el curso")).toBeTruthy();
    // Un curso tiene su syllabus y cada sección su cronograma: el total se separa por tipo.
    const stats = [...document.querySelectorAll(".org-stat")].map(
      (card) => `${card.querySelector(".org-stat-value").textContent} (${card.querySelector(".org-stat-caption").textContent})`,
    );
    expect(stats).toEqual([
      "2 (por revisar: 1 syllabus · 1 cronograma)",
      "2 (vigentes: 1 syllabus · 1 cronograma)",
      "1 (por corregir: 1 syllabus · 0 cronogramas)",
    ]);
  });

  it("revisa un syllabus: su PDF, el motivo del cambio y el rechazo anterior, y lo aprueba", async () => {
    mockQueue([], [SYLLABUS_SUMMARY]);
    api.approveSyllabus.mockResolvedValue({ ...SYLLABUS, status: "approved" });

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Revisar syllabus de ICC2304" }));

    expect(await screen.findByText("PDF adjunto ✓")).toBeTruthy();
    expect(api.getSyllabusForReview).toHaveBeenCalledWith(3);
    expect(screen.getByRole("link", { name: "Abrir PDF: Syllabus_ICC2304.pdf" }).getAttribute("href")).toBe(
      "http://api/api/syllabus/syllabi/3/file/",
    );
    expect(screen.getByText("Se agrega una evaluación.")).toBeTruthy();
    expect(screen.getByText("Falta la bibliografía.")).toBeTruthy();

    mockQueue([], []);
    fireEvent.click(screen.getByRole("button", { name: "Aprobar propuesta" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, aprobar" }));

    expect(await screen.findByText("Syllabus de ICC2304 aprobado.")).toBeTruthy();
    expect(api.approveSyllabus).toHaveBeenCalledWith(3);
  });

  it("rechaza un syllabus con motivo", async () => {
    mockQueue([], [SYLLABUS_SUMMARY]);
    api.rejectSyllabus.mockResolvedValue({ ...SYLLABUS, status: "rejected" });

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Revisar syllabus de ICC2304" }));
    fireEvent.click(screen.getByRole("button", { name: "Rechazar con observaciones" }));
    fireEvent.change(screen.getByLabelText("Motivo del rechazo"), { target: { value: "Falta la bibliografía." } });
    fireEvent.click(screen.getByRole("button", { name: "Rechazar propuesta" }));

    expect(await screen.findByText(/Syllabus de ICC2304 rechazado/)).toBeTruthy();
    expect(api.rejectSyllabus).toHaveBeenCalledWith(3, "Falta la bibliografía.");
  });

  it("muestra lo que sí cargó si una de las listas falla", async () => {
    api.getReviewableSyllabi.mockRejectedValue(new Error("500"));
    api.getReviewableStructures.mockResolvedValue([STRUCTURE_SUMMARY]);

    renderPage();

    expect(await screen.findByRole("button", { name: "Revisar cronograma de ICC4204" })).toBeTruthy();
    expect(
      screen.getByText("No se pudieron cargar los syllabus. La tabla y los contadores muestran solo los cronogramas."),
    ).toBeTruthy();
    // El tipo que falló se cuenta como "—", no como 0.
    expect(document.querySelector(".org-stat-caption").textContent).toBe("por revisar: — syllabus · 1 cronograma");
  });
});
