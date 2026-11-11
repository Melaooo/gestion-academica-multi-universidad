import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import SectionExceptionsPage from "./SectionExceptionsPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const GRADES_URL = "/api/exceptions/my-sections/5/grades/";
const REQUESTS_URL = "/api/exceptions/my-sections/5/requests/";
const SECTION = {
  id: 5,
  number: 2,
  is_active: true,
  record_closed: true,
  course: { code: "ICC4204", name: "Ingeniería de Software" },
  period: { code: "2026-10" },
};

function officialGrade(id, evaluation, fullName, value, pendingRequest = null) {
  return {
    id,
    value,
    evaluation,
    enrollment: id + 10,
    student: { id: id + 100, email: `alumno${id}@prueba.cl`, full_name: fullName },
    pending_request: pendingRequest,
  };
}

const CONTROL = { id: 1, name: "Control 1" };
const ANA = officialGrade(1, CONTROL, "Ana Pérez", "5.0");
const BRUNO = officialGrade(2, CONTROL, "Bruno Soto", "3.5", { id: 40, proposed_value: "4.0" });
const CARLA = officialGrade(3, { id: 2, name: "Examen" }, "Carla Rojas", "6.8");

function sheet({ section = {}, grades = [ANA, BRUNO, CARLA] } = {}) {
  return { section: { ...SECTION, ...section }, scale: { min: "1.0", max: "7.0" }, grades };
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
        children: [{ path: "/mis-secciones/:sectionId/excepciones", element: <SectionExceptionsPage /> }],
      },
    ],
    { initialEntries: ["/mis-secciones/5/excepciones"] },
  );
  return render(<RouterProvider router={router} />);
}

function table() {
  return screen.getByRole("table", { name: "Notas oficiales de la sección" });
}

function requestButton(label) {
  return screen.getByRole("button", { name: `Pedir una excepción para la nota de ${label}` });
}

async function openForm() {
  fireEvent.click(await screen.findByRole("button", { name: "Pedir una excepción para la nota de Control 1 de Ana Pérez" }));
}

async function fillAndSend() {
  await openForm();
  fireEvent.change(screen.getByLabelText("Nota propuesta"), { target: { value: "6,5" } });
  fireEvent.change(screen.getByLabelText("Justificación"), { target: { value: "Hubo un error al digitar la nota." } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar solicitud" }));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("SectionExceptionsPage (E7-06)", () => {
  it("lista las notas oficiales con su evaluación, alumno y nota, y la solicitud pendiente de cada una", async () => {
    apiFetch.mockResolvedValueOnce(sheet());

    renderPage();

    expect(await screen.findByText("ICC4204 · sección 2")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(GRADES_URL);
    expect(screen.getByText("Ingeniería de Software · período 2026-10 · 3 notas oficiales")).toBeTruthy();
    const [header, ana, bruno] = within(table()).getAllByRole("row");
    for (const column of ["Evaluación", "Alumno", "Nota oficial", "Solicitud"]) {
      expect(within(header).getByRole("columnheader", { name: column })).toBeTruthy();
    }
    for (const text of ["Control 1", "Ana Pérez", "alumno1@prueba.cl", "5,0", "—"]) {
      expect(ana.textContent).toContain(text);
    }
    for (const text of ["Bruno Soto", "3,5", "Pendiente", "Propone 4,0"]) {
      expect(bruno.textContent).toContain(text);
    }
    expect(requestButton("Control 1 de Ana Pérez")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pedir una excepción para la nota de Control 1 de Bruno Soto" })).toBeNull();
    expect(screen.getByRole("link", { name: "Volver a mis secciones" }).getAttribute("href")).toBe("/mis-secciones");
  });

  it("pide una excepción con la nota propuesta y la justificación, y la fila queda pendiente", async () => {
    apiFetch.mockResolvedValueOnce(sheet()).mockResolvedValueOnce({ id: 41, proposed_value: "6.5", status: "pending" });

    renderPage();
    await openForm();

    expect(screen.getByRole("heading", { name: "Pedir una excepción para la nota de Control 1 de Ana Pérez" })).toBeTruthy();
    expect(screen.getByText("Nota oficial: 5,0. No cambia mientras la solicitud esté pendiente.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Nota propuesta")));
    expect(requestButton("Examen de Carla Rojas").disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Nota propuesta"), { target: { value: "6,5" } });
    fireEvent.change(screen.getByLabelText("Justificación"), { target: { value: "  Hubo un error al digitar la nota.  " } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar solicitud" }));

    const message = await screen.findByText(/^Se envió la solicitud para la nota de Control 1 de Ana Pérez\./);
    expect(message.closest("[aria-live]")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(REQUESTS_URL, {
      method: "POST",
      body: { grade: 1, proposed_value: 6.5, justification: "Hubo un error al digitar la nota." },
    });
    expect(screen.queryByLabelText("Nota propuesta")).toBeNull();
    expect(within(table()).getAllByRole("row")[1].textContent).toContain("Propone 6,5");
    expect(screen.queryByRole("button", { name: "Pedir una excepción para la nota de Control 1 de Ana Pérez" })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("region", { name: "Notas oficiales" })));
  });

  it("revisa la nota propuesta y la justificación antes de enviar", async () => {
    apiFetch.mockResolvedValueOnce(sheet());

    renderPage();
    await openForm();
    const send = screen.getByRole("button", { name: "Enviar solicitud" });

    fireEvent.click(send);
    expect(await screen.findByText("La nota propuesta es obligatoria.")).toBeTruthy();
    expect(screen.getByText("La justificación es obligatoria.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Nota propuesta")));

    fireEvent.change(screen.getByLabelText("Nota propuesta"), { target: { value: "7,5" } });
    fireEvent.click(send);
    expect(await screen.findByText("La nota debe estar entre 1,0 y 7,0, con un decimal.")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Nota propuesta"), { target: { value: "5" } });
    fireEvent.click(send);
    expect(await screen.findByText("La nota propuesta debe ser distinta de la nota actual.")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("muestra en su campo el error de la API y conserva lo escrito", async () => {
    apiFetch
      .mockResolvedValueOnce(sheet())
      .mockRejectedValueOnce(apiError(400, { proposed_value: ["La nota propuesta debe ser distinta de la nota actual."] }));

    renderPage();
    await fillAndSend();

    expect(await screen.findByText("La nota propuesta debe ser distinta de la nota actual.")).toBeTruthy();
    const proposed = screen.getByLabelText("Nota propuesta");
    expect(proposed.value).toBe("6,5");
    expect(proposed.getAttribute("aria-invalid")).toBe("true");
  });

  it("avisa en el formulario si la nota ya no es de un alumno inscrito", async () => {
    apiFetch.mockResolvedValueOnce(sheet()).mockRejectedValueOnce(apiError(400, { grade: ["La nota no existe."] }));

    renderPage();
    await fillAndSend();

    expect(await screen.findByText("La nota no existe.")).toBeTruthy();
    expect(screen.getByLabelText("Justificación").value).toBe("Hubo un error al digitar la nota.");
  });

  it("si la nota ya no admite la solicitud, muestra el aviso de la API y recarga la lista", async () => {
    const pendingAna = { ...ANA, pending_request: { id: 50, proposed_value: "6.0" } };
    apiFetch
      .mockResolvedValueOnce(sheet())
      .mockRejectedValueOnce(apiError(409, { detail: "Esta nota ya tiene una solicitud de excepción pendiente." }))
      .mockResolvedValueOnce(sheet({ grades: [pendingAna, BRUNO, CARLA] }));

    renderPage();
    await fillAndSend();

    const message = await screen.findByText("Esta nota ya tiene una solicitud de excepción pendiente.");
    expect(message.closest('[role="alert"]')).toBeTruthy();
    expect(screen.queryByLabelText("Nota propuesta")).toBeNull();
    await waitFor(() => expect(within(table()).getAllByRole("row")[1].textContent).toContain("Propone 6,0"));
    expect(apiFetch).toHaveBeenLastCalledWith(GRADES_URL);
    expect(apiFetch).toHaveBeenCalledTimes(3);
  });

  it("muestra el error si no se puede enviar y conserva lo escrito", async () => {
    apiFetch.mockResolvedValueOnce(sheet()).mockRejectedValueOnce(apiError(500, null));

    renderPage();
    await fillAndSend();

    expect(await screen.findByText("No se pudo enviar la solicitud.")).toBeTruthy();
    expect(screen.getByLabelText("Nota propuesta").value).toBe("6,5");
    expect(screen.getByRole("button", { name: "Enviar solicitud" }).disabled).toBe(false);
  });

  it("cancelar cierra el formulario sin enviar y devuelve el foco al botón de la nota", async () => {
    apiFetch.mockResolvedValueOnce(sheet());

    renderPage();
    await openForm();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByLabelText("Nota propuesta")).toBeNull();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(document.activeElement).toBe(requestButton("Control 1 de Ana Pérez")));
  });

  it("en una sección desactivada muestra las notas sin ofrecer pedir excepciones", async () => {
    apiFetch.mockResolvedValueOnce(sheet({ section: { is_active: false } }));

    renderPage();

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
    expect(within(table()).getByText("Ana Pérez")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Pedir una excepción/ })).toBeNull();
  });

  it("con el acta abierta muestra las notas y avisa que la excepción se pide después del cierre", async () => {
    apiFetch.mockResolvedValueOnce(sheet({ section: { record_closed: false } }));

    renderPage();

    expect(await screen.findByText("El acta de la sección está abierta.")).toBeTruthy();
    expect(screen.getByText(/las notas se cambian en «Evaluaciones»/)).toBeTruthy();
    expect(screen.queryByText("La sección está desactivada.")).toBeNull();
    expect(within(table()).getByText("Ana Pérez")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Pedir una excepción/ })).toBeNull();
  });

  it("avisa cuando la sección todavía no tiene notas oficiales", async () => {
    apiFetch.mockResolvedValueOnce(sheet({ grades: [] }));

    renderPage();

    expect(await screen.findByText("La sección todavía no tiene notas oficiales.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("avisa que la sección no existe cuando no es del profesor", async () => {
    apiFetch.mockRejectedValueOnce(apiError(404, { detail: "La sección no existe." }));

    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("muestra un error si falla la carga y deja reintentar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(500, null)).mockResolvedValueOnce(sheet());

    renderPage();

    expect(await screen.findByText("No se pudieron cargar las notas de la sección.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByText("ICC4204 · sección 2")).toBeTruthy();
  });
});
