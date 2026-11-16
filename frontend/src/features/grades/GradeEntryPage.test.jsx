import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import GradeEntryPage from "./GradeEntryPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const URL = "/api/grades/my-sections/5/evaluations/1/grades/";
const SECTION = {
  id: 5,
  number: 2,
  is_active: true,
  course: { code: "ICC4204", name: "Ingeniería de Software" },
  period: { code: "2026-20" },
};
const AYUDANTE = { id: 30, email: "ayudante@prueba.cl", full_name: "Antonia Ayudante" };
const PROFE = { id: 9, email: "profe@prueba.cl", full_name: "Pedro Profe" };

function student(enrollment, fullName, grade = null) {
  return {
    enrollment,
    student: { id: enrollment + 100, email: `alumno${enrollment}@prueba.cl`, full_name: fullName },
    grade,
  };
}

const ANA = student(11, "Ana Pérez", { id: 1, value: "6.0", status: "official", entered_by: PROFE });
const BRUNO = student(12, "Bruno Soto", { id: 2, value: "4.5", status: "pending", entered_by: AYUDANTE });
const CARLA = student(13, "Carla Rojas", { id: 3, value: "2.0", status: "rejected", entered_by: AYUDANTE });
const DIEGO = student(14, "Diego Lagos");

function sheet({ section = {}, students = [ANA, BRUNO, CARLA, DIEGO] } = {}) {
  return {
    section: { ...SECTION, ...section },
    evaluation: { id: 1, name: "Control 1" },
    scale: { min: "1.0", max: "7.0" },
    students,
  };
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
        children: [{ path: "/mis-secciones/:sectionId/evaluaciones/:evaluationId/notas", element: <GradeEntryPage /> }],
      },
    ],
    { initialEntries: ["/mis-secciones/5/evaluaciones/1/notas"] },
  );
  return render(<RouterProvider router={router} />);
}

function gradeInput(name) {
  return screen.getByRole("textbox", { name: `Nota de ${name}` });
}

function rowOf(name) {
  return screen.getByRole("rowheader", { name: new RegExp(name) }).closest("tr");
}

function save() {
  fireEvent.click(screen.getByRole("button", { name: "Guardar notas" }));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("GradeEntryPage (E6-06)", () => {
  it("muestra una fila por alumno con su nota actual y su estado", async () => {
    apiFetch.mockResolvedValueOnce(sheet());

    renderPage();

    expect(await screen.findByRole("heading", { name: "Control 1" })).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL);
    expect(screen.getByText(/ICC4204 · sección 2 · Ingeniería de Software · período 2026-20 · 4 alumnos/)).toBeTruthy();
    // La oficial va escrita en su campo, con coma; la pendiente y la rechazada no, para no
    // aprobarlas sin querer al guardar.
    expect(gradeInput("Ana Pérez").value).toBe("6,0");
    expect(gradeInput("Ana Pérez").getAttribute("inputmode")).toBe("decimal");
    expect(within(rowOf("Ana Pérez")).getByText("Oficial")).toBeTruthy();
    expect(gradeInput("Bruno Soto").value).toBe("");
    expect(rowOf("Bruno Soto").textContent).toContain("Pendiente");
    expect(rowOf("Bruno Soto").textContent).toContain("4,5 · ingresada por Antonia Ayudante");
    expect(rowOf("Carla Rojas").textContent).toContain("Rechazada");
    expect(rowOf("Diego Lagos").textContent).toContain("sin nota");
    expect(screen.getByText("Las notas que guardas quedan oficiales.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Notas pendientes" }).getAttribute("href")).toBe(
      "/mis-secciones/5/notas-pendientes",
    );
    expect(screen.getByRole("link", { name: "Volver a evaluaciones" }).getAttribute("href")).toBe(
      "/mis-secciones/5/evaluaciones",
    );
  });

  it("guarda solo las notas nuevas o cambiadas, con punto, y muestra lo guardado", async () => {
    const guardada = sheet({
      students: [
        ANA,
        student(12, "Bruno Soto", { id: 2, value: "5.5", status: "official", entered_by: PROFE }),
        CARLA,
        student(14, "Diego Lagos", { id: 4, value: "7.0", status: "official", entered_by: PROFE }),
      ],
    });
    apiFetch.mockResolvedValueOnce(sheet()).mockResolvedValueOnce(guardada);

    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Bruno Soto" }), { target: { value: "5,5" } });
    fireEvent.change(gradeInput("Diego Lagos"), { target: { value: "7" } });
    save();

    const message = await screen.findByText("Se guardaron 2 notas como oficiales.");
    // Ana no cambió y Carla quedó en blanco: no se envían.
    expect(apiFetch).toHaveBeenCalledWith(URL, {
      method: "PUT",
      body: {
        grades: [
          { enrollment: 12, value: 5.5 },
          { enrollment: 14, value: 7 },
        ],
      },
    });
    expect(gradeInput("Bruno Soto").value).toBe("5,5");
    expect(gradeInput("Diego Lagos").value).toBe("7,0");
    expect(within(rowOf("Bruno Soto")).getByText("Oficial")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(message.closest('[role="status"]')));
  });

  it("para cambiar una nota oficial pide el motivo en su fila y no envía nada sin él (E7-01)", async () => {
    apiFetch.mockResolvedValueOnce(sheet());
    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Ana Pérez" }), { target: { value: "6,5" } });
    save();

    expect(await within(rowOf("Ana Pérez")).findByText("Escribe el motivo: esta nota ya era oficial.")).toBeTruthy();
    expect(screen.getByText("Falta el motivo de 1 nota oficial: no se guardó ninguna.")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("envía el motivo en cada nota oficial que cambia y avisa que quedó en el historial (E7-01)", async () => {
    const ANA_2 = student(15, "Beatriz Ruiz", { id: 5, value: "3.0", status: "official", entered_by: PROFE });
    apiFetch.mockResolvedValueOnce(sheet({ students: [ANA, ANA_2, DIEGO] })).mockResolvedValueOnce(sheet());
    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Ana Pérez" }), { target: { value: "6,5" } });
    fireEvent.change(gradeInput("Beatriz Ruiz"), { target: { value: "3,5" } });
    fireEvent.change(gradeInput("Diego Lagos"), { target: { value: "4" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Motivo del cambio de Ana Pérez" }), {
      target: { value: "  Error al transcribir.  " },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Motivo del cambio de Beatriz Ruiz" }), {
      target: { value: "Recorrección de la pregunta 2." },
    });
    save();

    expect(
      await screen.findByText("Se guardaron 3 notas como oficiales. Las 2 notas modificadas quedaron en el historial con su motivo."),
    ).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL, {
      method: "PUT",
      body: {
        grades: [
          { enrollment: 11, value: 6.5, reason: "Error al transcribir." },
          { enrollment: 15, value: 3.5, reason: "Recorrección de la pregunta 2." },
          { enrollment: 14, value: 4 },
        ],
      },
    });
  });

  it("no envía el motivo de una nota oficial que no cambia", async () => {
    apiFetch.mockResolvedValueOnce(sheet()).mockResolvedValueOnce(sheet());
    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Motivo del cambio de Ana Pérez" }), {
      target: { value: "No cambia." },
    });
    fireEvent.change(gradeInput("Diego Lagos"), { target: { value: "4" } });
    save();

    expect(await screen.findByText("Se guardó 1 nota como oficial.")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith(URL, { method: "PUT", body: { grades: [{ enrollment: 14, value: 4 }] } });
  });

  it("muestra en la fila del alumno el motivo que rechaza la API", async () => {
    apiFetch
      .mockResolvedValueOnce(sheet())
      .mockRejectedValueOnce(
        apiError(400, { grades: { 0: { reason: ["Asegúrese de que este campo no tenga más de 500 caracteres."] } } }),
      );
    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Ana Pérez" }), { target: { value: "6,5" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Motivo del cambio de Ana Pérez" }), { target: { value: "x" } });
    save();

    expect(
      await within(rowOf("Ana Pérez")).findByText("Asegúrese de que este campo no tenga más de 500 caracteres."),
    ).toBeTruthy();
  });

  it("solo las filas con nota oficial tienen campo de motivo", async () => {
    apiFetch.mockResolvedValueOnce(sheet());
    renderPage();

    await screen.findByRole("textbox", { name: "Motivo del cambio de Ana Pérez" });
    expect(screen.queryByRole("textbox", { name: "Motivo del cambio de Bruno Soto" })).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Motivo del cambio de Diego Lagos" })).toBeNull();
  });

  it("sin notas oficiales no muestra la columna del motivo", async () => {
    apiFetch.mockResolvedValueOnce(sheet({ students: [BRUNO, DIEGO] }));
    renderPage();

    await screen.findByRole("textbox", { name: "Nota de Diego Lagos" });
    expect(screen.queryByText("Motivo del cambio")).toBeNull();
  });

  it("valida la escala antes de enviar y marca a cada alumno con su error", async () => {
    apiFetch.mockResolvedValueOnce(sheet());

    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Bruno Soto" }), { target: { value: "7,5" } });
    fireEvent.change(gradeInput("Diego Lagos"), { target: { value: "5.55" } });
    fireEvent.change(gradeInput("Carla Rojas"), { target: { value: "4" } });
    save();

    expect(await screen.findByText("Revisa 2 notas: no se guardó ninguna.")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    const bruno = gradeInput("Bruno Soto");
    expect(bruno.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(bruno.getAttribute("aria-describedby")).textContent).toBe(
      "La nota debe estar entre 1,0 y 7,0, con un decimal.",
    );
    expect(gradeInput("Diego Lagos").getAttribute("aria-invalid")).toBe("true");
    expect(gradeInput("Carla Rojas").getAttribute("aria-invalid")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(bruno));

    // Al corregirla, su error se va.
    fireEvent.change(bruno, { target: { value: "6.5" } });
    expect(bruno.getAttribute("aria-invalid")).toBeNull();
  });

  it("avisa si no hay nada nuevo que guardar", async () => {
    apiFetch.mockResolvedValueOnce(sheet());

    renderPage();

    await screen.findByRole("heading", { name: "Control 1" });
    save();

    expect(await screen.findByText("No hay notas nuevas ni cambios para guardar.")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("muestra el error de la API junto al alumno del índice enviado", async () => {
    apiFetch
      .mockResolvedValueOnce(sheet())
      .mockRejectedValueOnce(apiError(400, { grades: { 1: { value: ["La nota debe estar entre 1,0 y 7,0."] } } }));

    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Bruno Soto" }), { target: { value: "5" } });
    fireEvent.change(gradeInput("Diego Lagos"), { target: { value: "6" } });
    save();

    expect(await screen.findByText("La nota debe estar entre 1,0 y 7,0.")).toBeTruthy();
    // El índice 1 de la lista enviada es Diego, no Bruno (ni el segundo de la tabla).
    expect(gradeInput("Diego Lagos").getAttribute("aria-invalid")).toBe("true");
    expect(gradeInput("Bruno Soto").getAttribute("aria-invalid")).toBeNull();
    expect(screen.getByText("Revisa 1 nota: no se guardó ninguna.")).toBeTruthy();
    // Lo escrito se conserva para corregirlo.
    expect(gradeInput("Bruno Soto").value).toBe("5");
    await waitFor(() => expect(document.activeElement).toBe(gradeInput("Diego Lagos")));
  });

  it("muestra los errores generales de la API", async () => {
    apiFetch
      .mockResolvedValueOnce(sheet())
      .mockRejectedValueOnce(apiError(400, { grades: ["El alumno 14 no está inscrito en la sección."] }));

    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Diego Lagos" }), { target: { value: "6" } });
    save();

    const message = await screen.findByText("El alumno 14 no está inscrito en la sección.");
    expect(message.getAttribute("role")).toBe("alert");
  });

  it("si la sección se desactivó al guardar, muestra el aviso y la deja de solo lectura", async () => {
    apiFetch
      .mockResolvedValueOnce(sheet())
      .mockRejectedValueOnce(apiError(409, { detail: "La sección está desactivada." }))
      .mockResolvedValueOnce(sheet({ section: { is_active: false } }));

    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Diego Lagos" }), { target: { value: "6" } });
    save();

    expect(await screen.findByText("La sección está desactivada.", { selector: ".sga-form-error" })).toBeTruthy();
    await waitFor(() => expect(gradeInput("Diego Lagos").disabled).toBe(true));
    expect(screen.queryByRole("button", { name: "Guardar notas" })).toBeNull();
  });

  it("en una sección desactivada muestra las notas pero no deja cambiarlas", async () => {
    apiFetch.mockResolvedValueOnce(sheet({ section: { is_active: false } }));

    renderPage();

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
    expect(gradeInput("Ana Pérez").value).toBe("6,0");
    expect(gradeInput("Ana Pérez").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Guardar notas" })).toBeNull();
  });

  it("con el acta cerrada muestra las notas pero no deja cambiarlas (E7-05)", async () => {
    apiFetch.mockResolvedValueOnce(sheet({ section: { record_closed: true } }));

    renderPage();

    expect(await screen.findByText("El acta de la sección está cerrada.")).toBeTruthy();
    expect(gradeInput("Ana Pérez").value).toBe("6,0");
    expect(gradeInput("Ana Pérez").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Guardar notas" })).toBeNull();
  });

  it("avisa cuando la sección no tiene alumnos inscritos", async () => {
    apiFetch.mockResolvedValueOnce(sheet({ students: [] }));

    renderPage();

    expect(await screen.findByText("Esta sección todavía no tiene alumnos inscritos.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Guardar notas" })).toBeNull();
  });

  it("avisa que la evaluación no existe cuando no es del profesor", async () => {
    apiFetch.mockRejectedValueOnce(apiError(404, { detail: "La evaluación no existe." }));

    renderPage();

    expect(await screen.findByText("La evaluación no existe.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("muestra un error si falla la carga y deja reintentar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(500, null)).mockResolvedValueOnce(sheet());

    renderPage();

    expect(await screen.findByText("No se pudieron cargar las notas.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByRole("heading", { name: "Control 1" })).toBeTruthy();
  });
});

describe("GradeEntryPage: casos de borde", () => {
  it("con un solo alumno lo cuenta en singular, y una sola nota modificada también", async () => {
    apiFetch.mockResolvedValueOnce(sheet({ students: [ANA] })).mockResolvedValueOnce(sheet({ students: [ANA] }));
    renderPage();

    expect(await screen.findByText(/· 1 alumno$/)).toBeTruthy();
    fireEvent.change(gradeInput("Ana Pérez"), { target: { value: "6,5" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Motivo del cambio de Ana Pérez" }), { target: { value: "Error al transcribir." } });
    save();

    expect(await screen.findByText("Se guardó 1 nota como oficial. La nota modificada quedó en el historial con su motivo.")).toBeTruthy();
  });

  it("al escribir el motivo que faltaba se quita el error de esa fila", async () => {
    apiFetch.mockResolvedValueOnce(sheet());
    renderPage();
    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Ana Pérez" }), { target: { value: "6,5" } });
    save();
    expect(await screen.findByText("Escribe el motivo: esta nota ya era oficial.")).toBeTruthy();

    fireEvent.change(screen.getByRole("textbox", { name: "Motivo del cambio de Ana Pérez" }), { target: { value: "Error al transcribir." } });

    expect(screen.queryByText("Escribe el motivo: esta nota ya era oficial.")).toBeNull();
  });

  it("si el guardado falla sin motivo, lo dice en general", async () => {
    apiFetch.mockResolvedValueOnce(sheet()).mockRejectedValueOnce(apiError(500));
    renderPage();
    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Diego Lagos" }), { target: { value: "6" } });
    save();

    expect(await screen.findByText("No se pudieron guardar las notas.")).toBeTruthy();
  });

  it("si al recargar tras un 409 aparece un alumno nuevo, su campo parte vacío", async () => {
    const EMA = student(16, "Ema Díaz");
    apiFetch
      .mockResolvedValueOnce(sheet())
      .mockRejectedValueOnce(apiError(409, { detail: "La sección está desactivada." }))
      .mockResolvedValueOnce(sheet({ students: [ANA, BRUNO, CARLA, DIEGO, EMA] }));
    renderPage();
    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Diego Lagos" }), { target: { value: "6" } });
    save();

    await waitFor(() => expect(gradeInput("Ema Díaz").value).toBe(""));
  });
});
