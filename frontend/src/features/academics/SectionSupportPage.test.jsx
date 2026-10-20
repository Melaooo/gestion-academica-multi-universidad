import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import SectionSupportPage from "./SectionSupportPage";
import { answerDialog, dialog, installDialogMock } from "./testUtils";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

installDialogMock();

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

// La lista de asignados (tarjetas de persona) y la tabla de candidatos.
function assigned() {
  return screen.getByRole("region", { name: "Asignados" });
}

function candidatesTable() {
  return screen.getByRole("table", { name: "Candidatos" });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("SectionSupportPage (E2-18)", () => {
  it("muestra a los ayudantes y correctores asignados con su correo y su rol", async () => {
    apiFetch.mockResolvedValueOnce(
      support({ assignments: [{ id: 1, role: "teaching_assistant", user: ROSA }], candidates: { teaching_assistant: [], grader: [] } }),
    );

    renderPage();

    expect(await screen.findByText("Rosa Ayudante")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL);
    const card = within(assigned()).getByText("rosa@prueba.cl").closest("article");
    expect(within(card).getByText("Ayudante")).toBeTruthy();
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

    await screen.findByRole("group", { name: "Rol" });
    fireEvent.click(screen.getByRole("button", { name: /^Corrector/ }));
    fireEvent.click(screen.getByRole("button", { name: "Asignar a Carlos Corrector como Corrector" }));

    expect(await within(assigned()).findByText("Carlos Corrector")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL, { method: "POST", body: { user: 21, role: "grader" } });
    expect(screen.getByText("No hay usuarios para asignar.")).toBeTruthy();
    // Se anuncia el resultado y, como la fila del candidato desaparece, el foco pasa al buscador.
    expect(screen.getByText("Se asignó a Carlos Corrector como corrector.").closest('[role="status"]')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Buscar candidatos" })));
  });

  it("muestra a lo más 50 candidatos y avisa que el buscador acota la lista", async () => {
    const many = Array.from({ length: 51 }, (_, i) => ({ id: 100 + i, email: `u${i}@prueba.cl`, full_name: `Usuario ${i}` }));
    apiFetch.mockResolvedValueOnce(support({ candidates: { teaching_assistant: many, grader: [] } }));

    renderPage();

    const table = await screen.findByRole("table", { name: "Candidatos" });
    expect(within(table).getAllByRole("button", { name: /^Asignar a/ })).toHaveLength(50);
    expect(screen.getByText("Mostrando 50 de 51 · busca para acotar").getAttribute("role")).toBe("status");
  });

  it("ofrece solo los usuarios del rol elegido", async () => {
    apiFetch.mockResolvedValueOnce(support());

    renderPage();

    await screen.findByRole("group", { name: "Rol" });
    expect(within(candidatesTable()).getByText("Rosa Ayudante")).toBeTruthy();
    expect(within(candidatesTable()).getByText("rosa@prueba.cl")).toBeTruthy();
    expect(screen.queryByText("Carlos Corrector")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Corrector/ }));
    expect(within(candidatesTable()).getByText("Carlos Corrector")).toBeTruthy();
    expect(screen.queryByText("Rosa Ayudante")).toBeNull();
  });

  it("el buscador filtra a los candidatos del rol", async () => {
    apiFetch.mockResolvedValueOnce(
      support({ candidates: { teaching_assistant: [ROSA, { id: 22, email: "tomas@prueba.cl", full_name: "Tomás Silva" }], grader: [] } }),
    );

    renderPage();

    await screen.findByRole("group", { name: "Rol" });
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar candidatos" }), { target: { value: "tomas@" } });
    expect(within(candidatesTable()).getByText("Tomás Silva")).toBeTruthy();
    expect(screen.queryByText("Rosa Ayudante")).toBeNull();
  });

  it("no ofrece asignar si la universidad no usa roles de apoyo", async () => {
    apiFetch.mockResolvedValueOnce(support({ enabled: false, candidates: { teaching_assistant: [], grader: [] } }));

    renderPage();

    expect(await screen.findByText("Tu universidad no usa ayudantes ni correctores.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Asignar/ })).toBeNull();
    expect(screen.queryByRole("group", { name: "Rol" })).toBeNull();
  });

  it("muestra el error de la API si no se puede asignar", async () => {
    apiFetch
      .mockResolvedValueOnce(support())
      .mockRejectedValueOnce(Object.assign(new Error("400"), { status: 400, data: { user: ["Este usuario ya tiene ese rol de apoyo en esta sección."] } }));

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Asignar a Rosa Ayudante como Ayudante" }));

    await waitFor(() => expect(screen.getByText("Este usuario ya tiene ese rol de apoyo en esta sección.")).toBeTruthy());
    expect(apiFetch).toHaveBeenCalledWith(URL, { method: "POST", body: { user: 20, role: "teaching_assistant" } });
  });

  it("quita a un asignado tras confirmar y recarga la lista", async () => {
    apiFetch
      .mockResolvedValueOnce(support({ assignments: [{ id: 1, role: "teaching_assistant", user: ROSA }] }))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(support());

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Quitar a Rosa Ayudante" }));
    expect(dialog().textContent).toContain("¿Quitar a Rosa Ayudante (rosa@prueba.cl) de la sección? Su cuenta no se elimina.");
    answerDialog("Quitar de la sección");

    expect(await screen.findByText("Esta sección no tiene ayudantes ni correctores.")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(`${URL}1/`, { method: "DELETE" });
    // Se anuncia el resultado y, como la tarjeta desaparece, el foco pasa al título «Asignados».
    expect(screen.getByText("Se quitó a Rosa Ayudante de la sección.").closest('[role="status"]')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Asignados" })));
  });

  it("no quita nada si el profesor cancela la confirmación", async () => {
    apiFetch.mockResolvedValueOnce(support({ assignments: [{ id: 1, role: "teaching_assistant", user: ROSA }] }));

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Quitar a Rosa Ayudante" }));
    answerDialog("Cancelar");

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(within(assigned()).getByText("Rosa Ayudante")).toBeTruthy();
  });

  it("deja quitar aunque la universidad ya no use roles de apoyo", async () => {
    apiFetch.mockResolvedValueOnce(
      support({ enabled: false, assignments: [{ id: 1, role: "grader", user: CARLOS }], candidates: { teaching_assistant: [], grader: [] } }),
    );

    renderPage();

    expect(await screen.findByRole("button", { name: "Quitar a Carlos Corrector" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Asignar/ })).toBeNull();
  });

  it("muestra el error si no se puede quitar", async () => {
    apiFetch
      .mockResolvedValueOnce(support({ assignments: [{ id: 1, role: "teaching_assistant", user: ROSA }] }))
      .mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404, data: { detail: "El ayudante o corrector no está asignado a la sección." } }));

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Quitar a Rosa Ayudante" }));
    answerDialog("Quitar de la sección");

    expect(await screen.findByText("El ayudante o corrector no está asignado a la sección.")).toBeTruthy();
  });

  it("avisa que la sección no existe cuando no es del profesor", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404 }));

    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
  });
});
