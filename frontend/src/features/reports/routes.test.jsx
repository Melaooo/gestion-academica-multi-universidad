import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { TestLayout } from "../academics/testUtils";
import { reportsRoutes } from "./routes";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

// Las tres pantallas del reporte de notas del Admin de Facultad (E10-04).
const NOTES_PATHS = ["/reportes/notas", "/reportes/notas/cursos/7", "/reportes/notas/cursos/7/secciones/5"];
// Las dos pantallas del reporte de rendimiento por carrera del Admin de Universidad (E10-06).
const PROGRAM_PATHS = ["/reportes/carreras", "/reportes/carreras/3"];

function sessionOf(...roles) {
  return { authenticated: true, user: { email: "alguien@prueba.cl", roles } };
}

function renderAt(path, session) {
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session }} />,
        children: [
          ...reportsRoutes,
          { path: "inicio", element: <p>Pantalla de inicio</p> },
          { path: "login", element: <p>Pantalla de login</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("rutas del reporte de notas (E10-04)", () => {
  it("el Admin de Facultad entra al listado de cursos", async () => {
    // Sin períodos ni cursos.
    apiFetch.mockResolvedValue([]);

    renderAt("/reportes/notas", sessionOf("faculty_admin"));

    expect(await screen.findByText("No hay cursos disponibles para reportar.")).toBeTruthy();
  });

  it("el Admin de Facultad entra al reporte del curso y al de la sección", () => {
    apiFetch.mockReturnValue(new Promise(() => {}));

    renderAt("/reportes/notas/cursos/7", sessionOf("faculty_admin"));
    expect(screen.getByText("Cargando reporte de notas")).toBeTruthy();

    cleanup();
    renderAt("/reportes/notas/cursos/7/secciones/5", sessionOf("faculty_admin"));
    expect(screen.getByText("Cargando reporte de la sección")).toBeTruthy();
  });

  it.each(NOTES_PATHS)("el SuperAdmin no entra a %s: no administra ninguna facultad", (path) => {
    renderAt(path, sessionOf("superadmin"));

    expect(screen.getByText("Pantalla de inicio")).toBeTruthy();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it.each(NOTES_PATHS)("otro rol vuelve al inicio desde %s", (path) => {
    renderAt(path, sessionOf("professor"));

    expect(screen.getByText("Pantalla de inicio")).toBeTruthy();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it.each(NOTES_PATHS)("sin sesión, %s lleva al login", (path) => {
    renderAt(path, { authenticated: false });

    expect(screen.getByText("Pantalla de login")).toBeTruthy();
    expect(apiFetch).not.toHaveBeenCalled();
  });
});

describe("rutas del reporte de rendimiento por carrera (E10-06)", () => {
  it("el Admin de Universidad entra a las carreras y a los cursos de una carrera", () => {
    apiFetch.mockReturnValue(new Promise(() => {}));

    renderAt("/reportes/carreras", sessionOf("university_admin"));
    expect(screen.getByText("Cargando rendimiento por carrera")).toBeTruthy();

    cleanup();
    renderAt("/reportes/carreras/3", sessionOf("university_admin"));
    expect(screen.getByText("Cargando rendimiento por curso")).toBeTruthy();
  });

  it("el SuperAdmin entra a las carreras y a los cursos de una carrera, y elige la universidad", async () => {
    apiFetch.mockReturnValue(new Promise(() => {}));

    renderAt("/reportes/carreras", sessionOf("superadmin"));
    expect(apiFetch).toHaveBeenCalledWith("/api/institutions/universities/");

    cleanup();
    renderAt("/reportes/carreras/3", sessionOf("superadmin"));
    expect(screen.getByText("Cargando rendimiento por curso")).toBeTruthy();
  });

  it.each(PROGRAM_PATHS)("otro rol vuelve al inicio desde %s", (path) => {
    renderAt(path, sessionOf("faculty_admin"));

    expect(screen.getByText("Pantalla de inicio")).toBeTruthy();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it.each(PROGRAM_PATHS)("sin sesión, %s lleva al login", (path) => {
    renderAt(path, { authenticated: false });

    expect(screen.getByText("Pantalla de login")).toBeTruthy();
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
