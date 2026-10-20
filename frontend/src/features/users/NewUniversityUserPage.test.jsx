import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import NewUniversityUserPage from "./NewUniversityUserPage";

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

function renderPage(session = sessionOf()) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [
          { path: "/inicio", element: <p>Inicio</p> },
          { path: "/usuarios/nuevo", element: <NewUniversityUserPage /> },
        ],
      },
    ],
    { initialEntries: ["/usuarios/nuevo"] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

function fillAndSubmit({ roles = ["Profesor"] } = {}) {
  fireEvent.change(screen.getByLabelText("Nombre completo"), { target: { value: "Ana Rojas Pérez" } });
  fireEvent.change(screen.getByLabelText("Correo"), { target: { value: "ana.rojas@prueba.cl" } });
  fireEvent.change(screen.getByLabelText("Nacionalidad"), { target: { value: "Chilena" } });
  fireEvent.change(screen.getByLabelText("RUT"), { target: { value: "12.345.678-5" } });
  fireEvent.change(screen.getByLabelText("Dirección"), { target: { value: "Av. Providencia 1234" } });
  fireEvent.change(screen.getByLabelText("Contraseña inicial"), { target: { value: "clave-segura-123" } });
  roles.forEach((role) => fireEvent.click(screen.getByLabelText(role)));
  fireEvent.submit(screen.getByLabelText("Correo").closest("form"));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("NewUniversityUserPage (E1-25)", () => {
  it("registra al usuario con sus datos y sus roles", async () => {
    apiFetch.mockResolvedValueOnce({ id: 5, full_name: "Ana Rojas Pérez" });

    renderPage();
    fillAndSubmit({ roles: ["Profesor", "Ayudante"] });

    expect(await screen.findByText("Se registró a Ana Rojas Pérez.")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/users/", {
      method: "POST",
      body: {
        email: "ana.rojas@prueba.cl",
        password: "clave-segura-123",
        full_name: "Ana Rojas Pérez",
        nationality: "Chilena",
        rut: "12.345.678-5",
        address: "Av. Providencia 1234",
        roles: ["professor", "teaching_assistant"],
      },
    });
  });

  it("limpia el formulario después de registrar", async () => {
    apiFetch.mockResolvedValueOnce({ id: 5, full_name: "Ana Rojas Pérez" });

    renderPage();
    fillAndSubmit();

    await screen.findByText("Se registró a Ana Rojas Pérez.");
    expect(screen.getByLabelText("Correo").value).toBe("");
  });

  it("ofrece ayudantes y correctores solo si la universidad los usa", () => {
    renderPage(sessionOf({ usesSupportRoles: false }));

    expect(screen.getByLabelText("Profesor")).toBeTruthy();
    expect(screen.getByLabelText("Alumno")).toBeTruthy();
    expect(screen.queryByLabelText("Ayudante")).toBeNull();
    expect(screen.queryByLabelText("Corrector")).toBeNull();
  });

  it("muestra los errores de la API por campo y conserva lo escrito", async () => {
    const error = Object.assign(new Error("400"), {
      status: 400,
      data: {
        email: ["El correo debe ser del dominio prueba.cl."],
        rut: ["Ya existe un usuario con este RUT en la universidad."],
        roles: ["Indica al menos un rol."],
      },
    });
    apiFetch.mockRejectedValueOnce(error);

    renderPage();
    fillAndSubmit({ roles: [] });

    expect(await screen.findByText("El correo debe ser del dominio prueba.cl.")).toBeTruthy();
    expect(screen.getByText("Ya existe un usuario con este RUT en la universidad.")).toBeTruthy();
    expect(screen.getByText("Indica al menos un rol.")).toBeTruthy();
    expect(screen.getByLabelText("Correo").value).toBe("ana.rojas@prueba.cl");
  });

  it("manda al inicio a quien no es Admin de Universidad", async () => {
    const { router } = renderPage(sessionOf({ roles: ["professor"] }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/inicio"));
  });
});
