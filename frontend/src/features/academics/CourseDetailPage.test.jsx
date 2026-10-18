import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import CourseDetailPage from "./CourseDetailPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const COURSE = {
  id: 12,
  code: "ICC4204",
  name: "Ingeniería de Software",
  is_active: true,
  program: { id: 3, name: "Ingeniería Civil" },
  faculty: { id: 7, name: "Facultad de Ingeniería" },
  university: { id: 1, name: "Universidad de Prueba" },
};

function renderPage(entry = "/cursos/12") {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session: { authenticated: true, user: { email: "jefe@prueba.cl", roles: ["program_admin"] } } }} />,
        children: [{ path: "/cursos/:id", element: <CourseDetailPage /> }],
      },
    ],
    { initialEntries: [entry] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("CourseDetailPage (E2-05)", () => {
  it("muestra la sigla, el nombre, la carrera y la facultad del curso", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage();

    expect(await screen.findByRole("heading", { name: "ICC4204 · Ingeniería de Software" })).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/courses/12/");
    expect(screen.getByText("Sigla")).toBeTruthy();
    expect(screen.getByText("Ingeniería Civil")).toBeTruthy();
    expect(screen.getByText("Facultad de Ingeniería")).toBeTruthy();
    expect(screen.getByText("Activo")).toBeTruthy();
  });

  it("no muestra TODO al usuario en los datos que todavía no existen", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage();

    await screen.findByRole("heading", { name: "ICC4204 · Ingeniería de Software" });
    expect(screen.queryByText(/TODO/)).toBeNull();
  });

  it("muestra el aviso de éxito y el botón para crear otro al venir de crearlo", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage({ pathname: "/cursos/12", state: { created: true } });

    expect(await screen.findByText("Curso creado correctamente")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Crear otro curso" }).getAttribute("href")).toBe("/cursos/nuevo");
  });

  it("no muestra el aviso si se entra directo por la URL", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage();

    await screen.findByRole("heading", { name: "ICC4204 · Ingeniería de Software" });
    expect(screen.queryByText("Curso creado correctamente")).toBeNull();
    expect(screen.queryByRole("link", { name: "Crear otro curso" })).toBeNull();
  });

  it("muestra el estado desactivado", async () => {
    apiFetch.mockResolvedValueOnce({ ...COURSE, is_active: false });

    renderPage();

    expect(await screen.findByText("Desactivado")).toBeTruthy();
  });

  it("avisa si el curso no existe", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404, data: { detail: "El curso no existe." } }));

    renderPage();

    expect(await screen.findByText("El curso no existe.")).toBeTruthy();
  });
});
