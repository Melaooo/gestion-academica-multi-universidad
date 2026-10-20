import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import CourseSchedulePage from "./CourseSchedulePage";
import { apiError, renderE3, section, session } from "./testUtils";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const URL = "/api/syllabus/structures/9/";
const SECTION = section({ open_structure: { id: 9, status: "draft" } });

function structure(fields) {
  return {
    id: 9,
    section: SECTION,
    status: "draft",
    rejection_reason: null,
    units: [{ order: 1, title: "Requisitos", description: "" }],
    schedule: [{ date: "2026-08-19", activity: "Historias de usuario", unit: 1 }],
    updated_at: "2026-10-16T10:05:00-03:00",
    submitted_at: null,
    submitted_by: null,
    reviewed_at: null,
    reviewed_by: null,
    ...fields,
  };
}

const ROUTES = [{ path: "/mis-cursos/:sectionId/cronograma", element: <CourseSchedulePage /> }];

// Por defecto, la sección 7 tiene abierta la propuesta 9.
function renderPage(context) {
  return renderE3(ROUTES, "/mis-cursos/7/cronograma", { sections: [SECTION], ...context });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("CourseSchedulePage: propuesta abierta del profesor (E3-04, E3-05, E3-06, E3-10, E3-11)", () => {
  it("carga la propuesta en el editor, con las fechas limitadas al período", async () => {
    apiFetch.mockResolvedValueOnce(structure());

    renderPage();

    expect((await screen.findByLabelText("Título de la unidad 1")).value).toBe("Requisitos");
    expect(apiFetch).toHaveBeenCalledWith(URL);
    const date = screen.getByLabelText("Fecha de la actividad 1");
    expect(date.value).toBe("2026-08-19");
    expect(date.min).toBe("2026-08-03");
    expect(date.max).toBe("2026-12-11");
    expect(screen.getByLabelText("Unidad de la actividad 1").selectedOptions[0].textContent).toBe("1. Requisitos");
    expect(screen.getByText("Borrador")).toBeTruthy();
    // Datos del curso arriba, solo para leer, y el paso al syllabus del curso.
    expect(screen.getByLabelText("Sigla").value).toBe("ICC4204");
    expect(screen.getByLabelText("Sigla").readOnly).toBe(true);
    expect(screen.getByLabelText("Período").value).toBe("2026-20");
    expect(screen.getByRole("link", { name: "Ver syllabus del curso" }).getAttribute("href")).toBe("/mis-cursos/7/syllabus");
  });

  it("guarda todas las unidades y todo el cronograma", async () => {
    apiFetch.mockResolvedValueOnce(structure()).mockImplementationOnce(async (url, { body }) =>
      structure({ units: body.units.map((u, i) => ({ ...u, order: i + 1 })), schedule: body.schedule }),
    );

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Agregar unidad" }));
    fireEvent.change(screen.getByLabelText("Título de la unidad 2"), { target: { value: "Diseño" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar actividad" }));
    fireEvent.change(screen.getByLabelText("Fecha de la actividad 2"), { target: { value: "2026-09-02" } });
    fireEvent.change(screen.getByLabelText("Actividad 2"), { target: { value: "Arquitectura" } });
    const unitSelect = screen.getByLabelText("Unidad de la actividad 2");
    fireEvent.change(unitSelect, { target: { value: within(unitSelect).getByRole("option", { name: "2. Diseño" }).value } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));

    expect(await screen.findByText("Borrador guardado.")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith(URL, {
      method: "PUT",
      body: {
        units: [
          { title: "Requisitos", description: "" },
          { title: "Diseño", description: "" },
        ],
        schedule: [
          { date: "2026-08-19", activity: "Historias de usuario", unit: 1 },
          { date: "2026-09-02", activity: "Arquitectura", unit: 2 },
        ],
      },
    });
  });

  it("muestra cada error del 400 junto a su fila", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockRejectedValueOnce(
        apiError(400, { schedule: { 0: { date: ["La fecha debe estar dentro del período: del 2026-08-03 al 2026-12-11."] } } }),
      );

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Guardar borrador" }));

    const message = await screen.findByText(/La fecha debe estar dentro del período/);
    const date = screen.getByLabelText("Fecha de la actividad 1");
    expect(message.closest("td").contains(date)).toBe(true);
    // El mensaje queda enlazado a su campo.
    expect(date.getAttribute("aria-invalid")).toBe("true");
    expect(date.getAttribute("aria-describedby")).toBe(message.id);
    expect(screen.getByLabelText("Actividad 1").getAttribute("aria-invalid")).toBeNull();
  });

  it("no pierde el foco al agregar, mover o quitar filas", async () => {
    apiFetch.mockResolvedValueOnce(
      structure({
        units: [
          { order: 1, title: "Requisitos", description: "" },
          { order: 2, title: "Diseño", description: "" },
        ],
      }),
    );

    renderPage();
    await screen.findByLabelText("Título de la unidad 1");
    expect(screen.getAllByRole("columnheader")[0].textContent).toBe("N.º");

    // Agregar una unidad enfoca su título.
    fireEvent.click(screen.getByRole("button", { name: "Agregar unidad" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Título de la unidad 3"));

    // Subir la unidad 2 hasta arriba: el botón «Subir» queda deshabilitado y el foco pasa a «Bajar».
    fireEvent.click(screen.getByRole("button", { name: "Subir la unidad 2" }));
    expect(screen.getByLabelText("Título de la unidad 1").value).toBe("Diseño");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Bajar la unidad 1" }));

    // Quitar la unidad 1 enfoca el «Quitar» de la que queda en su lugar.
    fireEvent.click(screen.getByRole("button", { name: "Quitar la unidad 1" }));
    expect(screen.getByLabelText("Título de la unidad 1").value).toBe("Requisitos");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Quitar la unidad 1" }));

    // Quitar la única actividad enfoca el título de la tabla.
    fireEvent.click(screen.getByRole("button", { name: "Quitar la actividad 1" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Actividades" }));
  });

  it("pide confirmación antes de salir con cambios sin guardar", async () => {
    apiFetch.mockResolvedValueOnce(structure());

    renderE3(
      [...ROUTES, { path: "/mis-cursos/:sectionId/syllabus", element: <p>Pantalla del syllabus</p> }],
      "/mis-cursos/7/cronograma",
      { sections: [SECTION] },
    );
    fireEvent.change(await screen.findByLabelText("Título de la unidad 1"), { target: { value: "Requisitos y alcance" } });

    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole("link", { name: "Ver syllabus del curso" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("¿Salir sin guardar?")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Seguir editando" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByLabelText("Título de la unidad 1").value).toBe("Requisitos y alcance");

    fireEvent.click(screen.getByRole("link", { name: "Ver syllabus del curso" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Salir sin guardar" }));
    expect(await screen.findByText("Pantalla del syllabus")).toBeTruthy();
  });

  it("guarda y envía a aprobación, y deja de mostrar el editor", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockResolvedValueOnce(structure())
      .mockResolvedValueOnce(structure({ status: "in_review", submitted_at: "2026-10-17T09:00:00-03:00", submitted_by: "profesor@prueba.cl" }));

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Enviar a aprobación" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, enviar" }));

    expect(await screen.findByText("Propuesta enviada a aprobación.")).toBeTruthy();
    expect(apiFetch).toHaveBeenNthCalledWith(2, URL, expect.objectContaining({ method: "PUT" }));
    expect(apiFetch).toHaveBeenNthCalledWith(3, "/api/syllabus/structures/9/submit/", { method: "POST" });
    expect(screen.getByText("En revisión")).toBeTruthy();
    expect(screen.getByText("Enviada el 17-10-2026 por profesor@prueba.cl")).toBeTruthy();
    expect(screen.queryByLabelText("Título de la unidad 1")).toBeNull();
    expect(screen.getByText("Requisitos")).toBeTruthy();
  });

  it("pide confirmación en la página y no envía si el profesor cancela", async () => {
    apiFetch.mockResolvedValueOnce(structure());

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Enviar a aprobación" }));

    expect(screen.getByRole("dialog").textContent).toMatch(/¿Enviar la propuesta a aprobación\?/);
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Enviar a aprobación" })).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("con un 409 muestra el detail y vuelve a cargar la propuesta", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockResolvedValueOnce(structure())
      .mockRejectedValueOnce(
        apiError(409, { detail: "Para enviarla, la propuesta necesita al menos una unidad y una fila en el cronograma." }),
      )
      .mockResolvedValueOnce(structure());

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Enviar a aprobación" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, enviar" }));

    expect(await screen.findByText(/necesita al menos una unidad/)).toBeTruthy();
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(4));
    expect(apiFetch).toHaveBeenLastCalledWith(URL);
  });

  it("destaca el motivo de una propuesta rechazada y deja corregirla", async () => {
    apiFetch.mockResolvedValueOnce(structure({ status: "rejected", rejection_reason: "Faltan las evaluaciones." }));

    renderPage();

    expect(await screen.findByText("Motivo del rechazo")).toBeTruthy();
    expect(screen.getByText("Faltan las evaluaciones.")).toBeTruthy();
    expect(screen.getByLabelText("Título de la unidad 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Enviar a aprobación" })).toBeTruthy();
  });

  it("muestra en solo lectura una propuesta en revisión, con el rechazo anterior", async () => {
    apiFetch.mockResolvedValueOnce(
      structure({
        status: "in_review",
        rejection_reason: "Faltan las evaluaciones.",
        reviewed_at: "2026-10-16T15:02:00-03:00",
        reviewed_by: "jefe@prueba.cl",
      }),
    );

    renderPage();

    expect(await screen.findByText(/No se puede editar hasta que la resuelva/)).toBeTruthy();
    expect(screen.getByText("Motivo del rechazo anterior")).toBeTruthy();
    expect(screen.queryByText(/por jefe@prueba.cl/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Guardar borrador" })).toBeNull();
    expect(screen.getByText("1. Requisitos")).toBeTruthy();
  });

  it("no deja editar en una sección desactivada", async () => {
    apiFetch.mockResolvedValueOnce(structure({ section: { ...SECTION, is_active: false } }));

    renderPage();

    expect(await screen.findByText(/La sección está desactivada/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Guardar borrador" })).toBeNull();
  });

  it("muestra el detail si la propuesta no existe", async () => {
    apiFetch.mockRejectedValueOnce(apiError(404, { detail: "La propuesta no existe." }));

    renderPage();

    expect(await screen.findByText("La propuesta no existe.")).toBeTruthy();
  });
});

describe("CourseSchedulePage: sin propuesta abierta", () => {
  it("avisa al profesor que envió la propuesta, para actualizar el estado del curso", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockResolvedValueOnce(structure())
      .mockResolvedValueOnce(structure({ status: "in_review" }));

    const { context } = renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Enviar a aprobación" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, enviar" }));

    await screen.findByText("Propuesta enviada a aprobación.");
    expect(context.reloadSections).toHaveBeenCalled();
  });

  it("muestra la versión vigente y deja proponer un cambio", async () => {
    apiFetch
      .mockResolvedValueOnce(
        structure({ status: "approved", reviewed_at: "2026-09-01T12:00:00-03:00", reviewed_by: "jefe@prueba.cl" }),
      )
      .mockResolvedValueOnce(structure());

    const { context } = renderPage({
      sections: [section({ current_structure: { id: 4, reviewed_at: "2026-09-01T12:00:00-03:00" } })],
    });

    expect(await screen.findByText("Aprobada el 01-09-2026 por jefe@prueba.cl")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/syllabus/sections/7/current-structure/");
    fireEvent.click(screen.getByRole("button", { name: "Proponer cambio" }));

    await waitFor(() => expect(context.reloadSections).toHaveBeenCalled());
    expect(apiFetch).toHaveBeenLastCalledWith("/api/syllabus/sections/7/structures/", { method: "POST" });
  });

  it("ofrece crear el cronograma si no hay nada, y muestra el detail si falla", async () => {
    apiFetch.mockRejectedValueOnce(apiError(409, { detail: "La sección está desactivada." }));

    renderPage({ sections: [section()] });
    fireEvent.click(screen.getByRole("button", { name: "Crear cronograma" }));

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
  });

  it("avisa si el curso no es del usuario", () => {
    renderPage({ sections: [section({ id: 99 })] });

    expect(screen.getByText("El curso no existe.")).toBeTruthy();
  });
});

describe("CourseSchedulePage: alumno (E3-13)", () => {
  const student = { session: session(["student"], "alumno@prueba.cl"), sections: [section()] };

  it("muestra solo la versión vigente, con la fecha de aprobación y sin quién la aprobó", async () => {
    // Al alumno la API no le manda submitted_by ni reviewed_by.
    const { rejection_reason, submitted_by, reviewed_by, ...vigente } = structure({
      status: "approved",
      reviewed_at: "2026-09-01T12:00:00-03:00",
    });
    apiFetch.mockResolvedValueOnce(vigente);

    renderPage(student);

    expect(await screen.findByText("Historias de usuario")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/syllabus/sections/7/current-structure/");
    expect(screen.getByText("Aprobada el 01-09-2026")).toBeTruthy();
    expect(screen.queryByText(/undefined/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Guardar borrador" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Proponer cambio" })).toBeNull();
  });

  it("avisa si todavía no hay cronograma aprobado", async () => {
    apiFetch.mockRejectedValueOnce(apiError(404, { detail: "La sección todavía no tiene una estructura aprobada." }));

    renderPage(student);

    expect(await screen.findByText("La sección todavía no tiene una estructura aprobada.")).toBeTruthy();
  });

  it("si falla la carga, deja reintentarla", async () => {
    apiFetch
      .mockRejectedValueOnce(apiError(500, { detail: "Error del servidor." }))
      .mockResolvedValueOnce(structure({ status: "approved", reviewed_at: "2026-09-01T12:00:00-03:00" }));

    renderPage(student);
    expect(await screen.findByText("Error del servidor.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByText("Historias de usuario")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });
});
