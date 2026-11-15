import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import EditFacultyPage from "./EditFacultyPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function renderPage() {
  const router = createMemoryRouter(
    [
      { path: "/facultades/:id/editar", element: <EditFacultyPage /> },
      { path: "/facultades", element: <p>Lista de facultades</p> },
    ],
    { initialEntries: ["/facultades/7/editar"] },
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

describe("EditFacultyPage (E1-14)", () => {
  it("carga la facultad con su nombre actual", async () => {
    apiFetch.mockResolvedValueOnce({ id: 7, name: "Facultad de Ingeniería" });

    renderPage();

    expect((await screen.findByLabelText("Nombre")).value).toBe("Facultad de Ingeniería");
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/faculties/7/");
  });

  it("guarda el nombre con PATCH y vuelve a la lista", async () => {
    apiFetch.mockResolvedValueOnce({ id: 7, name: "Facultad de Ingeniería" });
    apiFetch.mockResolvedValueOnce({ id: 7, name: "Facultad de Ciencias" });

    const { router } = renderPage();
    fireEvent.change(await screen.findByLabelText("Nombre"), { target: { value: "Facultad de Ciencias" } });
    fireEvent.submit(screen.getByLabelText("Nombre").closest("form"));

    await waitFor(() => expect(router.state.location.pathname).toBe("/facultades"));
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/faculties/7/", {
      method: "PATCH",
      body: { name: "Facultad de Ciencias" },
    });
  });

  it("muestra el error del nombre bajo el campo", async () => {
    apiFetch.mockResolvedValueOnce({ id: 7, name: "Facultad de Ingeniería" });
    apiFetch.mockRejectedValueOnce(apiError(400, { name: ["Ya existe una facultad con ese nombre."] }));

    renderPage();
    await screen.findByLabelText("Nombre");
    fireEvent.submit(screen.getByLabelText("Nombre").closest("form"));

    expect(await screen.findByText("Ya existe una facultad con ese nombre.")).toBeTruthy();
  });

  it("usa un mensaje general si el guardado falla sin detalle", async () => {
    apiFetch.mockResolvedValueOnce({ id: 7, name: "Facultad de Ingeniería" });
    apiFetch.mockRejectedValueOnce(new Error("caída"));

    renderPage();
    await screen.findByLabelText("Nombre");
    fireEvent.submit(screen.getByLabelText("Nombre").closest("form"));

    expect(await screen.findByText("No se pudo editar la facultad.")).toBeTruthy();
  });

  it("avisa si la facultad no existe y no muestra el formulario", async () => {
    apiFetch.mockRejectedValueOnce(apiError(404, undefined));

    renderPage();

    expect(await screen.findByText("La facultad no existe.")).toBeTruthy();
    expect(screen.queryByLabelText("Nombre")).toBeNull();
  });

  it("avisa si no se pudo cargar por otro error", async () => {
    apiFetch.mockRejectedValueOnce(apiError(500, undefined));

    renderPage();

    expect(await screen.findByText("No se pudo cargar la facultad.")).toBeTruthy();
  });
});
