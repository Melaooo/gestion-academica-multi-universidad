import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { answerDialog, dialog, installDialogMock } from "../academics/testUtils";
import PendingGradesPage from "./PendingGradesPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

installDialogMock();

const URL = "/api/grades/my-sections/5/pending-grades/";
const SECTION = {
  id: 5,
  number: 2,
  is_active: true,
  course: { code: "ICC4204", name: "Ingeniería de Software" },
  period: { code: "2026-20" },
};
const AYUDANTE = { id: 30, email: "ayudante@prueba.cl", full_name: "Antonia Ayudante" };

function pendingGrade(id, evaluation, fullName, value) {
  return {
    id,
    value,
    status: "pending",
    entered_by: AYUDANTE,
    evaluation,
    enrollment: id + 10,
    student: { id: id + 100, email: `alumno${id}@prueba.cl`, full_name: fullName },
    // Mediodía UTC: el mismo día en cualquier zona horaria del continente.
    updated_at: "2026-10-20T15:00:00Z",
  };
}

const CONTROL = { id: 1, name: "Control 1" };
const ANA = pendingGrade(1, CONTROL, "Ana Pérez", "5.5");
const BRUNO = pendingGrade(2, CONTROL, "Bruno Soto", "3.0");
const CARLA = pendingGrade(3, { id: 2, name: "Examen" }, "Carla Rojas", "6.8");

function list({ section = {}, pending = [ANA, BRUNO, CARLA] } = {}) {
  return { section: { ...SECTION, ...section }, pending };
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

function renderPage() {
  const session = { authenticated: true, user: { email: "profe@prueba.cl", roles: ["professor"] } };
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [{ path: "/mis-secciones/:sectionId/notas-pendientes", element: <PendingGradesPage /> }],
      },
    ],
    { initialEntries: ["/mis-secciones/5/notas-pendientes"] },
  );
  return render(<RouterProvider router={router} />);
}

function table() {
  return screen.getByRole("table", { name: "Notas pendientes de validación" });
}

function approve(label) {
  return screen.getByRole("button", { name: `Aprobar la nota de ${label}` });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("PendingGradesPage (E6-09 a E6-11)", () => {
  it("lista las notas pendientes con su evaluación, alumno, nota, quién la ingresó y cuándo", async () => {
    apiFetch.mockResolvedValueOnce(list());

    renderPage();

    expect(await screen.findByText("ICC4204 · sección 2")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL);
    expect(screen.getByText("Ingeniería de Software · período 2026-20 · 3 notas pendientes")).toBeTruthy();
    const [header, ana] = within(table()).getAllByRole("row");
    for (const column of ["Evaluación", "Alumno", "Nota", "Ingresada por", "Fecha"]) {
      expect(within(header).getByRole("columnheader", { name: column })).toBeTruthy();
    }
    for (const text of ["Control 1", "Ana Pérez", "alumno1@prueba.cl", "5,5", "Antonia Ayudante", "20-10-2026"]) {
      expect(ana.textContent).toContain(text);
    }
    expect(screen.getByRole("link", { name: "Volver a evaluaciones" }).getAttribute("href")).toBe(
      "/mis-secciones/5/evaluaciones",
    );
  });

  it("aprueba una nota: sale de la lista, se anuncia y el foco pasa a la siguiente", async () => {
    apiFetch.mockResolvedValueOnce(list()).mockResolvedValueOnce({ id: 1, value: "5.5", status: "official" });

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Aprobar la nota de Control 1 de Ana Pérez" }));

    const message = await screen.findByText("Se aprobó la nota de Control 1 de Ana Pérez: ya es oficial.");
    expect(apiFetch).toHaveBeenCalledWith(`${URL}1/approve/`, { method: "POST" });
    expect(message.closest("[aria-live]")).toBeTruthy();
    expect(within(table()).queryByText("Ana Pérez")).toBeNull();
    expect(screen.getByText(/· 2 notas pendientes/)).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(approve("Control 1 de Bruno Soto")));
  });

  it("rechaza una nota tras confirmar y, si era la última, el foco pasa a la anterior", async () => {
    apiFetch.mockResolvedValueOnce(list()).mockResolvedValueOnce({ id: 3, value: "6.8", status: "rejected" });

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Rechazar la nota de Examen de Carla Rojas" }));
    expect(dialog().textContent).toContain("¿Rechazar el 6,8 que ingresó Antonia Ayudante?");
    expect(apiFetch).toHaveBeenCalledTimes(1);
    answerDialog("Rechazar nota");

    expect(await screen.findByText(/^Se rechazó la nota de Examen de Carla Rojas/)).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(`${URL}3/reject/`, { method: "POST" });
    expect(within(table()).queryByText("Carla Rojas")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(approve("Control 1 de Bruno Soto")));
  });

  it("no rechaza nada si el profesor cancela la confirmación", async () => {
    apiFetch.mockResolvedValueOnce(list());

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Rechazar la nota de Control 1 de Ana Pérez" }));
    answerDialog("Cancelar");

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(within(table()).getByText("Ana Pérez")).toBeTruthy();
  });

  it("al revisar la última nota muestra el estado vacío y deja el foco en la tarjeta", async () => {
    apiFetch.mockResolvedValueOnce(list({ pending: [ANA] })).mockResolvedValueOnce({ id: 1, status: "official" });

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Aprobar la nota de Control 1 de Ana Pérez" }));

    expect(await screen.findByText("No hay notas pendientes de validación.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("region", { name: "Notas pendientes" })));
  });

  it("si la nota ya no está pendiente, muestra el aviso de la API y recarga la lista", async () => {
    apiFetch
      .mockResolvedValueOnce(list())
      .mockRejectedValueOnce(apiError(409, { detail: "La nota ya no está pendiente de validación." }))
      .mockResolvedValueOnce(list({ pending: [BRUNO, CARLA] }));

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Aprobar la nota de Control 1 de Ana Pérez" }));

    const message = await screen.findByText("La nota ya no está pendiente de validación.");
    expect(message.closest('[role="alert"]')).toBeTruthy();
    await waitFor(() => expect(within(table()).queryByText("Ana Pérez")).toBeNull());
    expect(apiFetch).toHaveBeenLastCalledWith(URL);
    expect(apiFetch).toHaveBeenCalledTimes(3);
  });

  it("muestra el error si no se puede aprobar y conserva la fila", async () => {
    apiFetch.mockResolvedValueOnce(list()).mockRejectedValueOnce(apiError(500, null));

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Aprobar la nota de Control 1 de Ana Pérez" }));

    expect(await screen.findByText("No se pudo aprobar la nota.")).toBeTruthy();
    expect(within(table()).getByText("Ana Pérez")).toBeTruthy();
    expect(approve("Control 1 de Ana Pérez").disabled).toBe(false);
  });

  it("avisa cuando no hay notas pendientes", async () => {
    apiFetch.mockResolvedValueOnce(list({ pending: [] }));

    renderPage();

    expect(await screen.findByText("No hay notas pendientes de validación.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("en una sección desactivada muestra las pendientes sin ofrecer aprobarlas ni rechazarlas", async () => {
    apiFetch.mockResolvedValueOnce(list({ section: { is_active: false } }));

    renderPage();

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
    expect(within(table()).getByText("Ana Pérez")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Aprobar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Rechazar/ })).toBeNull();
  });

  it("avisa que la sección no existe cuando no es del profesor", async () => {
    apiFetch.mockRejectedValueOnce(apiError(404, { detail: "La sección no existe." }));

    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("muestra un error si falla la carga y deja reintentar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(500, null)).mockResolvedValueOnce(list());

    renderPage();

    expect(await screen.findByText("No se pudieron cargar las notas pendientes.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByText("ICC4204 · sección 2")).toBeTruthy();
  });
});

describe("PendingGradesPage: casos de borde", () => {
  it("si no se puede rechazar y la API no dice por qué, lo dice igual", async () => {
    apiFetch.mockResolvedValueOnce(list()).mockRejectedValueOnce(apiError(500, null));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Rechazar la nota de Examen de Carla Rojas" }));
    answerDialog("Rechazar nota");

    expect(await screen.findByText("No se pudo rechazar la nota.")).toBeTruthy();
  });
});
