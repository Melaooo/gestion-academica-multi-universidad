import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import PendingExceptionsPage from "./PendingExceptionsPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const URL = "/api/exceptions/my-faculty/requests/";

// 01:30 UTC del 2 de noviembre es todavía el 1 de noviembre en Chile.
const SOFTWARE = {
  id: 40,
  enrollment_active: true,
  section: {
    id: 5,
    number: 2,
    is_active: true,
    record_closed: true,
    course: { code: "ICC4204", name: "Ingeniería de Software" },
    period: { code: "2026-10" },
  },
  grade: {
    id: 1,
    evaluation: { id: 1, name: "Control 1" },
    enrollment: 11,
    student: { id: 101, email: "ana@prueba.cl", full_name: "Ana Pérez" },
  },
  previous_value: "5.0",
  proposed_value: "6.5",
  justification: "Hubo un error al digitar la nota.",
  status: "pending",
  rejection_reason: "",
  requested_by: { id: 9, email: "pablo@prueba.cl", full_name: "Pablo Muñoz" },
  requested_at: "2026-11-02T01:30:00Z",
  reviewed_by: null,
  reviewed_at: null,
};
const DATABASES = {
  ...SOFTWARE,
  id: 41,
  section: { ...SOFTWARE.section, id: 6, number: 1, course: { code: "ICC2304", name: "Bases de Datos" } },
  grade: {
    id: 2,
    evaluation: { id: 2, name: "Examen" },
    enrollment: 12,
    student: { id: 102, email: "bruno@prueba.cl", full_name: "Bruno Soto" },
  },
  previous_value: "3.5",
  proposed_value: "4.0",
  justification: "Faltó sumar una pregunta.",
  requested_by: { id: 10, email: "carla@prueba.cl", full_name: "Carla Rojas" },
};

function renderPage() {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ setPageTitle: () => {} }} />,
        children: [{ path: "/excepciones", element: <PendingExceptionsPage /> }],
      },
    ],
    { initialEntries: ["/excepciones"] },
  );
  render(<RouterProvider router={router} />);
}

function row(code) {
  return screen.getByText(new RegExp(`${code} ·`)).closest("tr");
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("PendingExceptionsPage (E7-08)", () => {
  it("muestra cada solicitud pendiente con su sección, alumno, cambio de nota, profesor y justificación", async () => {
    apiFetch.mockResolvedValue([SOFTWARE, DATABASES]);
    renderPage();

    const table = await screen.findByRole("table", { name: "Solicitudes de excepción pendientes de la facultad" });
    expect(apiFetch).toHaveBeenCalledWith(URL);
    expect(screen.getByText("2 solicitudes pendientes")).toBeTruthy();
    const [header, first, second] = within(table).getAllByRole("row");
    for (const column of ["Sección", "Alumno", "Evaluación", "Cambio", "Profesor", "Justificación"]) {
      expect(within(header).getByRole("columnheader", { name: column })).toBeTruthy();
    }
    for (const text of [
      "ICC4204 · sección 2",
      "Ingeniería de Software · período 2026-10",
      "Ana Pérez",
      "ana@prueba.cl",
      "Control 1",
      "5,0",
      "6,5",
      "Pablo Muñoz",
      "Pedida el 01-11-2026",
      "Hubo un error al digitar la nota.",
    ]) {
      expect(first.textContent).toContain(text);
    }
    expect(first.textContent).not.toContain("Sección desactivada");
    expect(first.textContent).not.toContain("Ya no está inscrito");
    for (const text of ["ICC2304 · sección 1", "Bruno Soto", "Examen", "3,5", "4,0", "Carla Rojas"]) {
      expect(second.textContent).toContain(text);
    }
  });

  it("busca por curso, alumno o profesor", async () => {
    apiFetch.mockResolvedValue([SOFTWARE, DATABASES]);
    renderPage();
    await screen.findByText(/ICC4204 ·/);
    const search = screen.getByRole("searchbox");

    fireEvent.change(search, { target: { value: "bases" } });
    expect(screen.queryByText(/ICC4204 ·/)).toBeNull();
    expect(screen.getByText(/ICC2304 ·/)).toBeTruthy();

    fireEvent.change(search, { target: { value: "ana pérez" } });
    expect(screen.getByText(/ICC4204 ·/)).toBeTruthy();
    expect(screen.queryByText(/ICC2304 ·/)).toBeNull();

    fireEvent.change(search, { target: { value: "carla" } });
    expect(screen.getByText(/ICC2304 ·/)).toBeTruthy();

    fireEvent.change(search, { target: { value: "química" } });
    expect(screen.getByText("Ninguna solicitud coincide con la búsqueda.")).toBeTruthy();
    expect(screen.getByText("2 solicitudes pendientes")).toBeTruthy();
  });

  it("marca la solicitud de una sección desactivada", async () => {
    apiFetch.mockResolvedValue([{ ...SOFTWARE, section: { ...SOFTWARE.section, is_active: false } }]);
    renderPage();

    await screen.findByText(/ICC4204 ·/);
    expect(
      within(row("ICC4204")).getByText("Sección desactivada: no se puede resolver mientras lo esté"),
    ).toBeTruthy();
    expect(screen.getByText("1 solicitud pendiente")).toBeTruthy();
  });

  it("marca la solicitud de un alumno que ya no está inscrito", async () => {
    apiFetch.mockResolvedValue([{ ...SOFTWARE, enrollment_active: false }, DATABASES]);
    renderPage();

    await screen.findByText(/ICC4204 ·/);
    expect(within(row("ICC4204")).getByText("Ya no está inscrito")).toBeTruthy();
    expect(within(row("ICC2304")).queryByText("Ya no está inscrito")).toBeNull();
    expect(screen.getByText("2 solicitudes pendientes")).toBeTruthy();
  });

  it("avisa si la facultad no tiene solicitudes pendientes", async () => {
    apiFetch.mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText("Tu facultad no tiene solicitudes de excepción pendientes.")).toBeTruthy();
    expect(screen.getByText("0 solicitudes pendientes")).toBeTruthy();
  });

  it("muestra el aviso de la API si la facultad está desactivada", async () => {
    apiFetch.mockRejectedValue(Object.assign(new Error("403"), { status: 403, data: { detail: "Tu facultad está desactivada." } }));
    renderPage();

    expect(await screen.findByText("Tu facultad está desactivada.")).toBeTruthy();
  });

  it("muestra el error y permite reintentar", async () => {
    apiFetch.mockRejectedValueOnce(new Error("500")).mockResolvedValue([SOFTWARE]);
    renderPage();

    expect(await screen.findByText("No se pudieron cargar las solicitudes.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Reintentar/ }));
    expect(await screen.findByText(/ICC4204 ·/)).toBeTruthy();
  });
});
