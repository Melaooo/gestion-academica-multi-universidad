import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import SectionsTable from "./SectionsTable";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const ANA = { id: 10, email: "ana@prueba.cl", full_name: "Ana Rojas" };
const BETO = { id: 11, email: "beto@prueba.cl", full_name: "Beto Soto" };
const STAFF = [
  { id: 1, professor: ANA },
  { id: 2, professor: BETO },
];
const PERIOD = { id: 20, code: "2026-20" };

function section(number, fields = {}) {
  return { id: 100 + number, number, capacity: 45, is_active: true, academic_period: PERIOD, professor: ANA, ...fields };
}

function renderTable(sections, onTransferred = vi.fn(), canTransfer = true) {
  render(<SectionsTable sections={sections} canTransfer={canTransfer} onTransferred={onTransferred} />);
  return onTransferred;
}

function row(text) {
  return screen.getByText(text).closest("tr");
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe("SectionsTable (E2-22)", () => {
  it("muestra el profesor de cada sección y 'Sin profesor' cuando no tiene", () => {
    renderTable([section(1), section(2, { professor: null })]);

    expect(row("Ana Rojas")).toBeTruthy();
    expect(screen.getByText("Sin profesor")).toBeTruthy();
  });

  it("solo ofrece traspasar las secciones activas que ya tienen profesor", () => {
    renderTable([section(1), section(2, { professor: null }), section(3, { is_active: false })]);

    expect(screen.getAllByRole("button", { name: "Traspasar" })).toHaveLength(1);
  });

  it("sin permiso para traspasar no muestra la columna ni los botones", () => {
    renderTable([section(1)], vi.fn(), false);

    expect(screen.getByText("Ana Rojas")).toBeTruthy();
    expect(screen.queryByText("Traspasar")).toBeNull();
    expect(screen.queryByRole("button", { name: "Traspasar" })).toBeNull();
  });

  it("pide la planta docente al abrir y no ofrece al profesor actual", async () => {
    apiFetch.mockResolvedValueOnce(STAFF);
    renderTable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: "Traspasar" }));

    expect(await screen.findByText("Beto Soto · beto@prueba.cl")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/my-program/staff/");
    expect(screen.queryByText("Ana Rojas · ana@prueba.cl")).toBeNull();
  });

  it("no pide la planta docente mientras no se abre el traspaso", () => {
    renderTable([section(1)]);

    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("traspasa tras confirmar y avisa quién es el nuevo profesor", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    apiFetch.mockResolvedValueOnce(STAFF).mockResolvedValueOnce({ id: 101, professor: BETO, previous_professor: ANA });
    const onTransferred = renderTable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: "Traspasar" }));
    await screen.findByText("Beto Soto · beto@prueba.cl");
    fireEvent.change(screen.getByLabelText("Nuevo profesor de la sección 1"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar traspaso" }));

    await waitFor(() => expect(onTransferred).toHaveBeenCalledWith(101, BETO));
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/sections/101/transfer/", {
      method: "POST",
      body: { professor: 11 },
    });
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining("Ana Rojas a Beto Soto"));
  });

  it("no traspasa si se cancela la confirmación", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    apiFetch.mockResolvedValueOnce(STAFF);
    const onTransferred = renderTable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: "Traspasar" }));
    await screen.findByText("Beto Soto · beto@prueba.cl");
    fireEvent.change(screen.getByLabelText("Nuevo profesor de la sección 1"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar traspaso" }));

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(onTransferred).not.toHaveBeenCalled();
  });

  it("muestra el error de la API si no se puede traspasar", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    apiFetch
      .mockResolvedValueOnce(STAFF)
      .mockRejectedValueOnce(Object.assign(new Error("409"), { status: 409, data: { detail: "La sección está desactivada." } }));
    const onTransferred = renderTable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: "Traspasar" }));
    await screen.findByText("Beto Soto · beto@prueba.cl");
    fireEvent.change(screen.getByLabelText("Nuevo profesor de la sección 1"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar traspaso" }));

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
    expect(onTransferred).not.toHaveBeenCalled();
  });

  it("avisa cuando no hay otro profesor en la planta", async () => {
    apiFetch.mockResolvedValueOnce([{ id: 1, professor: ANA }]);
    renderTable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: "Traspasar" }));

    expect(await screen.findByText("No hay otros profesores")).toBeTruthy();
  });

  it("cancelar cierra la elección sin hacer nada", async () => {
    apiFetch.mockResolvedValueOnce(STAFF);
    renderTable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: "Traspasar" }));
    await screen.findByText("Beto Soto · beto@prueba.cl");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(screen.getByRole("button", { name: "Traspasar" })).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
});
