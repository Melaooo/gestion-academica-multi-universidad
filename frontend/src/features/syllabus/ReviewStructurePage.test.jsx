import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import ReviewStructurePage from "./ReviewStructurePage";
import { apiError, renderE3, section, session } from "./testUtils";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function structure(fields) {
  return {
    id: 9,
    section: section(),
    status: "in_review",
    rejection_reason: null,
    units: [{ order: 1, title: "Requisitos", description: "" }],
    schedule: [{ date: "2026-08-19", activity: "Historias de usuario", unit: 1 }],
    updated_at: "2026-10-16T10:05:00-03:00",
    submitted_at: "2026-10-16T11:20:00-03:00",
    submitted_by: "profesor@prueba.cl",
    reviewed_at: null,
    reviewed_by: null,
    ...fields,
  };
}

function renderPage(options) {
  return renderE3(
    [{ path: "/coordinacion/cronogramas/:id", element: <ReviewStructurePage /> }],
    "/coordinacion/cronogramas/9",
    { session: session(["program_admin"], "jefe@prueba.cl") },
    options,
  );
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ReviewStructurePage (E3-08, E3-09)", () => {
  it("muestra el cronograma completo y lo aprueba tras confirmar", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockResolvedValueOnce(structure({ status: "approved", reviewed_at: "2026-10-17T09:00:00-03:00", reviewed_by: "jefe@prueba.cl" }));

    renderPage({ shell: true });
    expect(await screen.findByText("Historias de usuario")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/syllabus/structures/9/");
    expect(await screen.findByRole("heading", { level: 1, name: "ICC4204 · Sección 1" })).toBeTruthy();
    const breadcrumb = screen.getByRole("navigation", { name: "Ubicación" });
    expect(within(breadcrumb).getByRole("link", { name: "Syllabus por aprobar" }).getAttribute("href")).toBe("/coordinacion/por-aprobar");

    fireEvent.click(screen.getByRole("button", { name: "Aprobar cronograma" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, aprobar" }));

    expect(await screen.findByText(/Propuesta aprobada/)).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/syllabus/structures/9/approve/", { method: "POST" });
    expect(screen.getByText("Aprobada el 17-10-2026 por jefe@prueba.cl")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Aprobar cronograma" })).toBeNull();
  });

  it("rechaza con el motivo escrito y muestra el error del motivo que devuelve la API", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockRejectedValueOnce(apiError(400, { reason: ["Asegúrese de que este campo no tenga más de 1000 caracteres."] }))
      .mockResolvedValueOnce(structure({ status: "rejected", rejection_reason: "Faltan las evaluaciones." }));

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Rechazar con observaciones" }));
    fireEvent.change(screen.getByLabelText("Motivo del rechazo"), { target: { value: "Faltan las evaluaciones." } });
    fireEvent.click(screen.getByRole("button", { name: "Rechazar propuesta" }));
    expect(await screen.findByText(/más de 1000 caracteres/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Rechazar propuesta" }));

    expect(await screen.findByText(/Propuesta rechazada/)).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/syllabus/structures/9/reject/", {
      method: "POST",
      body: { reason: "Faltan las evaluaciones." },
    });
  });

  it("con un 409 muestra el detail y vuelve a cargar la propuesta", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockRejectedValueOnce(apiError(409, { detail: "Solo se puede resolver una propuesta en revisión." }))
      .mockResolvedValueOnce(structure({ status: "approved", reviewed_at: "2026-10-17T09:00:00-03:00", reviewed_by: "otro@prueba.cl" }));

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Aprobar cronograma" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, aprobar" }));

    expect(await screen.findByText("Solo se puede resolver una propuesta en revisión.")).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Aprobada el 17-10-2026 por otro@prueba.cl")).toBeTruthy());
  });

  it("muestra el detail si la propuesta no existe o es de otra carrera", async () => {
    apiFetch.mockRejectedValueOnce(apiError(404, { detail: "La propuesta no existe." }));

    renderPage();

    expect(await screen.findByText("La propuesta no existe.")).toBeTruthy();
  });
});
