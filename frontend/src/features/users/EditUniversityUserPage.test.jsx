import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import EditUniversityUserPage from "./EditUniversityUserPage";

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
  nationality: "Chilena",
  rut: "12345678-5",
  address: "Calle 1",
  roles: ["professor"],
  is_active: true,
};

function renderPage(session = sessionOf()) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [
          { path: "/inicio", element: <p>Inicio</p> },
          { path: "/usuarios", element: <p>Lista de usuarios</p> },
          { path: "/usuarios/:id/editar", element: <EditUniversityUserPage /> },
        ],
      },
    ],
    { initialEntries: ["/usuarios/5/editar"] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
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
  HTMLDialogElement.prototype.showModal = originalShowModal;
});

describe("EditUniversityUserPage (E1-27)", () => {
  it("muestra los datos y los roles actuales del usuario", async () => {
    apiFetch.mockResolvedValueOnce(ANA);

    renderPage();

    expect((await screen.findByLabelText("Nombre completo")).value).toBe("Ana Rojas");
    expect(screen.getByLabelText("Correo").value).toBe("ana@prueba.cl");
    expect(screen.getByLabelText("RUT").value).toBe("12345678-5");
    expect(screen.getByLabelText("Profesor").checked).toBe(true);
    expect(screen.getByLabelText("Alumno").checked).toBe(false);
    expect(apiFetch).toHaveBeenCalledWith("/api/users/5/");
  });

  it("guarda los cambios y vuelve a la lista", async () => {
    apiFetch.mockResolvedValueOnce(ANA).mockResolvedValueOnce({ ...ANA, full_name: "Ana María Rojas" });

    const { router } = renderPage();
    fireEvent.change(await screen.findByLabelText("Nombre completo"), { target: { value: "Ana María Rojas" } });
    fireEvent.click(screen.getByLabelText("Alumno"));
    fireEvent.submit(screen.getByLabelText("Correo").closest("form"));

    await waitFor(() => expect(router.state.location.pathname).toBe("/usuarios"));
    expect(router.state.location.state).toEqual({ message: "Usuario actualizado: Ana María Rojas." });
    expect(apiFetch).toHaveBeenLastCalledWith("/api/users/5/", {
      method: "PATCH",
      body: {
        email: "ana@prueba.cl",
        full_name: "Ana María Rojas",
        nationality: "Chilena",
        rut: "12345678-5",
        address: "Calle 1",
        roles: ["professor", "student"],
      },
    });
  });

  it("muestra los errores de la API por campo y no sale de la pantalla", async () => {
    const error = Object.assign(new Error("400"), {
      status: 400,
      data: { email: ["El correo debe ser del dominio prueba.cl."], rut: ["El dígito verificador del RUT no es válido."] },
    });
    apiFetch.mockResolvedValueOnce(ANA).mockRejectedValueOnce(error);

    const { router } = renderPage();
    fireEvent.change(await screen.findByLabelText("Correo"), { target: { value: "ana@otra.cl" } });
    fireEvent.submit(screen.getByLabelText("Correo").closest("form"));

    expect(await screen.findByText("El correo debe ser del dominio prueba.cl.")).toBeTruthy();
    expect(screen.getByText("El dígito verificador del RUT no es válido.")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/usuarios/5/editar");
  });

  it("avisa si el usuario no existe", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404, data: null }));

    renderPage();

    expect(await screen.findByText("El usuario no existe.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("permite reintentar si no se pudo cargar el usuario", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500, data: null })).mockResolvedValueOnce(ANA);

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));

    expect((await screen.findByLabelText("Nombre completo")).value).toBe("Ana Rojas");
    expect(screen.queryByText("No se pudo cargar el usuario.")).toBeNull();
  });

  it("muestra el mensaje de la API si la universidad está desactivada", async () => {
    const error = Object.assign(new Error("409"), { status: 409, data: { detail: "La universidad está desactivada." } });
    apiFetch.mockResolvedValueOnce(ANA).mockRejectedValueOnce(error);

    renderPage();
    await screen.findByLabelText("Nombre completo");
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText("La universidad está desactivada.")).toBeTruthy();
  });

  it("desactiva al usuario después de confirmar", async () => {
    apiFetch.mockResolvedValueOnce(ANA).mockResolvedValueOnce({ ...ANA, is_active: false });

    renderPage();
    await screen.findByLabelText("Nombre completo");
    expect(screen.getByText("Activo")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Desactivar usuario" }));
    const dialog = screen.getByRole("dialog", { name: "¿Desactivar a Ana Rojas?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Desactivar usuario" }));

    expect(await screen.findByText("Desactivado")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/users/5/deactivate/", { method: "POST" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Reactivar usuario" })).toBeTruthy();
  });

  it("no desactiva si no se confirma", async () => {
    apiFetch.mockResolvedValueOnce(ANA);

    renderPage();
    await screen.findByLabelText("Nombre completo");
    fireEvent.click(screen.getByRole("button", { name: "Desactivar usuario" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("reactiva al usuario y muestra el mensaje de la API si no se puede", async () => {
    const error = Object.assign(new Error("409"), { status: 409, data: { detail: "La universidad está desactivada." } });
    apiFetch
      .mockResolvedValueOnce({ ...ANA, is_active: false })
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(ANA);

    renderPage();
    await screen.findByLabelText("Nombre completo");
    fireEvent.click(screen.getByRole("button", { name: "Reactivar usuario" }));
    expect(await screen.findByText("La universidad está desactivada.")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/users/5/activate/", { method: "POST" });

    fireEvent.click(screen.getByRole("button", { name: "Reactivar usuario" }));
    expect(await screen.findByText("Activo")).toBeTruthy();
    expect(screen.queryByText("La universidad está desactivada.")).toBeNull();
  });

  it("no ofrece ayudantes ni correctores si la universidad no los usa, salvo los que el usuario ya tiene", async () => {
    apiFetch.mockResolvedValueOnce({ ...ANA, roles: ["professor", "grader"] });

    renderPage(sessionOf({ usesSupportRoles: false }));
    await screen.findByLabelText("Nombre completo");

    expect(screen.queryByLabelText("Ayudante")).toBeNull();
    expect(screen.getByLabelText("Corrector").checked).toBe(true);
  });

  it("manda al inicio a quien no es Admin de Universidad", async () => {
    const { router } = renderPage(sessionOf({ roles: ["student"] }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/inicio"));
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
