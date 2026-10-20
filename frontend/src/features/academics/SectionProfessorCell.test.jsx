import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import SectionProfessorCell from "./SectionProfessorCell";
import useTeachingStaff from "./useTeachingStaff";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const ANA = { id: 3, email: "ana@prueba.cl", full_name: "Ana Rojas" };
const BETO = { id: 4, email: "beto@prueba.cl", full_name: "Beto Soto" };
const STAFF = [
  { id: 7, professor: ANA },
  { id: 8, professor: BETO },
];

function section(fields) {
  return {
    id: 5,
    number: 1,
    is_active: true,
    professor: null,
    course: { id: 1, code: "ICC4204", name: "Ingeniería de Software", is_active: true },
    ...fields,
  };
}

function renderCell({ staff = STAFF, onAssigned = vi.fn(), ...fields } = {}) {
  render(<SectionProfessorCell section={section(fields)} staff={staff} onAssigned={onAssigned} />);
  return onAssigned;
}

function openEditor(name) {
  fireEvent.click(screen.getByRole("button", { name }));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("SectionProfessorCell (E2-15)", () => {
  it("ofrece Asignar si la sección no tiene profesor", () => {
    renderCell();

    expect(screen.getByRole("button", { name: "Asignar profesor de ICC4204 · sección 1" })).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("ofrece Cambiar si ya tiene profesor", () => {
    renderCell({ professor: ANA });

    expect(screen.getByRole("button", { name: "Cambiar profesor de ICC4204 · sección 1" })).toBeTruthy();
  });

  it("no ofrece nada en una sección desactivada", () => {
    renderCell({ is_active: false });

    expect(screen.queryByRole("button")).toBeNull();
  });

  it("espera a que cargue la planta antes de dejar elegir", () => {
    renderCell({ staff: null });

    expect(screen.getByRole("button", { name: /Asignar profesor/ }).disabled).toBe(true);
  });

  it("ofrece a los profesores de la planta con su nombre y correo", () => {
    renderCell();

    openEditor(/Asignar profesor/);

    expect(screen.getByRole("option", { name: "Ana Rojas · ana@prueba.cl" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Beto Soto · beto@prueba.cl" })).toBeTruthy();
  });

  it("al cambiar, no ofrece de nuevo al profesor actual", () => {
    renderCell({ professor: ANA });

    openEditor(/Cambiar profesor/);

    expect(screen.queryByRole("option", { name: /Ana Rojas/ })).toBeNull();
    expect(screen.getByRole("option", { name: /Beto Soto/ })).toBeTruthy();
  });

  it("avisa si la planta está vacía y no deja guardar", () => {
    renderCell({ staff: [] });

    openEditor(/Asignar profesor/);

    expect(screen.getByRole("option", { name: "No hay profesores en la planta docente" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Guardar" }).disabled).toBe(true);
  });

  it("al cambiar, avisa que no hay otros profesores si el único de la planta es el actual", () => {
    renderCell({ professor: ANA, staff: [{ id: 7, professor: ANA }] });

    openEditor(/Cambiar profesor/);

    expect(screen.getByRole("option", { name: "No hay otros profesores en la planta docente" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Guardar" }).disabled).toBe(true);
  });

  it("no guarda sin elegir un profesor: el selector es obligatorio y Guardar queda habilitado", () => {
    renderCell();

    openEditor(/Asignar profesor/);
    const save = screen.getByRole("button", { name: "Guardar" });

    expect(save.disabled).toBe(false);
    expect(screen.getByRole("combobox").required).toBe(true);
    fireEvent.click(save);
    expect(apiFetch).not.toHaveBeenCalled();
    expect(screen.getByRole("combobox")).toBeTruthy();
  });

  it("al abrir lleva el foco al selector y al cancelar lo devuelve al botón", () => {
    renderCell();

    openEditor(/Asignar profesor/);
    expect(document.activeElement).toBe(screen.getByRole("combobox"));

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Asignar profesor/ }));
  });

  it("guarda con un PUT al profesor elegido, avisa con la respuesta y cierra el selector", async () => {
    apiFetch.mockResolvedValueOnce({ id: 5, professor: BETO });
    const onAssigned = renderCell();

    openEditor(/Asignar profesor/);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(BETO.id) } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(onAssigned).toHaveBeenCalledWith(BETO));
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/sections/5/professor/", {
      method: "PUT",
      body: { professor: 4 },
    });
    expect(screen.queryByRole("combobox")).toBeNull();
    // Al cerrarse, el foco vuelve al botón que lo abrió.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /profesor de ICC4204/ })));
  });

  it("al cambiar, reemplaza al profesor actual por el elegido", async () => {
    apiFetch.mockResolvedValueOnce({ id: 5, professor: BETO });
    const onAssigned = renderCell({ professor: ANA });

    openEditor(/Cambiar profesor/);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(BETO.id) } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(onAssigned).toHaveBeenCalledWith(BETO));
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/sections/5/professor/", {
      method: "PUT",
      body: { professor: 4 },
    });
  });

  it("deshabilita Guardar mientras se envía, para que un doble clic no repita el PUT", async () => {
    let finish;
    apiFetch.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    renderCell();

    openEditor(/Asignar profesor/);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(ANA.id) } });
    const save = screen.getByRole("button", { name: "Guardar" });
    fireEvent.click(save);
    fireEvent.click(save);

    await waitFor(() => expect(save.disabled).toBe(true));
    expect(apiFetch).toHaveBeenCalledTimes(1);

    finish({ id: 5, professor: ANA });
    await waitFor(() => expect(screen.queryByRole("combobox")).toBeNull());
  });

  it("muestra el error de la API bajo el selector y lo deja abierto", async () => {
    apiFetch.mockRejectedValueOnce(
      Object.assign(new Error("400"), {
        status: 400,
        data: { professor: ["Este profesor no pertenece a la planta docente de la carrera."] },
      }),
    );
    const onAssigned = renderCell();

    openEditor(/Asignar profesor/);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(ANA.id) } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(await screen.findByText("Este profesor no pertenece a la planta docente de la carrera.")).toBeTruthy();
    expect(onAssigned).not.toHaveBeenCalled();
    // El error queda asociado al selector.
    const select = screen.getByRole("combobox", {
      description: "Este profesor no pertenece a la planta docente de la carrera.",
    });
    expect(select.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("button", { name: "Guardar" }).disabled).toBe(false);
  });

  it("muestra el detail de la API si la sección se desactivó mientras tanto (409)", async () => {
    apiFetch.mockRejectedValueOnce(
      Object.assign(new Error("409"), { status: 409, data: { detail: "La sección está desactivada." } }),
    );
    renderCell();

    openEditor(/Asignar profesor/);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(ANA.id) } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
  });

  it("usa un mensaje general si la API no responde con detalle", async () => {
    apiFetch.mockRejectedValueOnce(new Error("red"));
    renderCell();

    openEditor(/Asignar profesor/);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(ANA.id) } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(await screen.findByText("No se pudo asignar al profesor.")).toBeTruthy();
  });

  it("Cancelar cierra el selector sin llamar a la API", () => {
    renderCell();

    openEditor(/Asignar profesor/);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(ANA.id) } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(apiFetch).not.toHaveBeenCalled();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByRole("button", { name: /Asignar profesor/ })).toBeTruthy();
  });

  it("no arrastra la elección ni el error al volver a abrir el selector", async () => {
    apiFetch.mockRejectedValueOnce(new Error("red"));
    renderCell();
    openEditor(/Asignar profesor/);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(ANA.id) } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await screen.findByText("No se pudo asignar al profesor.");

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    openEditor(/Asignar profesor/);

    expect(screen.queryByText("No se pudo asignar al profesor.")).toBeNull();
    expect(screen.getByRole("combobox").value).toBe("");
  });
});

describe("useTeachingStaff (E2-15)", () => {
  it("carga la planta una sola vez", async () => {
    apiFetch.mockResolvedValueOnce(STAFF);

    const { result } = renderHook(() => useTeachingStaff());

    expect(result.current.staff).toBeNull();
    await waitFor(() => expect(result.current.staff).toEqual(STAFF));
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/my-program/staff/");
  });

  it("no pide nada si no está habilitado (SuperAdmin)", () => {
    const { result } = renderHook(() => useTeachingStaff(false));

    expect(apiFetch).not.toHaveBeenCalled();
    expect(result.current.staff).toBeNull();
  });

  it("informa si no se pudo cargar", async () => {
    apiFetch.mockRejectedValueOnce(new Error("500"));

    const { result } = renderHook(() => useTeachingStaff());

    await waitFor(() => expect(result.current.error).toBe("No se pudo cargar la planta docente."));
    expect(result.current.staff).toBeNull();
  });
});
