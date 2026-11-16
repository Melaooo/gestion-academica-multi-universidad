import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import NewFacultyPage from "./NewFacultyPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function renderPage(roles) {
  const session = { authenticated: true, user: { email: "admin@prueba.cl", roles } };
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [
          { path: "/facultades/nueva", element: <NewFacultyPage /> },
          { path: "/facultades", element: <p>Lista de facultades</p> },
        ],
      },
    ],
    { initialEntries: ["/facultades/nueva"] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

function submit(name) {
  fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: name } });
  fireEvent.submit(screen.getByLabelText("Nombre").closest("form"));
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("NewFacultyPage (E1-12)", () => {
  it("el Admin de Universidad crea la facultad en la suya, sin elegir universidad", async () => {
    apiFetch.mockResolvedValueOnce({ id: 7 });

    const { router } = renderPage(["university_admin"]);
    expect(screen.queryByLabelText("Universidad")).toBeNull();
    submit("Facultad de Ingeniería");

    await waitFor(() => expect(router.state.location.pathname).toBe("/facultades"));
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/faculties/", {
      method: "POST",
      body: { name: "Facultad de Ingeniería" },
    });
  });

  it("el SuperAdmin elige entre las universidades activas y la envía", async () => {
    apiFetch.mockResolvedValueOnce([
      { id: 1, name: "Universidad de Prueba", is_active: true },
      { id: 2, name: "Universidad Cerrada", is_active: false },
    ]);
    apiFetch.mockResolvedValueOnce({ id: 7 });

    const { router } = renderPage(["superadmin"]);
    await screen.findByRole("option", { name: "Universidad de Prueba" });
    expect(screen.queryByRole("option", { name: "Universidad Cerrada" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Universidad"), { target: { value: "1" } });
    submit("Facultad de Artes");

    await waitFor(() => expect(router.state.location.pathname).toBe("/facultades"));
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/faculties/", {
      method: "POST",
      body: { name: "Facultad de Artes", university: "1" },
    });
  });

  it("avisa si no se pudieron cargar las universidades", async () => {
    apiFetch.mockRejectedValueOnce(new Error("sin conexión"));

    renderPage(["superadmin"]);

    expect(await screen.findByText("No se pudieron cargar las universidades.")).toBeTruthy();
  });

  it("muestra el error del nombre bajo el campo y se queda en el formulario", async () => {
    apiFetch.mockRejectedValueOnce(apiError(400, { name: ["Ya existe una facultad con ese nombre."] }));

    const { router } = renderPage(["university_admin"]);
    submit("Facultad de Ingeniería");

    expect(await screen.findByText("Ya existe una facultad con ese nombre.")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/facultades/nueva");
  });

  it("usa un mensaje general si la API no responde con detalle", async () => {
    apiFetch.mockRejectedValueOnce(new Error("caída"));

    renderPage(["university_admin"]);
    submit("Facultad de Ingeniería");

    expect(await screen.findByText("No se pudo crear la facultad.")).toBeTruthy();
  });
});
