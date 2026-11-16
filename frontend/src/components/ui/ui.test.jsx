import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Avatar, ConfirmDialog, DataTable, FormError, Toggle, focusFirstError, initialsOf } from "./index";

// jsdom no implementa showModal ni close: sin el atributo open, el diálogo queda oculto.
const originalShowModal = HTMLDialogElement.prototype.showModal;
const originalClose = HTMLDialogElement.prototype.close;
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
  };
});

afterEach(() => {
  cleanup();
  HTMLDialogElement.prototype.showModal = originalShowModal;
  HTMLDialogElement.prototype.close = originalClose;
});

describe("ConfirmDialog", () => {
  function Harness({ tone }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Eliminar curso
        </button>
        <ConfirmDialog
          open={open}
          title="¿Eliminar ICC4204?"
          description="Se borran sus secciones."
          confirmLabel="Eliminar"
          tone={tone}
          onConfirm={() => setOpen(false)}
          onCancel={() => setOpen(false)}
        />
      </>
    );
  }

  it("con tono danger enfoca Cancelar y devuelve el foco a quien lo abrió", () => {
    render(<Harness tone="danger" />);
    const opener = screen.getByRole("button", { name: "Eliminar curso" });
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole("dialog", { name: "¿Eliminar ICC4204?" });
    expect(within(dialog).getByRole("button", { name: "Cancelar" })).toBe(document.activeElement);

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("con tono primario enfoca la acción principal", () => {
    render(<Harness tone="primary" />);
    fireEvent.click(screen.getByRole("button", { name: "Eliminar curso" }));
    expect(screen.getByRole("button", { name: "Eliminar" })).toBe(document.activeElement);
  });
});

describe("DataTable", () => {
  const columns = [
    { key: "name", label: "Curso", header: true },
    { key: "sections", label: "Secciones", align: "right" },
    { key: "actions", label: "" },
  ];
  const rows = [
    { id: 1, name: "ICC4204", sections: 2 },
    { id: 2, name: "ICC4203", sections: null },
  ];

  it("marca la fila seleccionada y responde al teclado", () => {
    const onRowClick = vi.fn();
    render(
      <MemoryRouter>
        <DataTable columns={columns} rows={rows} onRowClick={onRowClick} selectedKey={2} caption="Cursos" />
      </MemoryRouter>,
    );
    const [first, second] = screen.getAllByRole("row").slice(1);
    expect(second.getAttribute("aria-selected")).toBe("true");
    expect(first.getAttribute("aria-selected")).toBe("false");

    first.focus();
    fireEvent.keyDown(first, { key: "Enter" });
    expect(onRowClick).toHaveBeenCalledWith(rows[0]);
  });

  it("usa encabezado de fila, anuncia la columna sin título y el dato faltante", () => {
    render(
      <MemoryRouter>
        <DataTable columns={columns} rows={rows} caption="Cursos" />
      </MemoryRouter>,
    );
    expect(screen.getByRole("rowheader", { name: "ICC4204" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Acciones" })).toBeTruthy();
    expect(screen.getAllByText("sin dato", { exact: false }).length).toBeGreaterThan(0);
  });
});

describe("focusFirstError", () => {
  it("enfoca el primer campo inválido o, si no hay, el error general", () => {
    render(
      <form>
        <input aria-label="Nombre" />
        <input aria-label="Sigla" aria-invalid="true" />
        <FormError>No se pudo guardar.</FormError>
      </form>,
    );
    focusFirstError(document.querySelector("form"));
    expect(document.activeElement).toBe(screen.getByLabelText("Sigla"));

    screen.getByLabelText("Sigla").removeAttribute("aria-invalid");
    focusFirstError(document.querySelector("form"));
    expect(document.activeElement).toBe(screen.getByRole("alert"));
  });
});

describe("ConfirmDialog: casos de borde", () => {
  function dialogProps(overrides) {
    return { open: true, title: "¿Eliminar ICC4204?", onConfirm: vi.fn(), onCancel: vi.fn(), ...overrides };
  }

  it("Escape cancela, salvo mientras la operación está pendiente", () => {
    const onCancel = vi.fn();
    const { rerender } = render(<ConfirmDialog {...dialogProps({ onCancel, pending: true })} />);
    const escape = () => fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));

    escape();
    expect(onCancel).not.toHaveBeenCalled();

    rerender(<ConfirmDialog {...dialogProps({ onCancel, pending: false })} />);
    escape();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("si quien lo abrió ya no está, al cerrarse no intenta devolverle el foco", () => {
    function Page({ showOpener, open }) {
      return (
        <>
          {showOpener && <button type="button">Eliminar curso</button>}
          <ConfirmDialog {...dialogProps({ open })} />
        </>
      );
    }
    const { rerender } = render(<Page showOpener open={false} />);
    screen.getByRole("button", { name: "Eliminar curso" }).focus();
    rerender(<Page showOpener open />);

    rerender(<Page showOpener={false} open />);
    rerender(<Page showOpener={false} open={false} />);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("si el navegador ya lo cerró, no lo vuelve a cerrar; si ya estaba abierto, no lo vuelve a abrir", () => {
    const close = vi.spyOn(HTMLDialogElement.prototype, "close");
    const { rerender } = render(<ConfirmDialog {...dialogProps()} />);
    screen.getByRole("dialog").removeAttribute("open");
    rerender(<ConfirmDialog {...dialogProps({ open: false })} />);
    expect(close).not.toHaveBeenCalled();

    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    const openDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "open");
    Object.defineProperty(HTMLDialogElement.prototype, "open", { configurable: true, get: () => true });
    try {
      rerender(<ConfirmDialog {...dialogProps()} />);
      expect(showModal).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(HTMLDialogElement.prototype, "open", openDescriptor);
    }
  });
});

describe("DataTable: teclado en una fila", () => {
  it("solo responde a Enter o Espacio sobre la fila misma", () => {
    const onRowClick = vi.fn();
    const columns = [{ key: "name", label: "Curso" }];
    render(<DataTable columns={columns} rows={[{ id: 1, name: "ICC4204" }]} onRowClick={onRowClick} />);
    const row = screen.getAllByRole("row")[1];

    fireEvent.keyDown(row, { key: "a" });
    fireEvent.keyDown(within(row).getByText("ICC4204"), { key: "Enter" });
    expect(onRowClick).not.toHaveBeenCalled();

    fireEvent.keyDown(row, { key: " " });
    expect(onRowClick).toHaveBeenCalledTimes(1);
  });
});

describe("Avatar y Toggle: casos de borde", () => {
  it("sin nombre muestra «?», y con aria-label no se oculta a los lectores", () => {
    expect(initialsOf("")).toBe("?");
    render(<Avatar name="Ana Pérez" aria-label="Ana Pérez" />);
    expect(screen.getByLabelText("Ana Pérez").getAttribute("aria-hidden")).toBeNull();
  });

  it("un interruptor sin descripción no apunta a ninguna", () => {
    render(<Toggle label="Usa ayudantes" checked={false} onChange={() => {}} />);
    expect(screen.getByRole("switch", { name: "Usa ayudantes" }).getAttribute("aria-describedby")).toBeNull();
  });
});
