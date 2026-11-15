import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import AppShell, { usePageTitle, usePanel } from "./AppShell";
import { panelFor, railFor, roleFor } from "./navigation";

function session(roles, extra = {}) {
  return {
    authenticated: true,
    user: { email: "persona@prueba.cl", roles, university: { id: 1, name: "Universidad de Prueba" }, ...extra },
  };
}

function Screen({ title, breadcrumb, panel }) {
  usePageTitle(title, breadcrumb);
  usePanel(panel ?? null);
  return <p>Contenido de {title}</p>;
}

function renderShell(path, appSession, { onLogout = vi.fn(), screen: props = {} } = {}) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <AppShell session={appSession} onLogout={onLogout}>
            <Outlet />
          </AppShell>
        ),
        children: [{ path: "*", element: <Screen title="Pantalla" {...props} /> }],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  return onLogout;
}

const rail = () => screen.getByRole("navigation", { name: "Secciones" });

afterEach(cleanup);

describe("AppShell (marco del Figma)", () => {
  it("muestra el rail con Panel y Cursos activos según la ruta y el resto desactivado", () => {
    renderShell("/cursos", session(["program_admin"], { program: { id: 3, name: "Ingeniería Civil" } }));

    expect(within(rail()).getByRole("link", { name: "Cursos" }).className).toContain("is-active");
    expect(within(rail()).getByRole("link", { name: "Panel" }).className).not.toContain("is-active");
    // Cuenta lleva a cambiar la contraseña (E1-29); Calendario, Bandeja y Ayuda aún no existen.
    expect(within(rail()).getByRole("link", { name: "Cuenta" }).className).not.toContain("is-active");
    expect(within(rail()).getAllByTitle("Próximamente")).toHaveLength(3);
    expect(within(rail()).getByText("Calendario").closest(".sga-rail__item").className).toContain("is-disabled");
  });

  it("muestra el panel del rol con el ítem de la ruta activo", () => {
    renderShell("/facultades", session(["university_admin"]));

    const panel = screen.getByRole("navigation", { name: "Universidad de Prueba" });
    expect(within(panel).getByText("Universidad")).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "Facultades" }).className).toContain("is-active");
    expect(within(panel).getByRole("link", { name: "Usuarios" }).className).not.toContain("is-active");
    // Los reportes de rendimiento por facultad (E10-05) y por carrera (E10-06); Configuración aún no existe.
    expect(within(panel).getByRole("link", { name: "Rendimiento por facultad" }).className).not.toContain("is-active");
    expect(within(panel).getByRole("link", { name: "Rendimiento por carrera" }).className).not.toContain("is-active");
    expect(within(panel).getByText("Configuración").className).toContain("is-disabled");
  });

  it("marca activo solo el reporte de rendimiento que se está viendo", () => {
    renderShell("/reportes/carreras/3", session(["university_admin"]));

    const panel = screen.getByRole("navigation", { name: "Universidad de Prueba" });
    expect(within(panel).getByRole("link", { name: "Rendimiento por carrera" }).className).toContain("is-active");
    expect(within(panel).getByRole("link", { name: "Rendimiento por facultad" }).className).not.toContain("is-active");
  });

  it("pone el título y el breadcrumb de la pantalla en la topbar", () => {
    renderShell("/usuarios", session(["university_admin"]), {
      screen: { breadcrumb: [{ label: "Inicio", to: "/inicio" }, { label: "Pantalla" }] },
    });

    expect(screen.getByRole("heading", { level: 1, name: "Pantalla" })).toBeTruthy();
    const breadcrumb = screen.getByRole("navigation", { name: "Ubicación" });
    expect(within(breadcrumb).getByRole("link", { name: "Inicio" }).getAttribute("href")).toBe("/inicio");
    expect(document.title).toBe("Pantalla · Berliné");
  });

  it("deja que la pantalla reemplace el panel", () => {
    renderShell("/mis-cursos/7/cronograma", session(["professor"]), {
      screen: {
        panel: {
          eyebrow: "Curso 2026-20",
          title: "ICC4204 · Ingeniería de Software",
          items: [{ label: "Cronograma", to: "/mis-cursos/7/cronograma" }, { label: "Módulos", disabled: true }],
        },
      },
    });

    const panel = screen.getByRole("navigation", { name: "ICC4204 · Ingeniería de Software" });
    expect(within(panel).getByRole("link", { name: "Cronograma" }).className).toContain("is-active");
    expect(within(panel).getByText("Módulos").className).toContain("is-disabled");
    expect(screen.queryByRole("navigation", { name: "Mis cursos" })).toBeNull();
  });

  it("muestra a la persona y cierra la sesión desde el rail", () => {
    const onLogout = renderShell("/inicio", session(["professor"]));

    expect(screen.getAllByText("persona@prueba.cl").length).toBeGreaterThan(0);
    fireEvent.click(within(rail()).getByRole("button", { name: "Salir" }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("abre y cierra el menú de teléfono", () => {
    renderShell("/inicio", session(["professor"]));

    const toggle = screen.getByRole("button", { name: "Abrir menú" });
    fireEvent.click(toggle);
    expect(document.querySelector(".sga-shell").className).toContain("is-menu-open");
    fireEvent.click(screen.getByRole("button", { name: "Cerrar menú", expanded: true }));
    expect(document.querySelector(".sga-shell").className).not.toContain("is-menu-open");
  });
});

describe("navigation (rol, rail y panel por ruta)", () => {
  it("elige el rol según la ruta cuando la persona tiene varios", () => {
    const both = session(["program_admin", "professor"]);
    expect(roleFor(both, "/cursos")).toBe("program_admin");
    expect(roleFor(both, "/mis-cursos")).toBe("professor");
    expect(roleFor(both, "/inicio")).toBe("program_admin");
    expect(roleFor({ authenticated: false }, "/inicio")).toBeNull();
  });

  it("al SuperAdmin le muestra la administración de la plataforma", () => {
    const sa = session(["superadmin"]);
    expect(roleFor(sa, "/superadmin/universidades")).toBe("superadmin");
    expect(panelFor(sa, "/superadmin").items.map((item) => item.label)).toEqual([
      "Panel",
      "Universidades",
      "Facultades",
      "Rendimiento por facultad",
      "Rendimiento por carrera",
    ]);
    expect(railFor(sa, "/superadmin").find((item) => item.label === "Panel").to).toBe("/superadmin");
    // En los reportes de rendimiento sigue con su propio panel: la ruta es del Admin de Universidad,
    // pero el SuperAdmin entra con su rol.
    expect(roleFor(sa, "/reportes/rendimiento")).toBe("superadmin");
    expect(panelFor(sa, "/reportes/carreras").items.find((item) => item.label === "Rendimiento por carrera")).toEqual({
      label: "Rendimiento por carrera",
      to: "/reportes/carreras",
    });
  });

  it("al Admin de Facultad le muestra las excepciones de su facultad junto a las actas", () => {
    const dean = session(["faculty_admin"]);
    expect(roleFor(dean, "/excepciones")).toBe("faculty_admin");
    // Con otro rol además de Admin de Facultad, /excepciones sigue siendo de la facultad.
    expect(roleFor(session(["faculty_admin", "professor"]), "/excepciones")).toBe("faculty_admin");
    const labels = panelFor(dean, "/excepciones").items.map((item) => item.label);
    expect(labels.slice(labels.indexOf("Actas"), labels.indexOf("Actas") + 2)).toEqual(["Actas", "Excepciones"]);
    expect(panelFor(dean, "/excepciones").items.find((item) => item.label === "Excepciones")).toEqual({
      label: "Excepciones",
      to: "/excepciones",
    });
  });

  it("al alumno le muestra sus notas como parte de sus cursos", () => {
    const student = session(["student"]);
    expect(roleFor(student, "/mis-notas")).toBe("student");
    // Con otro rol además de Alumno, /mis-notas sigue siendo del alumno.
    expect(roleFor(session(["professor", "student"]), "/mis-notas")).toBe("student");
    const notas = panelFor(student, "/mis-notas").items.find((item) => item.label === "Notas");
    expect(notas).toEqual({ label: "Notas", to: "/mis-notas" });
  });

  it("al ayudante y al corrector les muestra sus secciones de apoyo", () => {
    const ta = session(["teaching_assistant"]);
    expect(railFor(ta, "/secciones-de-apoyo").find((item) => item.label === "Cursos")).toMatchObject({ to: "/secciones-de-apoyo", active: true });
    expect(panelFor(session(["grader"]), "/secciones-de-apoyo").eyebrow).toBe("Corrector");
  });
});
