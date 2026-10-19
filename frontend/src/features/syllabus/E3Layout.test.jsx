import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import * as api from "./api";
import E3Layout from "./E3Layout";
import { section, session } from "./testUtils";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));
vi.mock("./api", () => ({ getMySections: vi.fn() }));

function renderLayout(path, appSession, setSession = vi.fn()) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session: appSession, setSession }} />,
        children: [
          {
            element: <E3Layout />,
            children: [
              { path: "/mis-cursos", element: <p>Pantalla</p> },
              { path: "/mis-cursos/:sectionId/syllabus", element: <p>Pantalla</p> },
              { path: "/mis-cursos/:sectionId/cronograma", element: <p>Pantalla</p> },
              { path: "/coordinacion/por-aprobar", element: <p>Pantalla</p> },
              { path: "/cursos", element: <p>Pantalla</p> },
              { path: "/secciones", element: <p>Pantalla</p> },
            ],
          },
          { path: "/login", element: <p>Login</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return setSession;
}

function panel() {
  return screen.getAllByRole("navigation")[1];
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("E3Layout (marco del Figma)", () => {
  it("muestra la barra de íconos con Cursos activo y lo que no es de E3 desactivado", async () => {
    api.getMySections.mockResolvedValue([section()]);

    renderLayout("/mis-cursos", session(["professor"]));

    const rail = screen.getByRole("navigation", { name: "Secciones" });
    expect(within(rail).getByRole("link", { name: "Cursos" }).className).toContain("is-active");
    expect(within(rail).queryByRole("link", { name: "Calendario" })).toBeNull();
    // Panel no es parte de E3: no lleva a ninguna parte.
    expect(within(rail).queryByRole("link", { name: "Panel" })).toBeNull();
    expect(await within(panel()).findByText("Período 2026-20")).toBeTruthy();
    expect(within(panel()).getByRole("link", { name: "Todos los cursos" })).toBeTruthy();
  });

  it("dentro de un curso, el panel muestra el curso y sus secciones", async () => {
    api.getMySections.mockResolvedValue([section()]);

    renderLayout("/mis-cursos/7/cronograma", session(["professor"]));

    expect(await within(panel()).findByText("ICC4204 · Introducción a la Ingeniería de Software")).toBeTruthy();
    expect(within(panel()).getByRole("link", { name: "Cronograma" }).className).toContain("is-active");
    expect(within(panel()).queryByRole("link", { name: "Notas" })).toBeNull();
  });

  it("el panel del curso incluye el syllabus", async () => {
    api.getMySections.mockResolvedValue([section()]);

    renderLayout("/mis-cursos/7/syllabus", session(["professor"]));

    expect((await within(panel()).findByRole("link", { name: "Syllabus" })).className).toContain("is-active");
    expect(within(panel()).getByRole("link", { name: "Cronograma" }).getAttribute("href")).toBe("/mis-cursos/7/cronograma");
  });

  it("carga las secciones del alumno con la misma ruta que el profesor", async () => {
    api.getMySections.mockResolvedValue([section()]);

    renderLayout("/mis-cursos", session(["student"], "alumno@prueba.cl"));

    expect(await within(panel()).findByText("Período 2026-20")).toBeTruthy();
    expect(api.getMySections).toHaveBeenCalledTimes(1);
  });

  it("al Admin de Carrera le muestra la coordinación de su carrera", () => {
    const admin = session(["program_admin"], "jefe@prueba.cl");
    admin.user.program = { id: 1, name: "Ingeniería Civil", faculty_id: 1 };

    renderLayout("/coordinacion/por-aprobar", admin);

    expect(within(panel()).getByText("Ingeniería Civil")).toBeTruthy();
    expect(within(panel()).getByRole("link", { name: "Syllabus por aprobar" })).toBeTruthy();
    expect(api.getMySections).not.toHaveBeenCalled();
  });

  it("en Cursos, el Admin de Carrera ve el mismo marco con Cursos activo", () => {
    const admin = session(["program_admin"], "jefe@prueba.cl");
    admin.user.program = { id: 1, name: "Ingeniería Civil", faculty_id: 1 };

    renderLayout("/cursos", admin);

    expect(within(panel()).getByRole("link", { name: "Cursos" }).className).toContain("is-active");
    expect(within(panel()).getByRole("link", { name: "Syllabus por aprobar" })).toBeTruthy();
    const rail = screen.getByRole("navigation", { name: "Secciones" });
    expect(within(rail).getByRole("link", { name: "Cursos" }).getAttribute("href")).toBe("/cursos");
    expect(api.getMySections).not.toHaveBeenCalled();
  });

  it("en Secciones, el Admin de Carrera también ve el marco, con Secciones activo", () => {
    const admin = session(["program_admin"], "jefe@prueba.cl");
    admin.user.program = { id: 1, name: "Ingeniería Civil", faculty_id: 1 };

    renderLayout("/secciones", admin);

    expect(within(panel()).getByRole("link", { name: "Secciones" }).className).toContain("is-active");
    expect(api.getMySections).not.toHaveBeenCalled();
  });

  it("cierra la sesión desde la barra", async () => {
    api.getMySections.mockResolvedValue([]);
    apiFetch.mockResolvedValue(null);

    const setSession = renderLayout("/mis-cursos", session(["professor"]));
    fireEvent.click(screen.getByRole("button", { name: "Salir" }));

    await waitFor(() => expect(setSession).toHaveBeenCalledWith({ authenticated: false }));
    expect(apiFetch).toHaveBeenCalledWith("/api/accounts/logout/", { method: "POST" });
  });

  it("sin sesión vuelve al login", () => {
    renderLayout("/mis-cursos", { authenticated: false });

    expect(screen.getByText("Login")).toBeTruthy();
  });
});

