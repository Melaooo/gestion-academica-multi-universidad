import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

// Chip de un grupo de filtros («Rol» o «Estado»); su nombre lleva el conteo detrás.
function chip(group, name) {
  return within(screen.getByRole("group", { name: group })).getByRole("button", { name: new RegExp(`^${name}`) });
}

// jsdom no implementa showModal: sin el atributo open, el diálogo queda oculto.
const originalShowModal = HTMLDialogElement.prototype.showModal;
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
  HTMLDialogElement.prototype.showModal = originalShowModal;
});

describe("UsersPage (E1-26)", () => {
  it("lista los usuarios con sus roles y su estado", async () => {
    apiFetch.mockResolvedValueOnce([ANA, BETO]);

    renderPage();

    expect(await screen.findByText("Ana Rojas")).toBeTruthy();
    expect(screen.getByText("ana@prueba.cl")).toBeTruthy();
    expect(screen.getByText("Profesor · Ayudante")).toBeTruthy();
    expect(screen.getByText("Activo")).toBeTruthy();
    expect(screen.getByText("Beto Soto")).toBeTruthy();
    expect(screen.getByText("Desactivado")).toBeTruthy();
    expect(screen.getByText("2 de 2 usuarios")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Nuevo usuario" }).getAttribute("href")).toBe("/usuarios/nuevo");
    expect(apiFetch).toHaveBeenCalledWith("/api/users/");
  });

  it("avisa cuando no hay usuarios", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderPage();

    expect(await screen.findByText("No hay usuarios que mostrar.")).toBeTruthy();
  });

  it("filtra por rol con el conteo de cada uno y pide a la API los usuarios del estado elegido", async () => {
    apiFetch.mockResolvedValue([ANA, BETO]);

    renderPage();
    await screen.findByText("Ana Rojas");
    expect(chip("Rol", "Todos").textContent).toBe("Todos(2)");
    expect(chip("Rol", "Profesor").textContent).toBe("Profesor(1)");
    expect(chip("Rol", "Alumno").textContent).toBe("Alumno(1)");

    fireEvent.click(chip("Rol", "Profesor"));
    expect(chip("Rol", "Profesor").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText("Beto Soto")).toBeNull();
    expect(screen.getByText("1 de 2 usuarios")).toBeTruthy();

    fireEvent.click(chip("Estado", "Desactivados"));
    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/api/users/?active=false"));
  });

  it("busca por nombre o correo sin distinguir mayúsculas ni tildes", async () => {
    apiFetch.mockResolvedValueOnce([ANA, { ...BETO, full_name: "Beto Sotó" }]);

    renderPage();
    await screen.findByText("Ana Rojas");
    fireEvent.change(screen.getByLabelText("Buscar usuarios"), { target: { value: "SOTO" } });

    expect(screen.queryByText("Ana Rojas")).toBeNull();
    expect(screen.getByText("Beto Sotó")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Buscar usuarios"), { target: { value: "ana@" } });
    expect(screen.getByText("Ana Rojas")).toBeTruthy();
    expect(screen.queryByText("Beto Sotó")).toBeNull();

    fireEvent.change(screen.getByLabelText("Buscar usuarios"), { target: { value: "nadie" } });
    expect(screen.getByText("Ningún usuario coincide con la búsqueda o el filtro.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    expect(screen.getByText("Ana Rojas")).toBeTruthy();
  });

  it("ofrece ayudantes y correctores como filtro solo si la universidad los usa", async () => {
    apiFetch.mockResolvedValue([]);

    renderPage(sessionOf({ usesSupportRoles: false }));
    await screen.findByText("No hay usuarios que mostrar.");

    const roles = within(screen.getByRole("group", { name: "Rol" }));
    expect(roles.queryByRole("button", { name: /^Ayudante/ })).toBeNull();
    expect(roles.queryByRole("button", { name: /^Corrector/ })).toBeNull();
    expect(roles.getByRole("button", { name: /^Profesor/ })).toBeTruthy();
  });

  it("ofrece como filtro los demás roles que tienen los usuarios", async () => {
    apiFetch.mockResolvedValueOnce([ANA, { ...BETO, roles: ["faculty_admin", "student"] }]);

    renderPage();
    await screen.findByText("Ana Rojas");

    expect(chip("Rol", "Admin de Facultad").textContent).toBe("Admin de Facultad(1)");
    expect(within(screen.getByRole("group", { name: "Rol" })).queryByRole("button", { name: /^Admin de Carrera/ })).toBeNull();
  });

  it("desactiva a un usuario después de confirmar y muestra su nuevo estado", async () => {
    apiFetch.mockResolvedValueOnce([ANA]).mockResolvedValueOnce({ ...ANA, is_active: false });

    renderPage();
    await screen.findByText("Ana Rojas");
    fireEvent.click(screen.getByRole("button", { name: /^Desactivar a/ }));
    const dialog = screen.getByRole("dialog", { name: "¿Desactivar a Ana Rojas?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Desactivar usuario" }));

    expect(await screen.findByText("Desactivado")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/users/5/deactivate/", { method: "POST" });
    expect(screen.getByRole("button", { name: /^Reactivar a/ })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("saca de la tabla al usuario que ya no coincide con el filtro de estado", async () => {
    apiFetch
      .mockResolvedValueOnce([ANA])
      .mockResolvedValueOnce([ANA])
      .mockResolvedValueOnce({ ...ANA, is_active: false });

    renderPage();
    await screen.findByText("Ana Rojas");
    fireEvent.click(chip("Estado", "Activos"));
    await waitFor(() => expect(apiFetch).toHaveBeenLastCalledWith("/api/users/?active=true"));
    fireEvent.click(await screen.findByRole("button", { name: /^Desactivar a/ }));
    fireEvent.click(screen.getByRole("button", { name: "Desactivar usuario" }));

    expect(await screen.findByText("No hay usuarios que mostrar.")).toBeTruthy();
    expect(screen.queryByText("Ana Rojas")).toBeNull();
  });

  it("muestra el mensaje con el que se vuelve de editar un usuario", async () => {
    apiFetch.mockResolvedValueOnce([ANA]);

    renderPage(sessionOf(), { message: "Usuario actualizado: Ana Rojas." });

    // El conteo de la tabla también es una región de estado; se busca el aviso por su texto.
    expect((await screen.findAllByRole("status")).map((el) => el.textContent)).toContain("Usuario actualizado: Ana Rojas.");
  });

  it("no desactiva si no se confirma", async () => {
    apiFetch.mockResolvedValueOnce([ANA]);

    renderPage();
    await screen.findByText("Ana Rojas");
    fireEvent.click(screen.getByRole("button", { name: /^Desactivar a/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Activo")).toBeTruthy();
  });

  it("reactiva a un usuario desactivado", async () => {
    apiFetch.mockResolvedValueOnce([BETO]).mockResolvedValueOnce({ ...BETO, is_active: true });

    renderPage();
    await screen.findByText("Beto Soto");
    fireEvent.click(screen.getByRole("button", { name: /^Reactivar a/ }));

    expect(await screen.findByText("Activo")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/users/6/activate/", { method: "POST" });
  });

  it("avisa si no se pudo cambiar el estado", async () => {
    apiFetch.mockResolvedValueOnce([BETO]).mockRejectedValueOnce(new Error("500"));

    renderPage();
    await screen.findByText("Beto Soto");
    fireEvent.click(screen.getByRole("button", { name: /^Reactivar a/ }));

    expect(await screen.findByText("No se pudo cambiar el estado del usuario.")).toBeTruthy();
    expect(screen.getByText("Desactivado")).toBeTruthy();
  });

  it("muestra el mensaje de la API si no se puede reactivar", async () => {
    const error = Object.assign(new Error("409"), { status: 409, data: { detail: "La universidad está desactivada." } });
    apiFetch.mockResolvedValueOnce([BETO]).mockRejectedValueOnce(error);

    renderPage();
    await screen.findByText("Beto Soto");
    fireEvent.click(screen.getByRole("button", { name: /^Reactivar a/ }));

    expect(await screen.findByText("La universidad está desactivada.")).toBeTruthy();
  });

  it("muestra un error si no se pueden cargar y permite reintentar", async () => {
    apiFetch.mockRejectedValueOnce(new Error("500")).mockResolvedValueOnce([ANA]);

    renderPage();

    expect(await screen.findByText("No se pudieron cargar los usuarios.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Ana Rojas")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("manda al inicio a quien no es Admin de Universidad", async () => {
    const { router } = renderPage(sessionOf({ roles: ["student"] }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/inicio"));
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
