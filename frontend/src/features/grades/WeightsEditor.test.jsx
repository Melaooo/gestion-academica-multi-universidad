import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import WeightsEditor from "./WeightsEditor";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

// Editor de ponderaciones (E6-05), solo: los casos que la pantalla de evaluaciones no alcanza.
const URL = "/api/grades/my-sections/5/weights/";
const CONTROL = { id: 1, name: "Control 1", date: null, weight: "100.00" };
const EXAMEN = { id: 2, name: "Examen", date: null, weight: null };

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const input = (name) => screen.getByRole("spinbutton", { name: `Ponderación de ${name} (%)` });

describe("WeightsEditor: casos de borde", () => {
  it("no envía mientras las ponderaciones no suman 100 %", () => {
    const { container } = render(<WeightsEditor url={URL} evaluations={[{ ...CONTROL, weight: "30.00" }]} onSaved={vi.fn()} />);

    fireEvent.submit(container.querySelector("form"));

    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("una evaluación que llegó después parte vacía y se envía sin ponderación", async () => {
    const onSaved = vi.fn();
    apiFetch.mockResolvedValue({ evaluations: [] });
    const { rerender } = render(<WeightsEditor url={URL} evaluations={[CONTROL]} onSaved={onSaved} />);

    rerender(<WeightsEditor url={URL} evaluations={[CONTROL, EXAMEN]} onSaved={onSaved} />);
    expect(input("Examen").value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Guardar ponderaciones" }));

    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(apiFetch).toHaveBeenCalledWith(URL, {
      method: "PUT",
      body: { weights: [{ evaluation: 1, weight: 100 }, { evaluation: 2, weight: null }] },
    });
  });

  it("si la API no dice por qué no guardó, muestra un mensaje general", async () => {
    apiFetch.mockRejectedValue(Object.assign(new Error("offline"), { status: undefined }));
    render(<WeightsEditor url={URL} evaluations={[CONTROL]} onSaved={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Guardar ponderaciones" }));

    expect(await screen.findByText("No se pudieron guardar las ponderaciones.")).toBeTruthy();
  });
});
