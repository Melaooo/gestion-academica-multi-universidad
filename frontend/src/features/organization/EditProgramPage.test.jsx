import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import EditProgramPage from "./EditProgramPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const PROGRAM = { id: 3, name: "Ingeniería Civil", faculty: { id: 7, name: "Facultad de Ingeniería" } };

function renderPage(roles) {
  const session = { authenticated: true, user: { email: "admin@prueba.cl", roles } };
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [
          { path: "/facultades/:id/carreras/:programId/editar", element: <EditProgramPage /> },
          { path: "/facultades/:id", element: <p>Detalle de la facultad</p> },
          { path: "/mi-facultad", element: <p>Mi facultad</p> },
        ],
      },
    ],
    { initialEntries: ["/facultades/7/carreras/3/editar"] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("EditProgramPage (E1-18)", () => {
  it("carga la carrera con su nombre actual", async () => {
    apiFetch.mockResolvedValueOnce(PROGRAM);

    renderPage(["university_admin"]);

    expect((await screen.findByLabelText("Nombre")).value).toBe("Ingeniería Civil");
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/programs/3/");
  });

  it("el Admin de Universidad guarda y vuelve a la facultad con el mensaje", async () => {
    apiFetch.mockResolvedValueOnce(PROGRAM);
    apiFetch.mockResolvedValueOnce({ ...PROGRAM, name: "Ingeniería Industrial" });

    const { router } = renderPage(["university_admin"]);
    fireEvent.change(await screen.findByLabelText("Nombre"), { target: { value: "Ingeniería Industrial" } });
    fireEvent.submit(screen.getByLabelText("Nombre").closest("form"));

    await waitFor(() => expect(router.state.location.pathname).toBe("/facultades/7"));
    expect(router.state.location.state).toEqual({ message: "Carrera editada." });
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/programs/3/", {
      method: "PATCH",
      body: { name: "Ingeniería Industrial" },
    });
  });

  it("el Admin de Facultad vuelve a su facultad", async () => {
    apiFetch.mockResolvedValueOnce(PROGRAM);
    apiFetch.mockResolvedValueOnce(PROGRAM);

    const { router } = renderPage(["faculty_admin"]);
    await screen.findByLabelText("Nombre");
    fireEvent.submit(screen.getByLabelText("Nombre").closest("form"));

    await waitFor(() => expect(router.state.location.pathname).toBe("/mi-facultad"));
  });

  it("muestra el error del nombre bajo el campo", async () => {
    apiFetch.mockResolvedValueOnce(PROGRAM);
    apiFetch.mockRejectedValueOnce(apiError(400, { name: ["Ya existe una carrera con ese nombre."] }));

    renderPage(["university_admin"]);
    await screen.findByLabelText("Nombre");
    fireEvent.submit(screen.getByLabelText("Nombre").closest("form"));

    expect(await screen.findByText("Ya existe una carrera con ese nombre.")).toBeTruthy();
  });

  it("usa un mensaje general si el guardado falla sin detalle", async () => {
    apiFetch.mockResolvedValueOnce(PROGRAM);
    apiFetch.mockRejectedValueOnce(new Error("caída"));

    renderPage(["university_admin"]);
    await screen.findByLabelText("Nombre");
    fireEvent.submit(screen.getByLabelText("Nombre").closest("form"));

    expect(await screen.findByText("No se pudo editar la carrera.")).toBeTruthy();
  });

  it("avisa si la carrera no existe", async () => {
    apiFetch.mockRejectedValueOnce(apiError(404, undefined));

    renderPage(["university_admin"]);

    expect(await screen.findByText("La carrera no existe.")).toBeTruthy();
  });

  it("avisa si no se pudo cargar por otro error", async () => {
    apiFetch.mockRejectedValueOnce(apiError(500, undefined));

    renderPage(["faculty_admin"]);

    expect(await screen.findByText("No se pudo cargar la carrera.")).toBeTruthy();
  });
});
