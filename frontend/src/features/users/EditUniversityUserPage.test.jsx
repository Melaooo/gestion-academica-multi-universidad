import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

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

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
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
