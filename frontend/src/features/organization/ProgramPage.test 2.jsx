import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import ProgramPage from "./ProgramPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function session(roles) {
  return { authenticated: true, user: { email: "decano@prueba.cl", roles } };
}

function renderPage(roles) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session: session(roles) }} />,
        children: [{ path: "/facultades/:id/carreras/:programId", element: <ProgramPage /> }],
      },
    ],
    { initialEntries: ["/facultades/7/carreras/3"] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ProgramPage (E1-17)", () => {
  it("muestra los datos de la carrera, con el breadcrumb hacia la facultad para el Admin de Universidad", async () => {
    apiFetch.mockResolvedValueOnce({
      id: 3,
      name: "Ingeniería Civil",
      is_active: true,
      faculty: { id: 7, name: "Facultad de Ingeniería", is_active: true },
    });

    renderPage(["university_admin"]);

    expect(await screen.findByRole("heading", { name: "Ingeniería Civil" })).toBeTruthy();
    expect(screen.getByText("Facultad de Ingeniería")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/programs/3/");
  });

  it("muestra el breadcrumb hacia mi-facultad para el Admin de Facultad", async () => {
    apiFetch.mockResolvedValueOnce({
      id: 3,
      name: "Ingeniería Civil",
      is_active: true,
      faculty: { id: 7, name: "Facultad de Ingeniería", is_active: true },
    });

    renderPage(["faculty_admin"]);

    expect(await screen.findByRole("heading", { name: "Ingeniería Civil" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Mi facultad" }).getAttribute("href")).toBe("/mi-facultad");
    expect(screen.queryByText("Facultad de Ingeniería")).toBeNull();
  });

  it("ofrece registrar un administrador solo si la carrera y su facultad están activas", async () => {
    apiFetch.mockResolvedValueOnce({
      id: 3,
      name: "Ingeniería Civil",
      is_active: true,
      faculty: { id: 7, name: "Facultad de Ingeniería", is_active: true },
    });

    renderPage(["faculty_admin"]);

    expect(await screen.findByRole("link", { name: "Registrar administrador" })).toBeTruthy();
  });

  it("oculta el registro de administradores si la facultad está desactivada", async () => {
    apiFetch.mockResolvedValueOnce({
      id: 3,
      name: "Ingeniería Civil",
      is_active: true,
      faculty: { id: 7, name: "Facultad de Ingeniería", is_active: false },
    });

    renderPage(["university_admin"]);

    expect(await screen.findByRole("heading", { name: "Ingeniería Civil" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Registrar administrador" })).toBeNull();
  });

  it("informa si la carrera no existe", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404 }));

    renderPage(["faculty_admin"]);

    expect(await screen.findByText("La carrera no existe.")).toBeTruthy();
  });
});
