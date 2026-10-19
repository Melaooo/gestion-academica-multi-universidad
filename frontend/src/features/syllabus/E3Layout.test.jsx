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
              { path: "/mis-cursos/:sectionId/cronograma", element: <p>Pantalla</p> },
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
