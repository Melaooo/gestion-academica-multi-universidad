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

function renderPage(options) {
  return renderE3(
    [{ path: "/coordinacion/por-aprobar", element: <ReviewQueuePage /> }],
    "/coordinacion/por-aprobar",
    { session: session(["program_admin"], "jefe@prueba.cl") },
    options,
  );
}

// Chip de un chequeo de la revisión automática y si se cumple.
function check(label) {
  const chip = screen.getByText(label).closest(".sga-chip");
  return chip.className.includes("sga-chip--success") ? "cumple" : "no cumple";
}

// Las métricas de la tira (Figma: Pendientes, Aprobados, Rechazados).
function metrics() {
  return [...document.querySelectorAll(".sga-metric")].map((card) => [
    card.querySelector(".sga-metric__label").textContent,
    card.querySelector(".sga-metric__value").textContent,
    card.querySelector(".sga-metric__caption").textContent,
  ]);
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

    renderPage({ shell: true });

    const rows = (await screen.findAllByRole("row")).slice(1);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(within(row).getAllByRole("cell")[1].textContent).toBe("Cronograma");
    expect(within(row).getByText("Sección 1 · 2026-20")).toBeTruthy();
    expect(within(row).getByText("profesor@prueba.cl")).toBeTruthy();
    expect(metrics()).toEqual([
      ["Pendientes", "1", "por revisar: 0 syllabus · 1 cronograma"],
      ["Aprobados", "2", "vigentes: 0 syllabus · 2 cronogramas"],
      ["Rechazados", "1", "por corregir: 0 syllabus · 1 cronograma"],
    ]);
    expect(api.getReviewableStructures).toHaveBeenCalledWith();
    const breadcrumb = screen.getByRole("navigation", { name: "Ubicación" });
    expect(within(breadcrumb).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Inicio", "Syllabus por aprobar"]);
    expect(screen.getByRole("heading", { level: 1, name: "Syllabus por aprobar" })).toBeTruthy();
    // Un estado sin propuestas no se colorea; uno con propuestas, sí.
    expect(document.querySelector(".sga-metric__value--warning").textContent).toBe("1");
  });

  it("aprueba un cronograma tras confirmar y lo saca de la lista", async () => {
    mockQueue();
    api.approveStructure.mockResolvedValue({ ...STRUCTURE, status: "approved" });

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Revisar cronograma de ICC4204" }));
    mockQueue([]);
    fireEvent.click(screen.getByRole("button", { name: "Aprobar cronograma" }));
    expect(within(screen.getByRole("dialog")).getByText("¿Aprobar el cronograma de ICC4204?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sí, aprobar" }));

    expect(await screen.findByText("Cronograma de ICC4204 aprobado.")).toBeTruthy();
    expect(api.approveStructure).toHaveBeenCalledWith(9);
    expect(await screen.findByText("No hay propuestas pendientes de revisión.")).toBeTruthy();
    // La tarjeta de revisión desaparece: el foco vuelve al título de la lista.
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Propuestas pendientes" }));
  });

  it("revisa un cronograma: chequeos de su contenido y rechazo con motivo obligatorio", async () => {
    mockQueue();
    api.rejectStructure.mockResolvedValue({ ...STRUCTURE, status: "rejected" });

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Revisar cronograma de ICC4204" }));

    expect(await screen.findByText("Tiene unidades")).toBeTruthy();
    expect(check("Tiene unidades")).toBe("cumple");
    expect(check("Fechas dentro del período")).toBe("no cumple");
    expect(screen.getByText("Fechas dentro del período").closest(".sga-chip").textContent).toBe("Fechas dentro del período (no cumple)");
    expect(screen.getByRole("link", { name: "Ver cronograma completo (1 unidad, 1 actividad)" }).getAttribute("href")).toBe(
      "/coordinacion/cronogramas/9",
    );

    // Abrir el campo del motivo lo enfoca; cancelar devuelve el foco al botón.
    fireEvent.click(screen.getByRole("button", { name: "Rechazar con observaciones" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Motivo del rechazo"));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rechazar con observaciones" }));

    fireEvent.click(screen.getByRole("button", { name: "Rechazar con observaciones" }));
    expect(screen.getByLabelText("Motivo del rechazo").getAttribute("placeholder")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Rechazar propuesta" }));
    expect(screen.getByText("El motivo de rechazo es obligatorio.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText("Motivo del rechazo"));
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
    fireEvent.click(screen.getByRole("button", { name: "Aprobar cronograma" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, aprobar" }));

    await waitFor(() => expect(api.getReviewableStructures).toHaveBeenCalledTimes(2));
  });

  it("elige la propuesta también al hacer clic en su fila", async () => {
    mockQueue();

    renderPage();
    const [row] = (await screen.findAllByRole("row")).slice(1);
    fireEvent.click(row);

    expect(await screen.findByText("Tiene unidades")).toBeTruthy();
    expect(api.getStructureForReview).toHaveBeenCalledWith(9);
    expect(screen.getByRole("button", { name: "Revisar cronograma de ICC4204" }).getAttribute("aria-pressed")).toBe("true");
    // La fila queda marcada como elegida y el foco pasa al título de la tarjeta de revisión.
    expect(row.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "ICC4204 · Introducción a la Ingeniería de Software" }),
    );
  });

  it("elige la propuesta con el teclado y mueve el foco a su revisión", async () => {
    mockQueue([STRUCTURE_SUMMARY], [SYLLABUS_SUMMARY]);

    renderPage();
    const rows = (await screen.findAllByRole("row")).slice(1);
    expect(rows.map((r) => r.getAttribute("aria-selected"))).toEqual(["false", "false"]);
    rows[1].focus();
    fireEvent.keyDown(rows[1], { key: "Enter" });

    expect(await screen.findByText("PDF adjunto o texto redactado")).toBeTruthy();
    expect(rows.map((r) => r.getAttribute("aria-selected"))).toEqual(["false", "true"]);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "ICC2304 · Bases de Datos" }));
    // La columna de acciones tiene encabezado para lectores de pantalla.
    expect(screen.getAllByRole("columnheader").at(-1).textContent).toBe("Acciones");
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
    const stats = metrics().map(([, value, caption]) => `${value} (${caption})`);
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

    expect(await screen.findByText("PDF adjunto o texto redactado")).toBeTruthy();
    expect(check("PDF adjunto o texto redactado")).toBe("cumple");
    expect(api.getSyllabusForReview).toHaveBeenCalledWith(3);
    expect(screen.getByRole("link", { name: "Abrir PDF: Syllabus_ICC2304.pdf (abre en otra pestaña)" }).getAttribute("href")).toBe(
      "http://api/api/syllabus/syllabi/3/file/",
    );
    expect(screen.getByText("Se agrega una evaluación.")).toBeTruthy();
    expect(screen.getByText("Falta la bibliografía.")).toBeTruthy();

    mockQueue([], []);
    fireEvent.click(screen.getByRole("button", { name: "Aprobar syllabus" }));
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
    expect(document.querySelector(".sga-metric__caption").textContent).toBe("por revisar: — syllabus · 1 cronograma");
  });
});

describe("ReviewQueuePage: syllabus redactado (E3-14)", () => {
  it("revisa el texto en la misma tarjeta, sin PDF, y lo puede descargar", async () => {
    mockQueue([], [SYLLABUS_SUMMARY]);
    api.getSyllabusForReview.mockResolvedValue({ ...SYLLABUS, file: null, content: "## Evaluaciones\n\n- Dos pruebas." });

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Revisar syllabus de ICC2304" }));

    expect(await screen.findByRole("heading", { level: 2, name: "Evaluaciones" })).toBeTruthy();
    expect(check("PDF adjunto o texto redactado")).toBe("cumple");
    expect(screen.getByText("Texto redactado · propuesta enviada el 17-10-2026")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Descargar PDF" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Abrir PDF/ })).toBeNull();
  });

  it("sin PDF ni texto, la revisión automática no se cumple", async () => {
    mockQueue([], [SYLLABUS_SUMMARY]);
    api.getSyllabusForReview.mockResolvedValue({ ...SYLLABUS, file: null, content: null });

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Revisar syllabus de ICC2304" }));

    expect(await screen.findByText("PDF adjunto o texto redactado")).toBeTruthy();
    expect(check("PDF adjunto o texto redactado")).toBe("no cumple");
  });
});
