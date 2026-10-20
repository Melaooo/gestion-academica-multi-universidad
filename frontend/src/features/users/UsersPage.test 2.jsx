import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import UsersPage from "./UsersPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function sessionOf({ roles = ["university_admin"], usesSupportRoles = true } = {}) {
  return {
    authenticated: true,
    user: {
      email: "admin@prueba.cl",
      roles,
      university: { id: 1, name: "Universidad de Prueba", uses_support_roles: usesSupportRoles },
    },
  };
}

const ANA = {
  id: 5,
  email: "ana@prueba.cl",
  full_name: "Ana Rojas",
  rut: "12345678-5",
  roles: ["professor", "teaching_assistant"],
  is_active: true,
};
const BETO = { id: 6, email: "beto@prueba.cl", full_name: "Beto Soto", rut: "11111111-1", roles: ["student"], is_active: false };

function renderPage(session = sessionOf(), state = undefined) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [
          { path: "/inicio", element: <p>Inicio</p> },
          { path: "/usuarios", element: <UsersPage /> },
        ],
      },
    ],
    { initialEntries: [{ pathname: "/usuarios", state }] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe("UsersPage (E1-26)", () => {
  it("lista los usuarios con sus roles y su estado", async () => {
    apiFetch.mockResolvedValueOnce([ANA, BETO]);

    renderPage();

    expect(await screen.findByText("Ana Rojas")).toBeTruthy();
    expect(screen.getByText("Profesor, Ayudante")).toBeTruthy();
    expect(screen.getByText("Activo")).toBeTruthy();
    expect(screen.getByText("Beto Soto")).toBeTruthy();
    expect(screen.getByText("Desactivado")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/users/");
  });

  it("avisa cuando no hay usuarios", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderPage();

    expect(await screen.findByText("No hay usuarios que mostrar.")).toBeTruthy();
  });

  it("pide a la API los usuarios del rol y del estado elegidos", async () => {
    apiFetch.mockResolvedValue([ANA]);

    renderPage();
    await screen.findByText("Ana Rojas");
    fireEvent.change(screen.getByLabelText("Rol"), { target: { value: "professor" } });
    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/api/users/?role=professor"));
    fireEvent.change(screen.getByLabelText("Estado"), { target: { value: "false" } });

    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/api/users/?role=professor&active=false"));
  });

  it("ofrece ayudantes y correctores como filtro solo si la universidad los usa", async () => {
    apiFetch.mockResolvedValue([]);

    renderPage(sessionOf({ usesSupportRoles: false }));
    await screen.findByText("No hay usuarios que mostrar.");

    expect(screen.queryByRole("option", { name: "Ayudante" })).toBeNull();
    expect(screen.queryByRole("option", { name: "Corrector" })).toBeNull();
    expect(screen.getByRole("option", { name: "Profesor" })).toBeTruthy();
  });

  it("desactiva a un usuario después de confirmar y muestra su nuevo estado", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    apiFetch.mockResolvedValueOnce([ANA]).mockResolvedValueOnce({ ...ANA, is_active: false });

    renderPage();
    await screen.findByText("Ana Rojas");
    fireEvent.click(screen.getByRole("button", { name: "Desactivar" }));

    expect(await screen.findByText("Desactivado")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/users/5/deactivate/", { method: "POST" });
    expect(screen.getByRole("button", { name: "Reactivar" })).toBeTruthy();
  });

  it("saca de la tabla al usuario que ya no coincide con el filtro de estado", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    apiFetch
      .mockResolvedValueOnce([ANA])
      .mockResolvedValueOnce([ANA])
      .mockResolvedValueOnce({ ...ANA, is_active: false });

    renderPage();
    await screen.findByText("Ana Rojas");
    fireEvent.change(screen.getByLabelText("Estado"), { target: { value: "true" } });
    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/api/users/?active=true"));
    fireEvent.click(await screen.findByRole("button", { name: "Desactivar" }));

    expect(await screen.findByText("No hay usuarios que mostrar.")).toBeTruthy();
    expect(screen.queryByText("Ana Rojas")).toBeNull();
  });

  it("muestra el mensaje con el que se vuelve de editar un usuario", async () => {
    apiFetch.mockResolvedValueOnce([ANA]);

    renderPage(sessionOf(), { message: "Usuario actualizado: Ana Rojas." });

    expect((await screen.findByRole("status")).textContent).toBe("Usuario actualizado: Ana Rojas.");
  });

  it("no desactiva si no se confirma", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    apiFetch.mockResolvedValueOnce([ANA]);

    renderPage();
    await screen.findByText("Ana Rojas");
    fireEvent.click(screen.getByRole("button", { name: "Desactivar" }));

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Activo")).toBeTruthy();
  });

  it("reactiva a un usuario desactivado", async () => {
    apiFetch.mockResolvedValueOnce([BETO]).mockResolvedValueOnce({ ...BETO, is_active: true });

    renderPage();
    await screen.findByText("Beto Soto");
    fireEvent.click(screen.getByRole("button", { name: "Reactivar" }));

    expect(await screen.findByText("Activo")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/users/6/activate/", { method: "POST" });
  });

  it("avisa si no se pudo cambiar el estado", async () => {
    apiFetch.mockResolvedValueOnce([BETO]).mockRejectedValueOnce(new Error("500"));

    renderPage();
    await screen.findByText("Beto Soto");
    fireEvent.click(screen.getByRole("button", { name: "Reactivar" }));

    expect(await screen.findByText("No se pudo cambiar el estado del usuario.")).toBeTruthy();
    expect(screen.getByText("Desactivado")).toBeTruthy();
  });

  it("muestra un error si no se pueden cargar", async () => {
    apiFetch.mockRejectedValueOnce(new Error("500"));

    renderPage();

    expect(await screen.findByText("No se pudieron cargar los usuarios.")).toBeTruthy();
  });

  it("manda al inicio a quien no es Admin de Universidad", async () => {
    const { router } = renderPage(sessionOf({ roles: ["student"] }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/inicio"));
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
