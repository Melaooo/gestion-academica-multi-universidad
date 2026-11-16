import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { installDialogMock } from "../academics/testUtils";
import PendingExceptionsPage from "./PendingExceptionsPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

installDialogMock();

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

const REJECT_URL = `${URL}40/reject/`;
const REASON = "La nota coincide con la pauta del control.";

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

function rejectButton(label) {
  return screen.getByRole("button", { name: `Rechazar la solicitud para la nota de ${label}` });
}

async function openReject() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Rechazar la solicitud para la nota de Control 1 de Ana Pérez" }),
  );
}

async function fillAndReject(reason = REASON) {
  await openReject();
  fireEvent.change(screen.getByLabelText("Motivo del rechazo"), { target: { value: reason } });
  fireEvent.click(screen.getByRole("button", { name: "Rechazar solicitud" }));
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

const APPROVE_URL = `${URL}40/approve/`;
const APPROVE_TITLE = "¿Aprobar la solicitud para la nota de Control 1 de Ana Pérez?";

function approveButton(label) {
  return screen.getByRole("button", { name: `Aprobar la solicitud para la nota de ${label}` });
}

// Abre el diálogo de confirmación de la solicitud de Ana y lo confirma.
async function confirmApproval() {
  fireEvent.click(
    await screen.findByRole("button", { name: "Aprobar la solicitud para la nota de Control 1 de Ana Pérez" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Sí, aprobar" }));
}

describe("PendingExceptionsPage (E7-09)", () => {
  it("ofrece aprobar cada solicitud, también la de un alumno que ya no está inscrito, salvo la de una sección desactivada", async () => {
    apiFetch.mockResolvedValue([
      { ...SOFTWARE, enrollment_active: false },
      { ...DATABASES, section: { ...DATABASES.section, is_active: false } },
    ]);
    renderPage();

    await screen.findByText(/ICC4204 ·/);
    expect(approveButton("Control 1 de Ana Pérez")).toBeTruthy();
    expect(within(row("ICC2304")).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("aprueba una solicitud tras confirmarlo y la saca de la lista", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE, DATABASES]);
    apiFetch.mockResolvedValueOnce({ ...SOFTWARE, status: "approved" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Aprobar la solicitud para la nota de Control 1 de Ana Pérez" }));

    const dialog = screen.getByRole("dialog", { name: APPROVE_TITLE });
    expect(
      within(dialog).getByText(
        "La nota oficial pasa de 5,0 a 6,5 en ICC4204 · sección 2. El cambio se aplica de inmediato.",
      ),
    ).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Sí, aprobar" }));

    const message = await screen.findByText(
      "Se aprobó la solicitud para la nota de Control 1 de Ana Pérez. La nota oficial pasó de 5,0 a 6,5.",
    );
    expect(message.closest("[aria-live]")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(APPROVE_URL, { method: "POST" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(/ICC4204 ·/)).toBeNull();
    expect(screen.getByText(/ICC2304 ·/)).toBeTruthy();
    expect(screen.getByText("1 solicitud pendiente")).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("region", { name: "Solicitudes pendientes" })),
    );
  });

  it("cancelar la confirmación no aprueba nada", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Aprobar la solicitud para la nota de Control 1 de Ana Pérez" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/ICC4204 ·/)).toBeTruthy();
    expect(screen.getByText("1 solicitud pendiente")).toBeTruthy();
  });

  it("si la solicitud ya fue resuelta, muestra el aviso de la API y recarga la lista", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE, DATABASES]);
    apiFetch.mockRejectedValueOnce(apiError(409, { detail: "Esta solicitud ya fue resuelta." }));
    apiFetch.mockResolvedValueOnce([DATABASES]);
    renderPage();
    await confirmApproval();

    const message = await screen.findByText("Esta solicitud ya fue resuelta.");
    expect(message.closest('[role="alert"]')).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(screen.queryByText(/ICC4204 ·/)).toBeNull());
    expect(screen.getByText("1 solicitud pendiente")).toBeTruthy();
    expect(apiFetch.mock.calls.slice(2)).toEqual([[URL]]);
  });

  it("muestra el error en el diálogo si no se puede aprobar, y la solicitud sigue en la lista", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE]);
    apiFetch.mockRejectedValueOnce(apiError(500, null));
    renderPage();
    await confirmApproval();

    const dialog = screen.getByRole("dialog", { name: APPROVE_TITLE });
    expect(await within(dialog).findByText("No se pudo aprobar la solicitud.")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Sí, aprobar" }).disabled).toBe(false);
    expect(within(screen.getByRole("table")).getByText(/ICC4204 ·/)).toBeTruthy();
    expect(screen.getByText("1 solicitud pendiente")).toBeTruthy();
  });

  it("muestra el aviso de la API si la facultad se desactivó mientras tanto", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE]);
    apiFetch.mockRejectedValueOnce(apiError(403, { detail: "Tu facultad está desactivada." }));
    renderPage();
    await confirmApproval();

    expect(await within(screen.getByRole("dialog")).findByText("Tu facultad está desactivada.")).toBeTruthy();
  });

  it("mientras se rechaza una solicitud no se puede aprobar otra", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE, DATABASES]);
    renderPage();
    await openReject();

    expect(approveButton("Control 1 de Ana Pérez").disabled).toBe(true);
    expect(approveButton("Examen de Bruno Soto").disabled).toBe(true);
  });
});

describe("PendingExceptionsPage (E7-10)", () => {
  it("ofrece rechazar cada solicitud, también la de un alumno que ya no está inscrito, salvo la de una sección desactivada", async () => {
    apiFetch.mockResolvedValue([
      { ...SOFTWARE, enrollment_active: false },
      { ...DATABASES, section: { ...DATABASES.section, is_active: false } },
    ]);
    renderPage();

    await screen.findByText(/ICC4204 ·/);
    expect(within(row("ICC4204")).getByText("Ya no está inscrito")).toBeTruthy();
    expect(rejectButton("Control 1 de Ana Pérez")).toBeTruthy();
    expect(within(row("ICC2304")).queryByRole("button")).toBeNull();
  });

  it("rechaza una solicitud con su motivo y la saca de la lista", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE, DATABASES]);
    apiFetch.mockResolvedValueOnce({ ...SOFTWARE, status: "rejected", rejection_reason: REASON });
    renderPage();
    await openReject();

    expect(
      screen.getByRole("heading", { name: "Rechazar la solicitud para la nota de Control 1 de Ana Pérez" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "ICC4204 · sección 2 · pide cambiar la nota de 5,0 a 6,5. Al rechazarla, la nota oficial no cambia.",
      ),
    ).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Motivo del rechazo")));
    expect(rejectButton("Examen de Bruno Soto").disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Motivo del rechazo"), { target: { value: `  ${REASON}  ` } });
    fireEvent.click(screen.getByRole("button", { name: "Rechazar solicitud" }));

    const message = await screen.findByText(/^Se rechazó la solicitud para la nota de Control 1 de Ana Pérez\./);
    expect(message.closest("[aria-live]")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(REJECT_URL, { method: "POST", body: { reason: REASON } });
    expect(screen.queryByLabelText("Motivo del rechazo")).toBeNull();
    expect(screen.queryByText(/ICC4204 ·/)).toBeNull();
    expect(screen.getByText(/ICC2304 ·/)).toBeTruthy();
    expect(screen.getByText("1 solicitud pendiente")).toBeTruthy();
    expect(rejectButton("Examen de Bruno Soto").disabled).toBe(false);
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("region", { name: "Solicitudes pendientes" })),
    );
  });

  it("exige el motivo antes de enviar", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE]);
    renderPage();
    await openReject();

    fireEvent.change(screen.getByLabelText("Motivo del rechazo"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Rechazar solicitud" }));

    expect(await screen.findByText("El motivo de rechazo es obligatorio.")).toBeTruthy();
    const reason = screen.getByLabelText("Motivo del rechazo");
    expect(reason.getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(reason));
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("muestra en el campo el error de la API y conserva lo escrito", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE]);
    apiFetch.mockRejectedValueOnce(apiError(400, { reason: ["El motivo de rechazo es obligatorio."] }));
    renderPage();
    await fillAndReject();

    expect(await screen.findByText("El motivo de rechazo es obligatorio.")).toBeTruthy();
    const reason = screen.getByLabelText("Motivo del rechazo");
    expect(reason.value).toBe(REASON);
    expect(reason.getAttribute("aria-invalid")).toBe("true");
    expect(within(screen.getByRole("table")).getByText(/ICC4204 ·/)).toBeTruthy();
  });

  it("si la solicitud ya fue resuelta, muestra el aviso de la API y recarga la lista", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE, DATABASES]);
    apiFetch.mockRejectedValueOnce(apiError(409, { detail: "Esta solicitud ya fue resuelta." }));
    apiFetch.mockResolvedValueOnce([DATABASES]);
    renderPage();
    await fillAndReject();

    const message = await screen.findByText("Esta solicitud ya fue resuelta.");
    expect(message.closest('[role="alert"]')).toBeTruthy();
    expect(screen.queryByLabelText("Motivo del rechazo")).toBeNull();
    await waitFor(() => expect(screen.queryByText(/ICC4204 ·/)).toBeNull());
    expect(screen.getByText("1 solicitud pendiente")).toBeTruthy();
    expect(apiFetch.mock.calls.slice(2)).toEqual([[URL]]);
  });

  it("muestra el aviso de la API si la facultad se desactivó mientras tanto", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE]);
    apiFetch.mockRejectedValueOnce(apiError(403, { detail: "Tu facultad está desactivada." }));
    renderPage();
    await fillAndReject();

    expect(await screen.findByText("Tu facultad está desactivada.")).toBeTruthy();
    expect(screen.getByLabelText("Motivo del rechazo").value).toBe(REASON);
  });

  it("muestra el error si no se puede rechazar y conserva lo escrito", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE]);
    apiFetch.mockRejectedValueOnce(apiError(500, null));
    renderPage();
    await fillAndReject();

    expect(await screen.findByText("No se pudo rechazar la solicitud.")).toBeTruthy();
    expect(screen.getByLabelText("Motivo del rechazo").value).toBe(REASON);
    expect(screen.getByRole("button", { name: "Rechazar solicitud" }).disabled).toBe(false);
    expect(within(screen.getByRole("table")).getByText(/ICC4204 ·/)).toBeTruthy();
  });

  it("cancelar cierra el formulario sin rechazar y devuelve el foco al botón de la solicitud", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE]);
    renderPage();
    await openReject();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByLabelText("Motivo del rechazo")).toBeNull();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(document.activeElement).toBe(rejectButton("Control 1 de Ana Pérez")));
  });
});

describe("PendingExceptionsPage: casos de borde", () => {
  it("si la solicitud ya no se puede rechazar y la API no dice por qué, lo avisa igual", async () => {
    apiFetch.mockResolvedValueOnce([SOFTWARE]);
    apiFetch.mockRejectedValueOnce(apiError(404));
    apiFetch.mockResolvedValueOnce([]);
    renderPage();
    await fillAndReject();

    const message = await screen.findByText("No se pudo rechazar la solicitud.");
    expect(message.closest('[role="alert"]')).toBeTruthy();
  });
});
