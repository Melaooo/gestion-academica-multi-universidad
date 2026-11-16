import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import FacultyPage from "./FacultyPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const FACULTY = { id: 7, name: "Facultad de Ingeniería", is_active: true, university: { id: 1, name: "Universidad de Prueba" } };

// La ficha pide también las carreras y los administradores: aquí vienen vacíos.
function serve(faculty) {
  apiFetch.mockImplementation(async (url) => {
    if (url === "/api/organization/faculties/7/") {
      if (faculty instanceof Error) throw faculty;
      return faculty;
    }
    return [];
  });
}

function renderPage(roles = ["university_admin"], state) {
  const session = { authenticated: true, user: { email: "admin@prueba.cl", roles } };
  const router = createMemoryRouter(
    [{ element: <Outlet context={{ session }} />, children: [{ path: "/facultades/:id", element: <FacultyPage /> }] }],
    { initialEntries: [{ pathname: "/facultades/7", state }] },
  );
  return render(<RouterProvider router={router} />);
}

function apiError(status) {
  return Object.assign(new Error(String(status)), { status });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("FacultyPage (E1-13)", () => {
  it("muestra la facultad y ofrece editarla y registrar un administrador", async () => {
    serve(FACULTY);

    renderPage();

    expect(await screen.findByRole("link", { name: "Editar" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Editar" }).getAttribute("href")).toBe("/facultades/7/editar");
    expect(screen.getByRole("link", { name: "Registrar administrador" }).getAttribute("href")).toBe("/facultades/7/administradores/nuevo");
    // El título lo pone un efecto (usePageTitle), que puede correr un poco después de mostrar la ficha.
    await waitFor(() => expect(document.title).toBe("Facultad de Ingeniería · Berliné"));
  });

  it("al SuperAdmin también le ofrece gestionarla", async () => {
    serve(FACULTY);

    renderPage(["superadmin"]);

    expect(await screen.findByRole("link", { name: "Registrar administrador" })).toBeTruthy();
  });

  it("al Admin de Facultad le muestra la ficha sin acciones de gestión", async () => {
    serve(FACULTY);

    renderPage(["faculty_admin"]);

    await screen.findAllByText("Facultad de Ingeniería");
    expect(screen.queryByRole("link", { name: "Editar" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Registrar administrador" })).toBeNull();
  });

  it("una facultad desactivada no ofrece acciones y lo avisa", async () => {
    serve({ ...FACULTY, is_active: false });

    renderPage();

    expect(await screen.findByText("Facultad desactivada")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Editar" })).toBeNull();
  });

  it("muestra el mensaje con el que se llegó a la pantalla", async () => {
    serve(FACULTY);

    renderPage(["university_admin"], { message: "Carrera creada: Ingeniería Civil." });

    expect(await screen.findByText("Carrera creada: Ingeniería Civil.")).toBeTruthy();
  });

  it("avisa si la facultad no existe, sin ofrecer reintentar", async () => {
    serve(apiError(404));

    renderPage();

    expect(await screen.findByText("La facultad no existe.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("si no carga por otro error, lo dice y deja reintentar", async () => {
    serve(apiError(500));

    renderPage();
    expect(await screen.findByText("No se pudo cargar la facultad.")).toBeTruthy();

    serve(FACULTY);
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByRole("link", { name: "Editar" })).toBeTruthy();
  });
});
