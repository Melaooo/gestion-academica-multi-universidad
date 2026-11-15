import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import MySupportSectionsPage from "./MySupportSectionsPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function section(fields) {
  return {
    id: 5,
    number: 2,
    is_active: true,
    student_count: 31,
    course: { id: 1, code: "ICC4204", name: "Ingeniería de Software" },
    period: { id: 1, code: "2026-20" },
    program: { id: 3, name: "Ingeniería Civil" },
    faculty: { id: 7, name: "Facultad de Ingeniería" },
    university: { id: 1, name: "Universidad de Prueba" },
    roles: ["teaching_assistant"],
    professor: { id: 9, email: "profe@prueba.cl", full_name: "Pedro Profe" },
    ...fields,
  };
}

function renderPage() {
  const session = { authenticated: true, user: { email: "ayudante@prueba.cl", roles: ["teaching_assistant"] } };
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [{ path: "/secciones-de-apoyo", element: <MySupportSectionsPage /> }],
      },
    ],
    { initialEntries: ["/secciones-de-apoyo"] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("MySupportSectionsPage (E2-18)", () => {
  it("lista las secciones de apoyo con su profesor y el rol del usuario", async () => {
    apiFetch.mockResolvedValueOnce([section()]);

    renderPage();

    const card = (await screen.findByRole("heading", { name: "ICC4204 · Ingeniería de Software" })).closest("article");
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/my-support-sections/");
    for (const text of ["2026-20", "Ingeniería Civil", "Pedro Profe"]) {
      expect(card.textContent).toContain(text);
    }
    expect(within(card).getByText("Ayudante")).toBeTruthy();
    expect(within(card).getByText("Activa")).toBeTruthy();
    expect(within(card).getByRole("link", { name: "Notas de ICC4204 · sección 2" }).getAttribute("href")).toBe(
      "/secciones-de-apoyo/5/notas",
    );
  });

  it("muestra ambos roles cuando cumple los dos en la misma sección", async () => {
    apiFetch.mockResolvedValueOnce([section({ roles: ["grader", "teaching_assistant"] })]);

    renderPage();

    const card = (await screen.findByRole("heading", { name: "ICC4204 · Ingeniería de Software" })).closest("article");
    expect(within(card).getByText("Corrector")).toBeTruthy();
    expect(within(card).getByText("Ayudante")).toBeTruthy();
  });

  it("entra al material de las secciones donde es ayudante, no donde es solo corrector", async () => {
    apiFetch.mockResolvedValueOnce([section(), section({ id: 6, number: 3, roles: ["grader"] })]);

    renderPage();

    const link = await screen.findByRole("link", { name: "Material de ICC4204 · sección 2" });
    expect(link.getAttribute("href")).toBe("/secciones-de-apoyo/5/material");
    expect(screen.queryByRole("link", { name: "Material de ICC4204 · sección 3" })).toBeNull();
  });

  it("avisa cuando todavía no lo asignan a ninguna sección", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderPage();

    expect(await screen.findByText("Todavía no te asignan a ninguna sección.")).toBeTruthy();
  });

  it("muestra el error cuando no se pueden cargar", async () => {
    apiFetch.mockRejectedValueOnce(new Error("falló"));

    renderPage();

    expect(await screen.findByText("No se pudieron cargar tus secciones de apoyo.")).toBeTruthy();
  });
});
