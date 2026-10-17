import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import ProgramAdminsSection from "./ProgramAdminsSection";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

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

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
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
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/program-admins/?faculty=7");
  });

  it("avisa si todavía no hay administradores", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderSection();

    expect(await screen.findByText("Todavía no hay administradores de carrera en esta facultad.")).toBeTruthy();
  });

  it("avisa si no se pudieron cargar", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 }));

    renderSection();

    expect(await screen.findByText("No se pudieron cargar los administradores de carrera.")).toBeTruthy();
  });

  it("desactiva la cuenta tras confirmar y actualiza su fila (E1-24)", async () => {
    vi.stubGlobal("confirm", vi.fn(() => true));
    apiFetch.mockResolvedValueOnce([ADMIN]).mockResolvedValueOnce({ ...ADMIN, is_active: false });

    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: "Desactivar" }));

    expect(await screen.findByRole("button", { name: "Reactivar" })).toBeTruthy();
    expect(screen.getByText("Desactivada")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/program-admins/5/deactivate/", { method: "POST" });
  });

  it("no desactiva si no se confirma (E1-24)", async () => {
    vi.stubGlobal("confirm", vi.fn(() => false));
    apiFetch.mockResolvedValueOnce([ADMIN]);

    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: "Desactivar" }));

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Activa")).toBeTruthy();
  });

  it("reactiva la cuenta sin pedir confirmación (E1-24)", async () => {
    const confirm = vi.fn();
    vi.stubGlobal("confirm", confirm);
    apiFetch.mockResolvedValueOnce([{ ...ADMIN, is_active: false }]).mockResolvedValueOnce(ADMIN);

    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: "Reactivar" }));

    await waitFor(() => expect(screen.getByText("Activa")).toBeTruthy());
    expect(confirm).not.toHaveBeenCalled();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/program-admins/5/activate/", { method: "POST" });
  });

  it("muestra el detalle de la API si la acción falla (E1-24)", async () => {
    vi.stubGlobal("confirm", vi.fn(() => true));
    apiFetch
      .mockResolvedValueOnce([ADMIN])
      .mockRejectedValueOnce(Object.assign(new Error("409"), { status: 409, data: { detail: "La universidad está desactivada." } }));

    renderSection();
    fireEvent.click(await screen.findByRole("button", { name: "Desactivar" }));

    expect(await screen.findByText("La universidad está desactivada.")).toBeTruthy();
    expect(screen.getByText("Activa")).toBeTruthy();
  });
});
