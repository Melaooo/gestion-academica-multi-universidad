import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import SectionSupportPage from "./SectionSupportPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const URL = "/api/academics/my-sections/5/support/";
const ROSA = { id: 20, email: "rosa@prueba.cl", full_name: "Rosa Ayudante" };
const CARLOS = { id: 21, email: "carlos@prueba.cl", full_name: "Carlos Corrector" };

function support(fields) {
  return {
    enabled: true,
    assignments: [],
    candidates: { teaching_assistant: [ROSA], grader: [CARLOS] },
    ...fields,
  };
}

function renderPage() {
  const session = { authenticated: true, user: { email: "profe@prueba.cl", roles: ["professor"] } };
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [{ path: "/mis-secciones/:sectionId/apoyo", element: <SectionSupportPage /> }],
      },
    ],
    { initialEntries: ["/mis-secciones/5/apoyo"] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("SectionSupportPage (E2-18)", () => {
  it("lista los ayudantes y correctores asignados con su rol", async () => {
    apiFetch.mockResolvedValueOnce(
      support({ assignments: [{ id: 1, role: "teaching_assistant", user: ROSA }], candidates: { teaching_assistant: [], grader: [] } }),
    );

    renderPage();

    expect(await screen.findByText("Rosa Ayudante")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL);
    const row = screen.getByText("rosa@prueba.cl").closest("tr");
    expect(row.textContent).toContain("Ayudante");
  });

  it("avisa cuando la sección no tiene apoyo", async () => {
    apiFetch.mockResolvedValueOnce(support());

    renderPage();

    expect(await screen.findByText("Esta sección no tiene ayudantes ni correctores.")).toBeTruthy();
  });

  it("asigna al usuario elegido con el rol elegido y recarga la lista", async () => {
    apiFetch
      .mockResolvedValueOnce(support())
      .mockResolvedValueOnce({ id: 1, role: "grader", user: CARLOS })
      .mockResolvedValueOnce(
        support({ assignments: [{ id: 1, role: "grader", user: CARLOS }], candidates: { teaching_assistant: [ROSA], grader: [] } }),
      );

    renderPage();

    await screen.findByLabelText("Usuario");
    fireEvent.change(screen.getByLabelText("Rol"), { target: { value: "grader" } });
    fireEvent.change(screen.getByLabelText("Usuario"), { target: { value: "21" } });
    fireEvent.click(screen.getByRole("button", { name: "Asignar" }));

    expect(await screen.findByText("Carlos Corrector")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL, { method: "POST", body: { user: 21, role: "grader" } });
  });

  it("ofrece solo los usuarios del rol elegido", async () => {
    apiFetch.mockResolvedValueOnce(support());

    renderPage();

    await screen.findByLabelText("Usuario");
    expect(screen.getByText("Rosa Ayudante · rosa@prueba.cl")).toBeTruthy();
    expect(screen.queryByText("Carlos Corrector · carlos@prueba.cl")).toBeNull();
    fireEvent.change(screen.getByLabelText("Rol"), { target: { value: "grader" } });
    expect(screen.getByText("Carlos Corrector · carlos@prueba.cl")).toBeTruthy();
    expect(screen.queryByText("Rosa Ayudante · rosa@prueba.cl")).toBeNull();
  });

  it("no ofrece asignar si la universidad no usa roles de apoyo", async () => {
    apiFetch.mockResolvedValueOnce(support({ enabled: false, candidates: { teaching_assistant: [], grader: [] } }));

    renderPage();

    expect(await screen.findByText("Tu universidad no usa ayudantes ni correctores.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Asignar" })).toBeNull();
  });

  it("muestra el error de la API si no se puede asignar", async () => {
    apiFetch
      .mockResolvedValueOnce(support())
      .mockRejectedValueOnce(Object.assign(new Error("400"), { status: 400, data: { user: ["Este usuario ya tiene ese rol de apoyo en esta sección."] } }));

    renderPage();

    await screen.findByLabelText("Usuario");
    fireEvent.change(screen.getByLabelText("Usuario"), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Asignar" }));

    await waitFor(() => expect(screen.getByText("Este usuario ya tiene ese rol de apoyo en esta sección.")).toBeTruthy());
  });

  it("quita a un asignado tras confirmar y recarga la lista", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    apiFetch
      .mockResolvedValueOnce(support({ assignments: [{ id: 1, role: "teaching_assistant", user: ROSA }] }))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(support());

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Quitar" }));

    expect(await screen.findByText("Esta sección no tiene ayudantes ni correctores.")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(`${URL}1/`, { method: "DELETE" });
  });

  it("no quita nada si el profesor cancela la confirmación", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    apiFetch.mockResolvedValueOnce(support({ assignments: [{ id: 1, role: "teaching_assistant", user: ROSA }] }));

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Quitar" }));

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Rosa Ayudante")).toBeTruthy();
  });

  it("deja quitar aunque la universidad ya no use roles de apoyo", async () => {
    apiFetch.mockResolvedValueOnce(
      support({ enabled: false, assignments: [{ id: 1, role: "grader", user: CARLOS }], candidates: { teaching_assistant: [], grader: [] } }),
    );

    renderPage();

    expect(await screen.findByRole("button", { name: "Quitar" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Asignar" })).toBeNull();
  });

  it("muestra el error si no se puede quitar", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    apiFetch
      .mockResolvedValueOnce(support({ assignments: [{ id: 1, role: "teaching_assistant", user: ROSA }] }))
      .mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404, data: { detail: "El ayudante o corrector no está asignado a la sección." } }));

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Quitar" }));

    expect(await screen.findByText("El ayudante o corrector no está asignado a la sección.")).toBeTruthy();
  });

  it("avisa que la sección no existe cuando no es del profesor", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404 }));

    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
  });
});
