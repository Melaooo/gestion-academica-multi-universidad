import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import SectionsTable, { AddSectionControl } from "./SectionsTable";
import { answerDialog, dialog, installDialogMock } from "./testUtils";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

installDialogMock();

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

    expect(screen.getAllByRole("button", { name: /^Traspasar la sección/ })).toHaveLength(1);
    // El nombre accesible dice qué sección traspasa; el texto visible sigue siendo «Traspasar».
    expect(screen.getByRole("button", { name: "Traspasar la sección 1" }).textContent).toBe("Traspasar");
  });

  it("sin permiso para traspasar no muestra la columna ni los botones", () => {
    renderTable([section(1)], vi.fn(), false);

    expect(screen.getByText("Ana Rojas")).toBeTruthy();
    expect(screen.queryByText("Traspasar")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Traspasar la sección/ })).toBeNull();
  });

  it("pide la planta docente al abrir y no ofrece al profesor actual", async () => {
    apiFetch.mockResolvedValueOnce(STAFF);
    renderTable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: /^Traspasar la sección/ }));

    expect(await screen.findByText("Beto Soto · beto@prueba.cl")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/my-program/staff/");
    expect(screen.queryByText("Ana Rojas · ana@prueba.cl")).toBeNull();
  });

  it("no pide la planta docente mientras no se abre el traspaso", () => {
    renderTable([section(1)]);

    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("traspasa tras confirmar y avisa quién es el nuevo profesor", async () => {
    apiFetch.mockResolvedValueOnce(STAFF).mockResolvedValueOnce({ id: 101, professor: BETO, previous_professor: ANA });
    const onTransferred = renderTable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: /^Traspasar la sección/ }));
    await screen.findByText("Beto Soto · beto@prueba.cl");
    fireEvent.change(screen.getByLabelText("Nuevo profesor de la sección 1"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar traspaso" }));
    expect(dialog().textContent).toContain("Ana Rojas a Beto Soto");
    answerDialog("Traspasar sección");

    await waitFor(() => expect(onTransferred).toHaveBeenCalledWith(101, BETO));
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/sections/101/transfer/", {
      method: "POST",
      body: { professor: 11 },
    });
  });

  it("no traspasa si se cancela la confirmación", async () => {
    apiFetch.mockResolvedValueOnce(STAFF);
    const onTransferred = renderTable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: /^Traspasar la sección/ }));
    await screen.findByText("Beto Soto · beto@prueba.cl");
    fireEvent.change(screen.getByLabelText("Nuevo profesor de la sección 1"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar traspaso" }));
    answerDialog("Cancelar");

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(onTransferred).not.toHaveBeenCalled();
  });

  it("muestra el error de la API si no se puede traspasar", async () => {
    apiFetch
      .mockResolvedValueOnce(STAFF)
      .mockRejectedValueOnce(Object.assign(new Error("409"), { status: 409, data: { detail: "La sección está desactivada." } }));
    const onTransferred = renderTable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: /^Traspasar la sección/ }));
    await screen.findByText("Beto Soto · beto@prueba.cl");
    fireEvent.change(screen.getByLabelText("Nuevo profesor de la sección 1"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar traspaso" }));
    answerDialog("Traspasar sección");

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
    expect(onTransferred).not.toHaveBeenCalled();
  });

  it("avisa cuando no hay otro profesor en la planta", async () => {
    apiFetch.mockResolvedValueOnce([{ id: 1, professor: ANA }]);
    renderTable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: /^Traspasar la sección/ }));

    expect(await screen.findByText("No hay otros profesores")).toBeTruthy();
  });

  it("cancelar cierra la elección sin hacer nada", async () => {
    apiFetch.mockResolvedValueOnce(STAFF);
    renderTable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: /^Traspasar la sección/ }));
    // Al abrir, el foco va al selector del nuevo profesor.
    expect(document.activeElement).toBe(screen.getByLabelText("Nuevo profesor de la sección 1"));
    await screen.findByText("Beto Soto · beto@prueba.cl");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(screen.getByRole("button", { name: /^Traspasar la sección/ })).toBeTruthy();
    // Al cerrar, el foco vuelve a «Traspasar».
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Traspasar la sección 1" }));
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("no traspasa sin elegir: el selector es obligatorio y el botón queda habilitado", async () => {
    apiFetch.mockResolvedValueOnce(STAFF);
    renderTable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: /^Traspasar la sección/ }));
    await screen.findByText("Beto Soto · beto@prueba.cl");
    const submit = screen.getByRole("button", { name: "Confirmar traspaso" });

    expect(submit.disabled).toBe(false);
    expect(screen.getByLabelText("Nuevo profesor de la sección 1").required).toBe(true);
    fireEvent.click(submit);
    expect(screen.queryByRole("dialog")).toBeNull();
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

    expect(screen.getAllByRole("button", { name: /^Editar cupos de la sección/ })).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Editar cupos de la sección 2" }).textContent).toBe("Editar");
  });

  it("sin permiso para editar no muestra la columna ni los botones", () => {
    renderTable([section(1)]);

    expect(screen.queryByText("Editar")).toBeNull();
  });

  it("con permiso para editar pero no para traspasar, muestra solo Editar", () => {
    renderEditable([section(1)]);

    expect(screen.getByRole("button", { name: /^Editar cupos de la sección/ })).toBeTruthy();
    expect(screen.queryByText("Traspasar")).toBeNull();
  });

  it("abre el campo con los cupos actuales y cancelar lo cierra sin llamar a la API", () => {
    renderEditable([section(1, { capacity: 30 })]);

    fireEvent.click(screen.getByRole("button", { name: /^Editar cupos de la sección/ }));

    expect(screen.getByLabelText("Cupos de la sección 1").value).toBe("30");
    expect(document.activeElement).toBe(screen.getByLabelText("Cupos de la sección 1"));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByLabelText("Cupos de la sección 1")).toBeNull();
    expect(screen.getByRole("button", { name: /^Editar cupos de la sección/ })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Editar cupos de la sección 1" }));
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("guarda los cupos nuevos y avisa con la sección que responde la API", async () => {
    const edited = section(2, { capacity: 60 });
    apiFetch.mockResolvedValueOnce(edited);
    const onEdited = renderEditable([section(1), section(2)]);

    fireEvent.click(screen.getAllByRole("button", { name: /^Editar cupos de la sección/ })[1]);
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

    fireEvent.click(screen.getByRole("button", { name: /^Editar cupos de la sección/ }));
    fireEvent.change(screen.getByLabelText("Cupos de la sección 1"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(await screen.findByText("Los cupos no pueden ser menos que los alumnos inscritos (12).")).toBeTruthy();
    // El mensaje queda asociado al campo, que se marca inválido.
    const input = screen.getByRole("spinbutton", {
      name: "Cupos de la sección 1",
      description: "Los cupos no pueden ser menos que los alumnos inscritos (12).",
    });
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(onEdited).not.toHaveBeenCalled();
  });

  it("muestra el mensaje de la API si la sección no se puede editar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(409, { detail: "La carrera está desactivada." }));
    renderEditable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: /^Editar cupos de la sección/ }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(await screen.findByText("La carrera está desactivada.")).toBeTruthy();
  });

  it("no envía dos veces mientras se guarda", async () => {
    let resolve;
    apiFetch.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    renderEditable([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: /^Editar cupos de la sección/ }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(screen.getByRole("button", { name: "Guardar" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    resolve(section(1));
    await waitFor(() => expect(screen.getByRole("button", { name: /^Editar cupos de la sección/ })).toBeTruthy());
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
    expect(document.activeElement).toBe(screen.getByLabelText("Cupos de la nueva sección"));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByRole("button", { name: "Agregar sección" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Agregar sección" }));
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

function renderManaged(sections, { onEdited = vi.fn(), onDeleted = vi.fn() } = {}) {
  render(<SectionsTable sections={sections} canEdit onEdited={onEdited} onDeleted={onDeleted} />);
  return { onEdited, onDeleted };
}

function deleteButton(number) {
  return within(row(String(number))).getByRole("button", { name: /^Eliminar la sección/ });
}

describe("SectionsTable: desactivar, reactivar y eliminar (E2-14)", () => {
  it("con permiso para editar muestra las columnas y, sin él, no", () => {
    renderManaged([section(1), section(2, { is_active: false })]);

    expect(screen.getByRole("columnheader", { name: "Acciones" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Desactivar la sección 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reactivar la sección 2" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /^Eliminar la sección/ })).toHaveLength(2);

    cleanup();
    renderTable([section(1)]);
    expect(screen.queryByRole("button", { name: /^Desactivar la sección/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Eliminar la sección/ })).toBeNull();
  });

  it("desactiva tras confirmar y avisa con la sección que responde la API", async () => {
    const deactivated = section(2, { is_active: false });
    apiFetch.mockResolvedValueOnce(deactivated);
    const { onEdited } = renderManaged([section(1), section(2)]);

    fireEvent.click(within(row("2")).getByRole("button", { name: /^Desactivar la sección/ }));
    expect(
      within(dialog()).getByText("¿Desactivar la sección 2? No admitirá nuevas inscripciones ni asignaciones."),
    ).toBeTruthy();
    answerDialog("Desactivar sección");

    await waitFor(() => expect(onEdited).toHaveBeenCalledWith(deactivated));
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/sections/102/deactivate/", { method: "POST" });
  });

  it("no desactiva si se cancela la confirmación", () => {
    const { onEdited } = renderManaged([section(1)]);

    fireEvent.click(screen.getByRole("button", { name: /^Desactivar la sección/ }));
    answerDialog("Cancelar");

    expect(apiFetch).not.toHaveBeenCalled();
    expect(onEdited).not.toHaveBeenCalled();
  });

  it("reactiva sin pedir confirmación", async () => {
    const activated = section(1);
    apiFetch.mockResolvedValueOnce(activated);
    const { onEdited } = renderManaged([section(1, { is_active: false })]);

    fireEvent.click(screen.getByRole("button", { name: /^Reactivar la sección/ }));

    await waitFor(() => expect(onEdited).toHaveBeenCalledWith(activated));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/sections/101/activate/", { method: "POST" });
  });

  it("solo habilita eliminar la última sección si está desactivada", () => {
    renderManaged([section(1), section(2, { is_active: false }), section(3)]);

    expect(deleteButton(1).disabled).toBe(true);
    expect(deleteButton(1).title).toBe("Primero desactívala para poder eliminarla.");
    // El motivo también es la descripción accesible del botón, no solo su title.
    expect(
      within(row("1")).getByRole("button", {
        name: "Eliminar la sección 1",
        description: "Primero desactívala para poder eliminarla.",
      }),
    ).toBeTruthy();
    expect(deleteButton(2).disabled).toBe(true);
    expect(deleteButton(2).title).toBe("Solo se puede eliminar la última sección (la 3).");
    expect(deleteButton(3).disabled).toBe(true);
    expect(deleteButton(3).title).toBe("Primero desactívala para poder eliminarla.");
  });

  it("habilita eliminar la última sección desactivada, también la 1 si es la única", () => {
    renderManaged([section(1), section(2, { is_active: false })]);
    expect(deleteButton(2).disabled).toBe(false);
    expect(deleteButton(2).title).toBe("");

    cleanup();
    renderManaged([section(1, { is_active: false })]);
    expect(deleteButton(1).disabled).toBe(false);
  });

  it("calcula la última sección en cada período, como la API", () => {
    const otherPeriod = { id: 21, code: "2027-10" };
    renderManaged([
      section(1, { is_active: false }),
      section(2, { is_active: false }),
      { ...section(1, { is_active: false, academic_period: otherPeriod }), id: 201 },
    ]);
    const [first, second, otherFirst] = screen.getAllByRole("button", { name: /^Eliminar la sección/ });

    expect(first.disabled).toBe(true);
    expect(first.title).toBe("Solo se puede eliminar la última sección (la 2).");
    expect(second.disabled).toBe(false);
    expect(otherFirst.disabled).toBe(false);
  });

  it("elimina tras confirmar y avisa con el id de la sección", async () => {
    apiFetch.mockResolvedValueOnce(null);
    const { onDeleted } = renderManaged([section(1), section(2, { is_active: false })]);

    fireEvent.click(deleteButton(2));
    expect(within(dialog()).getByText("¿Eliminar la sección 2? Esta acción no se puede deshacer.")).toBeTruthy();
    answerDialog("Eliminar sección");

    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(102));
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/sections/102/", { method: "DELETE" });
  });

  it("no elimina si se cancela la confirmación", () => {
    const { onDeleted } = renderManaged([section(1, { is_active: false })]);

    fireEvent.click(deleteButton(1));
    answerDialog("Cancelar");

    expect(apiFetch).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("muestra el mensaje de la API y no quita la fila si no se puede eliminar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(409, { detail: "La sección tiene datos asociados; no se puede eliminar." }));
    const { onDeleted } = renderManaged([section(1, { is_active: false })]);

    fireEvent.click(deleteButton(1));
    answerDialog("Eliminar sección");

    expect(await screen.findByText("La sección tiene datos asociados; no se puede eliminar.")).toBeTruthy();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("muestra el mensaje de la API si no se puede reactivar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(409, { detail: "La carrera está desactivada." }));
    const { onEdited } = renderManaged([section(1, { is_active: false })]);

    fireEvent.click(screen.getByRole("button", { name: /^Reactivar la sección/ }));

    expect(await screen.findByText("La carrera está desactivada.")).toBeTruthy();
    expect(onEdited).not.toHaveBeenCalled();
  });

  it("no envía dos veces mientras espera la respuesta", async () => {
    let resolve;
    apiFetch.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    renderManaged([section(1), section(2)]);

    fireEvent.click(within(row("2")).getByRole("button", { name: /^Desactivar la sección/ }));
    answerDialog("Desactivar sección");

    for (const button of screen.getAllByRole("button", { name: /^Desactivar la sección/ })) {
      expect(button.disabled).toBe(true);
      fireEvent.click(button);
    }
    expect(apiFetch).toHaveBeenCalledTimes(1);
    resolve(section(2, { is_active: false }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^Desactivar la sección/ })[0].disabled).toBe(false));
  });
});
