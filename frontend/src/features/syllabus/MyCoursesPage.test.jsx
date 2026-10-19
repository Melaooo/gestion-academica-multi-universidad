import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import MyCoursesPage from "./MyCoursesPage";
import { renderE3, section } from "./testUtils";

const SOFTWARE = section({
  current_structure: { id: 4, reviewed_at: "2026-09-01T12:00:00-03:00" },
  open_structure: null,
});
const DATABASES = section({
  id: 8,
  course: { id: 5, code: "ICC2304", name: "Bases de Datos" },
  open_structure: { id: 9, status: "rejected" },
});

function renderPage(context) {
  return renderE3([{ path: "/mis-cursos", element: <MyCoursesPage /> }], "/mis-cursos", context);
}

function card(code) {
  return screen.getByText(new RegExp(code)).closest("a");
}

afterEach(cleanup);

describe("MyCoursesPage: profesor (E3-04, E3-10)", () => {
  it("muestra el estado del cronograma de cada curso", () => {
    renderPage({ sections: [SOFTWARE, DATABASES] });

    expect(within(card("ICC4204")).getByText("Activo")).toBeTruthy();
    expect(within(card("ICC4204")).getByText("Cronograma: Aprobado")).toBeTruthy();
    expect(within(card("ICC2304")).getByText("Por completar")).toBeTruthy();
    expect(within(card("ICC2304")).getByText("Cronograma: Rechazada")).toBeTruthy();
    expect(card("ICC4204").getAttribute("href")).toBe("/mis-cursos/7/cronograma");
    // Quien tiene otro rol además de Profesor vuelve al inicio por el breadcrumb.
    expect(screen.getByRole("link", { name: "Inicio" }).getAttribute("href")).toBe("/inicio");
  });

  it("avisa si no tiene secciones o si no se pudieron cargar", () => {
    renderPage({ sections: [] });
    expect(screen.getByText("No tienes secciones asignadas.")).toBeTruthy();
    cleanup();

    renderPage({ sections: null, sectionsError: "No se pudieron cargar tus cursos." });
    expect(screen.getByText("No se pudieron cargar tus cursos.")).toBeTruthy();
  });
});
