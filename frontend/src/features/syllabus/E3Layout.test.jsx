import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider, useOutletContext } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import AppShell from "../../components/AppShell";
import * as api from "./api";
import E3Layout from "./E3Layout";
import { apiError, section, session } from "./testUtils";

vi.mock("./api", () => ({ getMySections: vi.fn() }));

// Pantalla de prueba: muestra lo que E3Layout le entrega por contexto.
function Probe() {
  const { sections, sectionsError, reloadSections } = useOutletContext();
  return (
    <>
      <p>Secciones: {sections === null ? "cargando" : sections.length}</p>
      {sectionsError && <p>Error: {sectionsError}</p>}
      <button type="button" onClick={reloadSections}>
        Recargar
      </button>
    </>
  );
}

// `shell` envuelve el router en el marco real (AppShell), como hace App con sesión iniciada,
// para ver el panel que pide E3Layout.
function renderLayout(path, appSession, { shell = false } = {}) {
  const outlet = <Outlet context={{ session: appSession, setSession: vi.fn() }} />;
  const router = createMemoryRouter(
    [
      {
        element: shell ? <AppShell session={appSession} onLogout={vi.fn()}>{outlet}</AppShell> : outlet,
        children: [
          {
            element: <E3Layout />,
            children: [
              { path: "/mis-cursos", element: <Probe /> },
              { path: "/mis-cursos/:sectionId/syllabus", element: <Probe /> },
              { path: "/mis-cursos/:sectionId/cronograma", element: <Probe /> },
              { path: "/coordinacion/por-aprobar", element: <Probe /> },
            ],
          },
          { path: "/login", element: <p>Login</p> },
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

describe("E3Layout: secciones del profesor", () => {
  it("carga las secciones del profesor una vez y las entrega a las pantallas, con cómo recargarlas", async () => {
    api.getMySections.mockResolvedValue([section(), section({ id: 8 })]);

    renderLayout("/mis-cursos", session(["professor"]));

    expect(screen.getByText("Secciones: cargando")).toBeTruthy();
    expect(await screen.findByText("Secciones: 2")).toBeTruthy();
    expect(api.getMySections).toHaveBeenCalledTimes(1);

    api.getMySections.mockResolvedValue([section()]);
    fireEvent.click(screen.getByRole("button", { name: "Recargar" }));

    expect(await screen.findByText("Secciones: 1")).toBeTruthy();
    expect(api.getMySections).toHaveBeenCalledTimes(2);
  });

  it("entrega el detail del error si no se pudieron cargar, o un texto propio si no viene", async () => {
    api.getMySections.mockRejectedValueOnce(apiError(403, { detail: "No tienes permiso." }));

    renderLayout("/mis-cursos", session(["professor"]));

    expect(await screen.findByText("Error: No tienes permiso.")).toBeTruthy();

    api.getMySections.mockRejectedValueOnce(new Error("500"));
    fireEvent.click(screen.getByRole("button", { name: "Recargar" }));

    expect(await screen.findByText("Error: No se pudieron cargar tus cursos.")).toBeTruthy();
  });

  it("no carga secciones para quien no es profesor", () => {
    const admin = session(["program_admin"], "jefe@prueba.cl");

    renderLayout("/coordinacion/por-aprobar", admin);

    expect(screen.getByText("Secciones: cargando")).toBeTruthy();
    expect(api.getMySections).not.toHaveBeenCalled();
  });
});

describe("E3Layout: sesión", () => {
  it("sin sesión vuelve al login", () => {
    renderLayout("/mis-cursos", { authenticated: false });

    expect(screen.getByText("Login")).toBeTruthy();
    expect(api.getMySections).not.toHaveBeenCalled();
  });

  it("mientras App consulta la sesión no muestra nada ni carga secciones", () => {
    renderLayout("/mis-cursos", null);

    expect(screen.queryByText(/Secciones:/)).toBeNull();
    expect(screen.queryByText("Login")).toBeNull();
    expect(api.getMySections).not.toHaveBeenCalled();
  });
});

describe("E3Layout: panel del curso", () => {
  it("dentro de un curso, pide al marco el panel del curso con Cronograma y lo que todavía no existe desactivado", async () => {
    api.getMySections.mockResolvedValue([section()]);

    renderLayout("/mis-cursos/7/cronograma", session(["professor"]), { shell: true });

    const panel = await screen.findByRole("navigation", { name: "ICC4204 · Introducción a la Ingeniería de Software" });
    expect(within(panel).getByText("Curso 2026-20")).toBeTruthy();
    const schedule = within(panel).getByRole("link", { name: "Cronograma" });
    expect(schedule.className).toContain("is-active");
    expect(schedule.getAttribute("href")).toBe("/mis-cursos/7/cronograma");
    expect(within(panel).getByRole("link", { name: "Inicio" }).getAttribute("href")).toBe("/mis-cursos");
    expect(within(panel).queryByRole("link", { name: "Módulos" })).toBeNull();
    expect(within(panel).getByText("Módulos").getAttribute("aria-disabled")).toBe("true");
  });

  it("el profesor y el alumno entran al material desde el panel", async () => {
    api.getMySections.mockResolvedValue([section()]);

    renderLayout("/mis-cursos/7/cronograma", session(["professor"]), { shell: true });

    const panel = await screen.findByRole("navigation", { name: "ICC4204 · Introducción a la Ingeniería de Software" });
    expect(within(panel).getByRole("link", { name: "Material" }).getAttribute("href")).toBe("/mis-cursos/7/material");

    cleanup();
    renderLayout("/mis-cursos/7/cronograma", session(["student"], "alumno@prueba.cl"), { shell: true });

    const studentPanel = await screen.findByRole("navigation", { name: "ICC4204 · Introducción a la Ingeniería de Software" });
    expect(within(studentPanel).getByRole("link", { name: "Material" }).getAttribute("href")).toBe("/mis-cursos/7/material");
  });

  it("el profesor y el alumno entran a la asistencia desde el panel", async () => {
    api.getMySections.mockResolvedValue([section()]);

    renderLayout("/mis-cursos/7/cronograma", session(["professor"]), { shell: true });

    const panel = await screen.findByRole("navigation", { name: "ICC4204 · Introducción a la Ingeniería de Software" });
    expect(within(panel).getByRole("link", { name: "Asistencia" }).getAttribute("href")).toBe("/mis-cursos/7/asistencia");

    cleanup();
    renderLayout("/mis-cursos/7/cronograma", session(["student"], "alumno@prueba.cl"), { shell: true });

    const studentPanel = await screen.findByRole("navigation", { name: "ICC4204 · Introducción a la Ingeniería de Software" });
    expect(within(studentPanel).getByRole("link", { name: "Asistencia" }).getAttribute("href")).toBe("/mis-cursos/7/asistencia");
  });

  it("el profesor y el alumno entran a los anuncios desde el panel", async () => {
    api.getMySections.mockResolvedValue([section()]);

    renderLayout("/mis-cursos/7/cronograma", session(["professor"]), { shell: true });

    const panel = await screen.findByRole("navigation", { name: "ICC4204 · Introducción a la Ingeniería de Software" });
    expect(within(panel).getByRole("link", { name: "Anuncios" }).getAttribute("href")).toBe("/mis-cursos/7/anuncios");

    cleanup();
    renderLayout("/mis-cursos/7/cronograma", session(["student"], "alumno@prueba.cl"), { shell: true });

    const studentPanel = await screen.findByRole("navigation", { name: "ICC4204 · Introducción a la Ingeniería de Software" });
    expect(within(studentPanel).getByRole("link", { name: "Anuncios" }).getAttribute("href")).toBe("/mis-cursos/7/anuncios");
  });

  it("fuera de un curso deja el panel del marco", async () => {
    api.getMySections.mockResolvedValue([section()]);

    renderLayout("/mis-cursos", session(["professor"]), { shell: true });

    await screen.findByText("Secciones: 1");
    expect(screen.queryByRole("navigation", { name: /ICC4204/ })).toBeNull();
    expect(screen.getByRole("navigation", { name: "Mis cursos" })).toBeTruthy();
  });
});
