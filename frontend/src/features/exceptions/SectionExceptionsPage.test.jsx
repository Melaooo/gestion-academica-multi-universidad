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

const PROFESSOR = { id: 9, email: "profe@prueba.cl", full_name: "Pablo Muñoz" };
const FACULTY_ADMIN = { id: 8, email: "decana@prueba.cl", full_name: "Delia Fuentes" };

function sheet({ section = {}, grades = [ANA, BRUNO, CARLA] } = {}) {
  return { section: { ...SECTION, ...section }, scale: { min: "1.0", max: "7.0" }, grades };
}

// Una solicitud para `grade` como la manda la API, pendiente salvo que `fields` diga otra cosa.
// 01:30 UTC del 2 de noviembre es todavía el 1 de noviembre en Chile.
function exceptionRequest(id, grade, fields = {}) {
  return {
    id,
    grade: { id: grade.id, evaluation: grade.evaluation, enrollment: grade.enrollment, student: grade.student },
    previous_value: grade.value,
    proposed_value: "4.0",
    justification: "Hubo un error al digitar la nota.",
    status: "pending",
    rejection_reason: "",
    requested_by: PROFESSOR,
    requested_at: "2026-11-02T01:30:00Z",
    reviewed_by: null,
    reviewed_at: null,
    ...fields,
  };
}

function resolved(id, grade, fields) {
  return exceptionRequest(id, grade, { reviewed_by: FACULTY_ADMIN, reviewed_at: "2026-11-03T15:00:00-03:00", ...fields });
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

// La página pide juntas las notas y las solicitudes, en ese orden.
function mockLoad(grades = sheet(), requests = []) {
  apiFetch.mockResolvedValueOnce(grades).mockResolvedValueOnce(requests);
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

function requestsTable() {
  return screen.getByRole("table", { name: "Solicitudes de excepción de la sección" });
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
    mockLoad();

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
    mockLoad();
    apiFetch.mockResolvedValueOnce(exceptionRequest(41, ANA, { proposed_value: "6.5" }));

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
    mockLoad();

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
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("muestra en su campo el error de la API y conserva lo escrito", async () => {
    mockLoad();
    apiFetch.mockRejectedValueOnce(apiError(400, { proposed_value: ["La nota propuesta debe ser distinta de la nota actual."] }));

    renderPage();
    await fillAndSend();

    expect(await screen.findByText("La nota propuesta debe ser distinta de la nota actual.")).toBeTruthy();
    const proposed = screen.getByLabelText("Nota propuesta");
    expect(proposed.value).toBe("6,5");
    expect(proposed.getAttribute("aria-invalid")).toBe("true");
  });

  it("avisa en el formulario si la nota ya no es de un alumno inscrito", async () => {
    mockLoad();
    apiFetch.mockRejectedValueOnce(apiError(400, { grade: ["La nota no existe."] }));

    renderPage();
    await fillAndSend();

    expect(await screen.findByText("La nota no existe.")).toBeTruthy();
    expect(screen.getByLabelText("Justificación").value).toBe("Hubo un error al digitar la nota.");
  });

  it("si la nota ya no admite la solicitud, muestra el aviso de la API y recarga las notas y las solicitudes", async () => {
    const pendingAna = { ...ANA, pending_request: { id: 50, proposed_value: "6.0" } };
    mockLoad();
    apiFetch.mockRejectedValueOnce(apiError(409, { detail: "Esta nota ya tiene una solicitud de excepción pendiente." }));
    mockLoad(sheet({ grades: [pendingAna, BRUNO, CARLA] }), [exceptionRequest(50, ANA, { proposed_value: "6.0" })]);

    renderPage();
    await fillAndSend();

    const message = await screen.findByText("Esta nota ya tiene una solicitud de excepción pendiente.");
    expect(message.closest('[role="alert"]')).toBeTruthy();
    expect(screen.queryByLabelText("Nota propuesta")).toBeNull();
    await waitFor(() => expect(within(table()).getAllByRole("row")[1].textContent).toContain("Propone 6,0"));
    expect(within(requestsTable()).getAllByRole("row")[1].textContent).toContain("Ana Pérez");
    expect(apiFetch.mock.calls.slice(3)).toEqual([[GRADES_URL], [REQUESTS_URL]]);
  });

  it("muestra el error si no se puede enviar y conserva lo escrito", async () => {
    mockLoad();
    apiFetch.mockRejectedValueOnce(apiError(500, null));

    renderPage();
    await fillAndSend();

    expect(await screen.findByText("No se pudo enviar la solicitud.")).toBeTruthy();
    expect(screen.getByLabelText("Nota propuesta").value).toBe("6,5");
    expect(screen.getByRole("button", { name: "Enviar solicitud" }).disabled).toBe(false);
  });

  it("cancelar cierra el formulario sin enviar y devuelve el foco al botón de la nota", async () => {
    mockLoad();

    renderPage();
    await openForm();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByLabelText("Nota propuesta")).toBeNull();
    expect(apiFetch).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(document.activeElement).toBe(requestButton("Control 1 de Ana Pérez")));
  });

  it("en una sección desactivada muestra las notas sin ofrecer pedir excepciones", async () => {
    mockLoad(sheet({ section: { is_active: false } }));

    renderPage();

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
    expect(within(table()).getByText("Ana Pérez")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Pedir una excepción/ })).toBeNull();
  });

  it("con el acta abierta muestra las notas y avisa que la excepción se pide después del cierre", async () => {
    mockLoad(sheet({ section: { record_closed: false } }));

    renderPage();

    expect(await screen.findByText("El acta de la sección está abierta.")).toBeTruthy();
    expect(screen.getByText(/las notas se cambian en «Evaluaciones»/)).toBeTruthy();
    expect(screen.queryByText("La sección está desactivada.")).toBeNull();
    expect(within(table()).getByText("Ana Pérez")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Pedir una excepción/ })).toBeNull();
  });

  it("avisa cuando la sección todavía no tiene notas oficiales", async () => {
    mockLoad(sheet({ grades: [] }));

    renderPage();

    expect(await screen.findByText("La sección todavía no tiene notas oficiales.")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Notas oficiales de la sección" })).toBeNull();
  });

  it("avisa que la sección no existe cuando no es del profesor", async () => {
    const notFound = apiError(404, { detail: "La sección no existe." });
    apiFetch.mockRejectedValueOnce(notFound).mockRejectedValueOnce(notFound);

    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("muestra un error si falla la carga y deja reintentar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(500, null)).mockResolvedValueOnce([]);
    mockLoad();

    renderPage();

    expect(await screen.findByText("No se pudieron cargar las notas y las solicitudes de la sección.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByText("ICC4204 · sección 2")).toBeTruthy();
  });
});

describe("SectionExceptionsPage (E7-07)", () => {
  it("muestra las solicitudes con su estado, cuándo y quién las pidió y resolvió, y el motivo de la rechazada", async () => {
    mockLoad(sheet(), [
      exceptionRequest(40, BRUNO),
      resolved(39, CARLA, { proposed_value: "7.0", status: "approved" }),
      resolved(38, ANA, { proposed_value: "6.0", status: "rejected", rejection_reason: "La nota está bien ingresada." }),
    ]);

    renderPage();

    const requests = await screen.findByRole("table", { name: "Solicitudes de excepción de la sección" });
    const [header, pending, approved, rejected] = within(requests).getAllByRole("row");
    expect(apiFetch).toHaveBeenCalledWith(REQUESTS_URL);
    expect(screen.getByText("3 solicitudes · 1 pendiente")).toBeTruthy();
    for (const column of ["Evaluación", "Alumno", "Cambio", "Justificación", "Pedida", "Estado"]) {
      expect(within(header).getByRole("columnheader", { name: column })).toBeTruthy();
    }
    for (const text of ["Control 1", "Bruno Soto", "3,5", "4,0", "Hubo un error al digitar la nota.", "01-11-2026", "Pablo Muñoz", "Pendiente"]) {
      expect(pending.textContent).toContain(text);
    }
    expect(pending.textContent).not.toContain("Resuelta");
    for (const text of ["Examen", "Carla Rojas", "6,8", "7,0", "Aprobada", "Resuelta el 03-11-2026 por Delia Fuentes"]) {
      expect(approved.textContent).toContain(text);
    }
    expect(approved.textContent).not.toContain("Motivo");
    for (const text of ["Ana Pérez", "Rechazada", "Motivo: La nota está bien ingresada.", "Resuelta el 03-11-2026 por Delia Fuentes"]) {
      expect(rejected.textContent).toContain(text);
    }
  });

  it("si quien la resolvió no tiene nombre, muestra su correo", async () => {
    mockLoad(sheet(), [
      resolved(38, ANA, {
        proposed_value: "6.0",
        status: "rejected",
        rejection_reason: "La nota está bien ingresada.",
        reviewed_by: { ...FACULTY_ADMIN, full_name: null },
      }),
    ]);

    renderPage();

    const requests = await screen.findByRole("table", { name: "Solicitudes de excepción de la sección" });
    const [, rejected] = within(requests).getAllByRole("row");
    expect(rejected.textContent).toContain("Resuelta el 03-11-2026 por decana@prueba.cl");
    expect(rejected.textContent).not.toContain("null");
  });

  it("una solicitud aplicada al reabrirse el acta dice cuándo se aplicó, sin quien la resolvió", async () => {
    mockLoad(sheet(), [
      exceptionRequest(42, ANA, { proposed_value: "6.0", status: "applied", reviewed_at: "2026-11-20T10:00:00-03:00" }),
    ]);

    renderPage();

    const requests = await screen.findByRole("table", { name: "Solicitudes de excepción de la sección" });
    const [, applied] = within(requests).getAllByRole("row");
    for (const text of ["Ana Pérez", "5,0", "6,0", "Aplicada", "Aplicada el 20-11-2026, al reabrirse el acta"]) {
      expect(applied.textContent).toContain(text);
    }
    expect(applied.textContent).not.toContain("Resuelta");
    expect(screen.getByText("1 solicitud")).toBeTruthy();
  });

  it("la solicitud recién enviada aparece primera, pendiente", async () => {
    mockLoad(sheet(), [exceptionRequest(40, BRUNO)]);
    apiFetch.mockResolvedValueOnce(exceptionRequest(41, ANA, { proposed_value: "6.5" }));

    renderPage();
    await fillAndSend();

    await screen.findByText(/^Se envió la solicitud/);
    const [, sent, previous] = within(requestsTable()).getAllByRole("row");
    for (const text of ["Ana Pérez", "5,0", "6,5", "Pendiente"]) {
      expect(sent.textContent).toContain(text);
    }
    expect(previous.textContent).toContain("Bruno Soto");
    expect(screen.getByText("2 solicitudes · 2 pendientes")).toBeTruthy();
  });

  it("en una sección desactivada se siguen consultando las solicitudes", async () => {
    mockLoad(sheet({ section: { is_active: false } }), [exceptionRequest(40, BRUNO)]);

    renderPage();

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
    expect(within(requestsTable()).getByText("Bruno Soto")).toBeTruthy();
  });

  it("avisa cuando la sección todavía no tiene solicitudes", async () => {
    mockLoad();

    renderPage();

    expect(await screen.findByText("Todavía no se han pedido excepciones en esta sección.")).toBeTruthy();
    expect(screen.getByText("0 solicitudes")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Solicitudes de excepción de la sección" })).toBeNull();
  });
});

describe("SectionExceptionsPage: casos de borde", () => {
  it("con una sola nota oficial la cuenta en singular", async () => {
    mockLoad(sheet({ grades: [ANA] }));

    renderPage();

    expect(await screen.findByText(/· 1 nota oficial$/)).toBeTruthy();
  });

  it("si la nota ya no admite la solicitud y la API no dice por qué, lo avisa igual", async () => {
    mockLoad();
    apiFetch.mockRejectedValueOnce(apiError(409));
    mockLoad();

    renderPage();
    await fillAndSend();

    const message = await screen.findByText("No se pudo enviar la solicitud.");
    expect(message.closest('[role="alert"]')).toBeTruthy();
    expect(screen.queryByLabelText("Nota propuesta")).toBeNull();
  });
});
