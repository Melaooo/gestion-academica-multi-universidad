import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import TeachingStaffSection from "./TeachingStaffSection";
import { answerDialog, dialog, installDialogMock } from "./testUtils";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

installDialogMock();

const STAFF_URL = "/api/academics/my-program/staff/";
const CANDIDATES_URL = "/api/academics/my-program/staff/candidates/";

const ANA = { id: 3, email: "ana@prueba.cl", full_name: "Ana Rojas" };
const BETO = { id: 4, email: "beto@prueba.cl", full_name: "Beto Soto" };

// Responde según la URL, como la API: la planta, los candidatos y las acciones.
function mockApi({ staff = [], candidates = [], onPost, onDelete } = {}) {
  apiFetch.mockImplementation((url, options = {}) => {
    if (options.method === "POST") return onPost(options.body);
    if (options.method === "DELETE") return onDelete(url);
    if (url === STAFF_URL) return Promise.resolve(staff);
    if (url === CANDIDATES_URL) return Promise.resolve(candidates);
    return Promise.reject(new Error(`URL inesperada: ${url}`));
  });
}

// La tabla de la planta y la de los candidatos, por su caption.
function staffTable() {
  return screen.getByRole("table", { name: "Planta docente" });
}

function candidatesTable() {
  return screen.getByRole("table", { name: "Profesores para agregar" });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("TeachingStaffSection (E2-09)", () => {
  it("lista la planta con nombre y correo, y ofrece a los candidatos", async () => {
    mockApi({ staff: [{ id: 7, professor: ANA }], candidates: [BETO] });

    render(<TeachingStaffSection />);

    const row = (await screen.findByText("Ana Rojas")).closest("tr");
    expect(within(staffTable()).getByText("Ana Rojas")).toBeTruthy();
    expect(within(row).getByText("ana@prueba.cl")).toBeTruthy();
    expect(within(candidatesTable()).getByText("Beto Soto")).toBeTruthy();
    expect(within(candidatesTable()).getByRole("button", { name: "Agregar a beto@prueba.cl" })).toBeTruthy();
  });

  it("avisa si la planta está vacía", async () => {
    mockApi({ candidates: [ANA] });

    render(<TeachingStaffSection />);

    expect(await screen.findByText("Todavía no hay profesores en la planta docente.")).toBeTruthy();
  });

  it("avisa si no hay profesores para agregar y no ofrece agregar", async () => {
    mockApi({ staff: [{ id: 7, professor: ANA }] });

    render(<TeachingStaffSection />);

    expect(await screen.findByText("No hay profesores para agregar.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Agregar a/ })).toBeNull();
  });

  it("el buscador filtra a los candidatos por nombre o correo", async () => {
    mockApi({ candidates: [ANA, BETO] });

    render(<TeachingStaffSection />);
    const search = await screen.findByRole("searchbox", { name: "Buscar profesores para agregar" });

    fireEvent.change(search, { target: { value: "rojas" } });
    expect(within(candidatesTable()).getByText("Ana Rojas")).toBeTruthy();
    expect(screen.queryByText("Beto Soto")).toBeNull();

    fireEvent.change(search, { target: { value: "nadie" } });
    expect(screen.getByText("Ningún profesor coincide con la búsqueda.")).toBeTruthy();
  });

  it("avisa si no se pudo cargar", async () => {
    apiFetch.mockRejectedValue(Object.assign(new Error("500"), { status: 500 }));

    render(<TeachingStaffSection />);

    expect(await screen.findByText("No se pudo cargar la planta docente.")).toBeTruthy();
  });

  it("agrega al profesor elegido y vuelve a cargar la planta", async () => {
    let staff = [];
    let candidates = [ANA];
    const onPost = vi.fn(() => {
      staff = [{ id: 7, professor: ANA }];
      candidates = [];
      return Promise.resolve(staff[0]);
    });
    apiFetch.mockImplementation((url, options = {}) => {
      if (options.method === "POST") return onPost(options.body);
      return Promise.resolve(url === STAFF_URL ? staff : candidates);
    });

    render(<TeachingStaffSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Agregar a ana@prueba.cl" }));

    expect(await within(await screen.findByRole("table", { name: "Planta docente" })).findByText("Ana Rojas")).toBeTruthy();
    expect(onPost).toHaveBeenCalledWith({ professor: 3 });
    expect(screen.getByText("No hay profesores para agregar.")).toBeTruthy();
    // Se anuncia el resultado y, como la fila del candidato desaparece, el foco pasa al buscador.
    expect(screen.getByText("Se agregó a Ana Rojas a la planta docente.").closest('[role="status"]')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Buscar profesores para agregar" })));
  });

  it("muestra a lo más 50 candidatos y avisa que el buscador acota la lista", async () => {
    const many = Array.from({ length: 75 }, (_, i) => ({ id: 100 + i, email: `p${i}@prueba.cl`, full_name: `Profesor ${i}` }));
    mockApi({ candidates: many });

    render(<TeachingStaffSection />);

    const table = await screen.findByRole("table", { name: "Profesores para agregar" });
    expect(within(table).getAllByRole("button", { name: /^Agregar a/ })).toHaveLength(50);
    expect(screen.getByText("Mostrando 50 de 75 · busca para acotar").getAttribute("role")).toBe("status");
  });

  it("muestra el error de la API si no se puede agregar", async () => {
    mockApi({
      candidates: [ANA],
      onPost: () =>
        Promise.reject(
          Object.assign(new Error("400"), {
            status: 400,
            data: { professor: ["Este profesor ya está en la planta docente de esta carrera."] },
          }),
        ),
    });

    render(<TeachingStaffSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Agregar a ana@prueba.cl" }));

    expect(await screen.findByText("Este profesor ya está en la planta docente de esta carrera.")).toBeTruthy();
  });
});

describe("TeachingStaffSection (E2-10)", () => {
  it("quita al profesor tras confirmar, avisando que no se borra su cuenta", async () => {
    let staff = [{ id: 7, professor: ANA }];
    const onDelete = vi.fn(() => {
      staff = [];
      return Promise.resolve(null);
    });
    apiFetch.mockImplementation((url, options = {}) => {
      if (options.method === "DELETE") return onDelete(url);
      return Promise.resolve(url === STAFF_URL ? staff : []);
    });

    render(<TeachingStaffSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Quitar a ana@prueba.cl" }));
    expect(dialog().textContent).toContain("Su cuenta no se elimina.");
    answerDialog("Quitar de la planta");

    await waitFor(() => expect(screen.queryByText("Ana Rojas")).toBeNull());
    expect(onDelete).toHaveBeenCalledWith("/api/academics/my-program/staff/7/");
    // Se anuncia el resultado y, como la fila desaparece, el foco pasa al título de la planta.
    expect(screen.getByText("Se quitó a Ana Rojas de la planta docente.").closest('[role="status"]')).toBeTruthy();
    await waitFor(() => expect(document.activeElement.closest("h2").textContent).toBe("Planta docente"));
  });

  it("deshabilita Quitar mientras se envía, para que un doble clic no repita el DELETE", async () => {
    let finish;
    const onDelete = vi.fn(() => new Promise((resolve) => (finish = resolve)));
    mockApi({ staff: [{ id: 7, professor: ANA }], onDelete });

    render(<TeachingStaffSection />);
    const button = await screen.findByRole("button", { name: "Quitar a ana@prueba.cl" });
    fireEvent.click(button);
    answerDialog("Quitar de la planta");
    fireEvent.click(button);

    await waitFor(() => expect(button.disabled).toBe(true));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();

    finish(null);
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it("no quita al profesor si no se confirma", async () => {
    const onDelete = vi.fn();
    mockApi({ staff: [{ id: 7, professor: ANA }], onDelete });

    render(<TeachingStaffSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Quitar a ana@prueba.cl" }));
    answerDialog("Cancelar");

    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByText("Ana Rojas")).toBeTruthy();
  });
});
