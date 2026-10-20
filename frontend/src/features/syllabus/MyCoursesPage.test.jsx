import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as api from "./api";
import MyCoursesPage from "./MyCoursesPage";
import { renderE3, section, session } from "./testUtils";

vi.mock("./api", () => ({ getMyCourses: vi.fn() }));

const SOFTWARE = section({
  current_structure: { id: 4, reviewed_at: "2026-09-01T12:00:00-03:00" },
  open_structure: null,
});
const DATABASES = section({
  id: 8,
  course: { id: 5, code: "ICC2304", name: "Bases de Datos" },
  open_structure: { id: 9, status: "rejected" },
});

function renderPage(context, options) {
  return renderE3([{ path: "/mis-cursos", element: <MyCoursesPage /> }], "/mis-cursos", context, options);
}

function card(code) {
  return screen.getByText(new RegExp(`${code} ·`), { selector: ".sga-syllabus-course__title" }).closest("a");
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("MyCoursesPage: profesor (E3-04, E3-10)", () => {
  it("muestra el estado del syllabus y del cronograma de cada curso, y avisa los que no tienen syllabus", async () => {
    api.getMyCourses.mockResolvedValue([
      { id: 2, code: "ICC4204", current_syllabus: { id: 1, reviewed_at: "2026-09-01T12:00:00-03:00" }, open_syllabus: null },
      { id: 5, code: "ICC2304", current_syllabus: null, open_syllabus: null },
    ]);

    renderPage({ sections: [SOFTWARE, DATABASES] }, { shell: true });

    expect(await screen.findByText("Tienes un curso nuevo asignado")).toBeTruthy();
    expect(screen.getByText("ICC2304 · Bases de Datos requiere que propongas el syllabus.")).toBeTruthy();
    expect(api.getMyCourses).toHaveBeenCalledTimes(1);
    expect(within(card("ICC4204")).getByText("Activo")).toBeTruthy();
    expect(within(card("ICC4204")).getByText("Syllabus: Aprobado")).toBeTruthy();
    expect(within(card("ICC4204")).getByText("Cronograma: Aprobado")).toBeTruthy();
    expect(within(card("ICC2304")).getByText("Nuevo")).toBeTruthy();
    expect(within(card("ICC2304")).getByText("Syllabus: Pendiente")).toBeTruthy();
    expect(within(card("ICC2304")).getByText("Cronograma: Rechazada")).toBeTruthy();
    expect(card("ICC4204").getAttribute("href")).toBe("/mis-cursos/7/syllabus");
    // La acción principal lleva a proponer el syllabus que falta.
    expect(screen.getByRole("link", { name: "Añadir syllabus" }).getAttribute("href")).toBe("/mis-cursos/8/syllabus");
    // Quien tiene otro rol además de Profesor vuelve al inicio por el breadcrumb.
    const breadcrumb = screen.getByRole("navigation", { name: "Ubicación" });
    expect(within(breadcrumb).getByRole("link", { name: "Inicio" }).getAttribute("href")).toBe("/inicio");
    expect(screen.getByRole("heading", { level: 1, name: "Mis cursos" })).toBeTruthy();
  });

  it("muestra el syllabus en revisión con su estado", async () => {
    api.getMyCourses.mockResolvedValue([{ id: 2, current_syllabus: null, open_syllabus: { id: 3, status: "in_review" } }]);

    renderPage({ sections: [SOFTWARE] });

    expect(await screen.findByText("Syllabus: En revisión")).toBeTruthy();
    expect(within(card("ICC4204")).getByText("Por completar")).toBeTruthy();
    expect(screen.queryByText(/nuevo asignado/)).toBeNull();
    // Nada que proponer: el syllabus está en revisión y el cronograma, aprobado.
    expect(screen.queryByRole("link", { name: "Añadir syllabus" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Ir al cronograma" })).toBeNull();
  });

  it("si todos los cursos tienen syllabus, la acción principal lleva al cronograma por completar", async () => {
    api.getMyCourses.mockResolvedValue([
      { id: 2, current_syllabus: { id: 1, reviewed_at: "2026-09-01T12:00:00-03:00" }, open_syllabus: null },
      { id: 5, current_syllabus: null, open_syllabus: { id: 3, status: "in_review" } },
    ]);

    renderPage({ sections: [SOFTWARE, DATABASES] });

    expect((await screen.findByRole("link", { name: "Ir al cronograma" })).getAttribute("href")).toBe("/mis-cursos/8/cronograma");
    expect(screen.queryByRole("link", { name: "Añadir syllabus" })).toBeNull();
  });

  it("avisa si no se pudo cargar el estado del syllabus, para no confundirlo con un curso sin syllabus", async () => {
    api.getMyCourses.mockRejectedValue(new Error("500"));

    renderPage({ sections: [SOFTWARE] });

    expect(await screen.findByText("No se pudo cargar el estado del syllabus de tus cursos.")).toBeTruthy();
    expect(within(card("ICC4204")).getByText("Syllabus: —")).toBeTruthy();
  });

  it("avisa si no tiene secciones o si no se pudieron cargar", () => {
    api.getMyCourses.mockResolvedValue([]);
    renderPage({ sections: [] });
    expect(screen.getByText("No tienes secciones asignadas.")).toBeTruthy();
    cleanup();

    renderPage({ sections: null, sectionsError: "No se pudieron cargar tus cursos." });
    expect(screen.getByText("No se pudieron cargar tus cursos.")).toBeTruthy();
  });
});

describe("MyCoursesPage: alumno (E3-13)", () => {
  const student = { session: session(["student"], "alumno@prueba.cl") };

  it("muestra si el syllabus y el cronograma vigentes ya están disponibles, sin avisos de propuestas", async () => {
    api.getMyCourses.mockResolvedValue([
      { id: 2, current_syllabus: { id: 1, reviewed_at: "2026-09-01T12:00:00-03:00" }, open_syllabus: null },
      { id: 5, current_syllabus: null, open_syllabus: null },
    ]);

    renderPage({ ...student, sections: [SOFTWARE, { ...DATABASES, open_structure: null }] });

    expect(await within(card("ICC4204")).findByText("Syllabus: Disponible")).toBeTruthy();
    expect(within(card("ICC4204")).getByText("Cronograma: Disponible")).toBeTruthy();
    expect(within(card("ICC4204")).getByText("Activo")).toBeTruthy();
    expect(within(card("ICC2304")).getByText("Syllabus: Pendiente")).toBeTruthy();
    expect(within(card("ICC2304")).getByText("Cronograma: Pendiente")).toBeTruthy();
    expect(within(card("ICC2304")).getByText("En preparación")).toBeTruthy();
    expect(screen.queryByText(/nuevo asignado/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Añadir syllabus" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Ir al cronograma" })).toBeNull();
  });

  it("avisa si no está inscrito en ningún curso", () => {
    api.getMyCourses.mockResolvedValue([]);
    renderPage({ ...student, sections: [] });

    expect(screen.getByText("No estás inscrito en ningún curso.")).toBeTruthy();
  });
});
