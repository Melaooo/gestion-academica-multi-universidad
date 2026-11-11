import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import ReadOnlyNotice, { isEditable } from "./ReadOnlyNotice";

afterEach(cleanup);

describe("ReadOnlyNotice (E7-05)", () => {
  it("una sección activa con el acta abierta se puede editar y no muestra aviso", () => {
    const section = { is_active: true, record_closed: false };
    render(<ReadOnlyNotice section={section}>Detalle</ReadOnlyNotice>);

    expect(isEditable(section)).toBe(true);
    expect(screen.queryByText("Detalle")).toBeNull();
  });

  it("con el acta cerrada es de solo lectura y lo dice", () => {
    const section = { is_active: true, record_closed: true };
    render(<ReadOnlyNotice section={section}>Detalle</ReadOnlyNotice>);

    expect(isEditable(section)).toBe(false);
    expect(screen.getByText("El acta de la sección está cerrada.")).toBeTruthy();
  });

  it("una sección desactivada lo dice aunque el acta también esté cerrada", () => {
    render(<ReadOnlyNotice section={{ is_active: false, record_closed: true }}>Detalle</ReadOnlyNotice>);

    expect(screen.getByText("La sección está desactivada.")).toBeTruthy();
  });
});
