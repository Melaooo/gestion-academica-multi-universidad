import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { installDialogMock } from "../platform/test/dialog";
import ProgramAdminsSection from "./ProgramAdminsSection";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

// jsdom no implementa showModal(); el ConfirmDialog del sistema lo necesita.
installDialogMock();

const ADMIN = {
  id: 5,
  email: "jefe@prueba.cl",
  is_active: true,
  program: { id: 3, name: "Ingeniería Civil", is_active: true, faculty: { id: 7, name: "Facultad de Ingeniería" } },
};

function renderSection() {
  return render(
    <MemoryRouter>
      <ProgramAdminsSection facultyId={7} />
    </MemoryRouter>,
  );
}

// Abre la confirmación de «Desactivar» de la fila y devuelve el diálogo.
async function openDeactivate() {
  fireEvent.click(await screen.findByRole("button", { name: "Desactivar jefe@prueba.cl" }));
  return screen.getByRole("dialog", { name: "¿Desactivar a jefe@prueba.cl?" });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ProgramAdminsSection (E1-22)", () => {
  it("lista los administradores con su carrera y su estado", async () => {
    apiFetch.mockResolvedValueOnce([ADMIN, { ...ADMIN, id: 6, email: "otro@prueba.cl", is_active: false }]);

    renderSection();

    expect(await screen.findByText("jefe@prueba.cl")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Ingeniería Civil" })[0].getAttribute("href")).toBe(
      "/facultades/7/carreras/3",
    );
    expect(screen.getByText("Activa")).toBeTruthy();
    expect(screen.getByText("Desactivada")).toBeTruthy();
    // Cada acción de fila nombra la cuenta, no solo el verbo.
    expect(screen.getByRole("link", { name: "Editar jefe@prueba.cl" }).getAttribute("href")).toBe(
      "/facultades/7/administradores-carrera/5/editar",
    );
    expect(screen.getByRole("link", { name: "Editar otro@prueba.cl" }).getAttribute("href")).toBe(
      "/facultades/7/administradores-carrera/6/editar",
    );
    expect(screen.getByRole("button", { name: "Reactivar otro@prueba.cl" })).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/program-admins/?faculty=7");
  });

  it("avisa si todavía no hay administradores", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderSection();

    expect(await screen.findByText("Todavía no hay administradores de carrera en esta facultad.")).toBeTruthy();
  });

  it("avisa si no se pudieron cargar y deja reintentar", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 })).mockResolvedValueOnce([ADMIN]);

    renderSection();

    expect(await screen.findByText("No se pudieron cargar los administradores de carrera.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("jefe@prueba.cl")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("desactiva la cuenta tras confirmar y actualiza su fila (E1-24)", async () => {
    apiFetch.mockResolvedValueOnce([ADMIN]).mockResolvedValueOnce({ ...ADMIN, is_active: false });

    renderSection();
    const dialog = await openDeactivate();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Desactivar cuenta" }));

    expect(await screen.findByRole("button", { name: "Reactivar jefe@prueba.cl" })).toBeTruthy();
    expect(screen.getByText("Desactivada")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/program-admins/5/deactivate/", { method: "POST" });
  });

  it("no desactiva si no se confirma (E1-24)", async () => {
    apiFetch.mockResolvedValueOnce([ADMIN]);

    renderSection();
    const dialog = await openDeactivate();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Activa")).toBeTruthy();
  });

  it("reactiva la cuenta sin pedir confirmación (E1-24)", async () => {
    apiFetch.mockResolvedValueOnce([{ ...ADMIN, is_active: false }]).mockResolvedValueOnce(ADMIN);

    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: "Reactivar jefe@prueba.cl" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(screen.getByText("Activa")).toBeTruthy());
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/program-admins/5/activate/", { method: "POST" });
  });

  it("muestra el detalle de la API si la acción falla (E1-24)", async () => {
    apiFetch
      .mockResolvedValueOnce([ADMIN])
      .mockRejectedValueOnce(Object.assign(new Error("409"), { status: 409, data: { detail: "La universidad está desactivada." } }));

    renderSection();
    const dialog = await openDeactivate();
    fireEvent.click(within(dialog).getByRole("button", { name: "Desactivar cuenta" }));

    expect(await screen.findByText("La universidad está desactivada.")).toBeTruthy();
    expect(screen.getByText("Activa")).toBeTruthy();
  });
});

describe("ProgramAdminsSection: casos de borde", () => {
  it("al desactivar una cuenta, las demás quedan igual", async () => {
    const OTRO = { ...ADMIN, id: 6, email: "otro@prueba.cl" };
    apiFetch.mockResolvedValueOnce([ADMIN, OTRO]).mockResolvedValueOnce({ ...ADMIN, is_active: false });
    renderSection();
    const dialog = await openDeactivate();
    fireEvent.click(within(dialog).getByRole("button", { name: "Desactivar cuenta" }));

    expect(await screen.findByRole("button", { name: "Reactivar jefe@prueba.cl" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Desactivar otro@prueba.cl" })).toBeTruthy();
  });

  it("si la acción falla y la API no dice por qué, lo dice igual", async () => {
    apiFetch.mockResolvedValueOnce([ADMIN]).mockRejectedValueOnce(new Error("offline"));
    renderSection();
    const dialog = await openDeactivate();
    fireEvent.click(within(dialog).getByRole("button", { name: "Desactivar cuenta" }));

    expect(await screen.findByText("No se pudo completar la acción.")).toBeTruthy();
  });
});
