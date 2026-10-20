import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import SectionsTable, { AddSectionControl } from "./SectionsTable";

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

function renderEditable(sections, onEdited = vi.fn(), canTransfer = false) {
  render(<SectionsTable sections={sections} canTransfer={canTransfer} canEdit onEdited={onEdited} />);
  return onEdited;
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

describe("SectionsTable: editar cupos (E2-13)", () => {
  it("muestra los cupos de cada sección", () => {
    renderTable([section(1), section(2, { capacity: 30 })], vi.fn(), false);

    expect(screen.getByText("Cupos")).toBeTruthy();
    expect(screen.getByText("45")).toBeTruthy();
    expect(screen.getByText("30")).toBeTruthy();
  });

  it("solo ofrece editar las secciones activas", () => {
    renderEditable([section(1), section(2), section(3, { is_active: false })]);

    expect(screen.getAllByRole("button", { name: "Editar" })).toHaveLength(2);
  });

  it("sin permiso para editar no muestra la columna ni los botones", () => {
    renderTable([section(1)]);

    expect(screen.queryByText("Editar")).toBeNull();
  });

  it("con permiso para editar pero no para traspasar, muestra solo Editar", () => {
    renderEditable([section(1)]);

    expect(screen.getByRole("button", { name: "Editar" })).toBeTruthy();
    expect(screen.queryByText("Traspasar")).toBeNull();
  });

  it("abre el campo con los cupos actuales y cancelar lo cierra sin llamar a la API", () => {
    renderEditable([section(1, { capacity: 30 })]);

    fireEvent.click(screen.getByRole("button", { name: "Editar" }));

    expect(screen.getByLabelText("Cupos de la sección 1").value).toBe("30");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByLabelText("Cupos de la sección 1")).toBeNull();
    expect(screen.getByRole("button", { name: "Editar" })).toBeTruthy();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("guarda los cupos nuevos y avisa con la sección que responde la API", async () => {
    const edited = section(2, { capacity: 60 });
    apiFetch.mockResolvedValueOnce(edited);
    const onEdited = renderEditable([section(1), section(2)]);

    fireEvent.click(screen.getAllByRole("button", { name: "Editar" })[1]);
    fireEvent.change(screen.getByLabelText("Cupos de la sección 2"), { target: { value: "60" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(onEdited).toHaveBeenCalledWith(edited));
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/sections/102/", {
      method: "PATCH",
      body: { capacity: 60 },
    });
    expect(screen.queryByLabelText("Cupos de la sección 2")).toBeNull();
  });

  it("muestra el error de cupos de la API junto al campo", async () => {
    apiFetch.mockRejectedValueOnce(
      apiError(400, { capacity: ["Los cupos no pueden ser menos que los alumnos inscritos (12)."] }),
    );
    const onEdited = renderEditable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    fireEvent.change(screen.getByLabelText("Cupos de la sección 1"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(await screen.findByText("Los cupos no pueden ser menos que los alumnos inscritos (12).")).toBeTruthy();
    expect(screen.getByLabelText("Cupos de la sección 1")).toBeTruthy();
    expect(onEdited).not.toHaveBeenCalled();
  });

  it("muestra el mensaje de la API si la sección no se puede editar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(409, { detail: "La carrera está desactivada." }));
    renderEditable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(await screen.findByText("La carrera está desactivada.")).toBeTruthy();
  });

  it("no envía dos veces mientras se guarda", async () => {
    let resolve;
    apiFetch.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    renderEditable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(screen.getByRole("button", { name: "Guardar" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    resolve(section(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Editar" })).toBeTruthy());
  });
});

function renderAdd(onAdded = vi.fn()) {
  render(<AddSectionControl courseId={7} defaultCapacity={45} onAdded={onAdded} />);
  return onAdded;
}

describe("AddSectionControl (E2-13)", () => {
  it("abre el campo con los cupos de la sección 1 y cancelar lo cierra sin llamar a la API", () => {
    renderAdd();

    fireEvent.click(screen.getByRole("button", { name: "Agregar sección" }));

    expect(screen.getByLabelText("Cupos de la nueva sección").value).toBe("45");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("button", { name: "Agregar sección" })).toBeTruthy();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("agrega la sección con el curso y los cupos y avisa con la que responde la API", async () => {
    const added = section(4, { capacity: 35 });
    apiFetch.mockResolvedValueOnce(added);
    const onAdded = renderAdd();

    fireEvent.click(screen.getByRole("button", { name: "Agregar sección" }));
    fireEvent.change(screen.getByLabelText("Cupos de la nueva sección"), { target: { value: "35" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(added));
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/sections/", {
      method: "POST",
      body: { course: 7, capacity: 35 },
    });
    expect(screen.getByRole("button", { name: "Agregar sección" })).toBeTruthy();
  });

  it("muestra el error del curso si ya tiene el máximo de secciones", async () => {
    apiFetch.mockRejectedValueOnce(
      apiError(400, { course: ["El curso ya tiene el máximo de 20 secciones en este período."] }),
    );
    const onAdded = renderAdd();

    fireEvent.click(screen.getByRole("button", { name: "Agregar sección" }));
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));

    expect(await screen.findByText("El curso ya tiene el máximo de 20 secciones en este período.")).toBeTruthy();
    expect(onAdded).not.toHaveBeenCalled();
  });

  it("muestra el mensaje de la API si no se puede agregar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(409, { detail: "El período académico está desactivado." }));
    renderAdd();

    fireEvent.click(screen.getByRole("button", { name: "Agregar sección" }));
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));

    expect(await screen.findByText("El período académico está desactivado.")).toBeTruthy();
  });
});
