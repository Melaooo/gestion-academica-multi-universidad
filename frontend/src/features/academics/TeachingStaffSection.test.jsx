import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import TeachingStaffSection from "./TeachingStaffSection";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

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

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("TeachingStaffSection (E2-09)", () => {
  it("lista la planta con nombre y correo, y ofrece a los candidatos", async () => {
    mockApi({ staff: [{ id: 7, professor: ANA }], candidates: [BETO] });

    render(<TeachingStaffSection />);

    const row = (await screen.findByText("Ana Rojas")).closest("tr");
    expect(within(row).getByText("ana@prueba.cl")).toBeTruthy();
    expect(screen.getByRole("option", { name: "Beto Soto · beto@prueba.cl" })).toBeTruthy();
  });

  it("avisa si la planta está vacía", async () => {
    mockApi({ candidates: [ANA] });

    render(<TeachingStaffSection />);

    expect(await screen.findByText("Todavía no hay profesores en la planta docente.")).toBeTruthy();
  });

  it("avisa si no hay profesores para agregar y no deja enviar", async () => {
    mockApi({ staff: [{ id: 7, professor: ANA }] });

    render(<TeachingStaffSection />);

    expect(await screen.findByRole("option", { name: "No hay profesores para agregar" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Agregar a la planta" }).disabled).toBe(true);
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
    fireEvent.change(await screen.findByLabelText("Profesor"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar a la planta" }));

    expect(await screen.findByText("Ana Rojas")).toBeTruthy();
    expect(onPost).toHaveBeenCalledWith({ professor: 3 });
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
    fireEvent.change(await screen.findByLabelText("Profesor"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar a la planta" }));

    expect(await screen.findByText("Este profesor ya está en la planta docente de esta carrera.")).toBeTruthy();
  });
});

describe("TeachingStaffSection (E2-10)", () => {
  it("quita al profesor tras confirmar, avisando que no se borra su cuenta", async () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal("confirm", confirm);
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
    fireEvent.click(await screen.findByRole("button", { name: "Quitar" }));

    await waitFor(() => expect(screen.queryByText("Ana Rojas")).toBeNull());
    expect(onDelete).toHaveBeenCalledWith("/api/academics/my-program/staff/7/");
    expect(confirm.mock.calls[0][0]).toContain("Su cuenta no se elimina.");
  });

  it("deshabilita Quitar mientras se envía, para que un doble clic no repita el DELETE", async () => {
    vi.stubGlobal("confirm", vi.fn(() => true));
    let finish;
    const onDelete = vi.fn(() => new Promise((resolve) => (finish = resolve)));
    mockApi({ staff: [{ id: 7, professor: ANA }], onDelete });

    render(<TeachingStaffSection />);
    const button = await screen.findByRole("button", { name: "Quitar" });
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(button.disabled).toBe(true));
    expect(onDelete).toHaveBeenCalledTimes(1);

    finish(null);
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it("no quita al profesor si no se confirma", async () => {
    vi.stubGlobal("confirm", vi.fn(() => false));
    const onDelete = vi.fn();
    mockApi({ staff: [{ id: 7, professor: ANA }], onDelete });

    render(<TeachingStaffSection />);
    fireEvent.click(await screen.findByRole("button", { name: "Quitar" }));

    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByText("Ana Rojas")).toBeTruthy();
  });
});
