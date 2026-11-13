import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import ScopeFilters from "./ScopeFilters";

const PERIODS = [
  { id: 2, code: "2026-2" },
  { id: 1, code: "2026-1" },
];
const UNIVERSITIES = [
  { id: 1, name: "Universidad de Prueba", is_active: true },
  { id: 2, name: "Universidad Cerrada", is_active: false },
];

function optionLabels(select) {
  return within(select).getAllByRole("option").map((option) => option.textContent);
}

afterEach(cleanup);

describe("ScopeFilters", () => {
  it("sin universidades muestra solo el período, con «Todos los períodos»", () => {
    render(<ScopeFilters periods={PERIODS} period="2" onPeriodChange={() => {}} />);

    expect(optionLabels(screen.getByLabelText("Período"))).toEqual(["Todos los períodos", "2026-2", "2026-1"]);
    expect(screen.queryByLabelText("Universidad")).toBeNull();
  });

  it("con allowAll={false} no ofrece «Todos los períodos» (E10-04)", () => {
    render(<ScopeFilters periods={PERIODS} period="2" onPeriodChange={() => {}} allowAll={false} />);

    expect(optionLabels(screen.getByLabelText("Período"))).toEqual(["2026-2", "2026-1"]);
  });

  it("avisa el período elegido", () => {
    const onPeriodChange = vi.fn();
    render(<ScopeFilters periods={PERIODS} period="2" onPeriodChange={onPeriodChange} />);

    fireEvent.change(screen.getByLabelText("Período"), { target: { value: "1" } });

    expect(onPeriodChange).toHaveBeenCalledWith("1");
  });

  it("sin períodos ni universidades no muestra nada", () => {
    const { container } = render(<ScopeFilters periods={[]} period="" onPeriodChange={() => {}} />);

    expect(container.innerHTML).toBe("");
  });

  it("el SuperAdmin sin universidad ve el período deshabilitado a la izquierda de la universidad", () => {
    render(
      <ScopeFilters
        periods={null}
        period=""
        onPeriodChange={() => {}}
        universities={UNIVERSITIES}
        university=""
        onUniversityChange={() => {}}
      />,
    );

    const selects = screen.getAllByRole("combobox");
    expect(selects.map((select) => select.id)).toEqual([
      screen.getByLabelText("Período").id,
      screen.getByLabelText("Universidad").id,
    ]);
    expect(screen.getByLabelText("Período").disabled).toBe(true);
    expect(screen.getByLabelText("Universidad").value).toBe("");
  });

  it("marca las universidades desactivadas y avisa la elegida", () => {
    const onUniversityChange = vi.fn();
    render(
      <ScopeFilters
        periods={PERIODS}
        period="2"
        onPeriodChange={() => {}}
        universities={UNIVERSITIES}
        university="1"
        onUniversityChange={onUniversityChange}
      />,
    );

    const select = screen.getByLabelText("Universidad");
    expect(optionLabels(select)).toEqual([
      "Elige una universidad",
      "Universidad de Prueba",
      "Universidad Cerrada (desactivada)",
    ]);
    expect(screen.getByLabelText("Período").disabled).toBe(false);

    fireEvent.change(select, { target: { value: "2" } });

    expect(onUniversityChange).toHaveBeenCalledWith("2");
  });
});
