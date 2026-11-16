import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import AdminDirectory from "./components/AdminDirectory";
import ConfirmDialog from "./components/ConfirmDialog";
import { CONTENT_ID } from "./components/contentFocus";
import UniversityEditor from "./components/UniversityEditor";
import { SuperadminApiContext } from "./hooks/SuperadminApiProvider";
import useUniversityOperations from "./hooks/useUniversityOperations";
import useUniversityResource from "./hooks/useUniversityResource";
import { installDialogMock } from "./test/dialog";

// Componentes y hooks del área SuperAdmin (E1-03 a E1-08), con una API falsa: así se controla
// cuándo responde cada solicitud y si la pantalla sigue activa.
installDialogMock();
const university = { id: 1, name: "Universidad del Sur", domain: "sur.cl", is_active: true, uses_support_roles: true };
const admins = [
  { id: 2, email: "activa@sur.cl", is_active: true },
  { id: 3, email: "otra@sur.cl", is_active: true },
];
let api, active;

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function withApi(ui) {
  return (
    <MemoryRouter>
      <SuperadminApiContext.Provider value={api}>{ui}</SuperadminApiContext.Provider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  active = true;
  api = { request: vi.fn(), isActive: () => active };
});
afterEach(cleanup);

describe("AdminDirectory", () => {
  function renderDirectory() {
    const resource = { data: admins, error: null, retry: vi.fn(), setData: vi.fn() };
    render(withApi(<AdminDirectory university={university} resource={resource} />));
  }

  const actionOf = (email, label) => within(screen.getByRole("group", { name: `Acciones de ${email}` })).getByRole("button", { name: label });

  it("mientras una operación está en curso no deja empezar otra ni confirmarla dos veces", () => {
    const pending = deferred();
    api.request.mockReturnValue(pending.promise);
    renderDirectory();
    fireEvent.click(actionOf("activa@sur.cl", "Desactivar"));
    const confirm = within(screen.getByRole("dialog")).getByRole("button", { name: "Desactivar cuenta" });
    const other = actionOf("otra@sur.cl", "Desactivar");

    act(() => {
      confirm.click();
      other.click();
      confirm.click();
    });

    expect(api.request).toHaveBeenCalledTimes(1);
    expect(within(screen.getByRole("dialog")).getByText("activa@sur.cl")).toBeTruthy();
  });

  it("si la pantalla dejó de estar activa, descarta el error de la operación", async () => {
    const pending = deferred();
    api.request.mockReturnValue(pending.promise);
    renderDirectory();
    fireEvent.click(actionOf("activa@sur.cl", "Desactivar"));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Desactivar cuenta" }));

    active = false;
    await act(async () => pending.reject(Object.assign(new Error("500"), { status: 500 })));

    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("UniversityEditor", () => {
  it("confirmar dos veces el cambio de dominio guarda una sola vez", () => {
    api.request.mockReturnValue(deferred().promise);
    render(withApi(<UniversityEditor university={university} onSaved={vi.fn()} />));
    fireEvent.change(screen.getByLabelText("Dominio institucional"), { target: { value: "sur2.cl" } });
    fireEvent.submit(screen.getByRole("form", { name: "Editar universidad" }));
    const confirm = within(screen.getByRole("dialog")).getByRole("button", { name: "Cambiar dominio y guardar" });

    act(() => {
      confirm.click();
      confirm.click();
    });

    expect(api.request).toHaveBeenCalledTimes(1);
  });
});

describe("useUniversityOperations", () => {
  let operations;
  function Probe({ onChanged }) {
    operations = useUniversityOperations(onChanged);
    return null;
  }

  it("no cambia de operación, no la confirma dos veces ni la cancela mientras está en curso, y descarta la respuesta al salir", async () => {
    const pending = deferred();
    const onChanged = vi.fn();
    api.request.mockReturnValue(pending.promise);
    render(withApi(<Probe onChanged={onChanged} />));
    act(() => operations.selectOperation("deactivate", university));

    act(() => {
      operations.confirmOperation();
      operations.selectOperation("remove", { ...university, id: 2 });
      operations.confirmOperation();
      operations.cancelOperation();
    });
    expect(api.request).toHaveBeenCalledTimes(1);
    expect(operations.operation.action).toBe("deactivate");

    cleanup();
    await act(async () => pending.resolve({ ...university, is_active: false }));
    expect(onChanged).not.toHaveBeenCalled();
  });
});

describe("useUniversityResource", () => {
  let resource;
  function Probe({ path }) {
    resource = useUniversityResource(path);
    return null;
  }

  it("al cambiar de ruta descarta la respuesta de la anterior y no muestra sus datos", async () => {
    const first = deferred();
    const second = deferred();
    api.request.mockImplementation((path) => (path === "/a/" ? first.promise : second.promise));
    const { rerender } = render(withApi(<Probe path="/a/" />));

    rerender(withApi(<Probe path="/b/" />));
    expect(resource.data).toBeNull();
    await act(async () => first.resolve({ id: "a" }));
    expect(resource.data).toBeNull();

    await act(async () => second.resolve({ id: "b" }));
    expect(resource.data).toEqual({ id: "b" });
  });
});

describe("ConfirmDialog del área SuperAdmin", () => {
  function renderDialog(props) {
    return render(
      <ConfirmDialog title="¿Desactivar universidad?" confirmLabel="Desactivar" onConfirm={vi.fn()} onCancel={vi.fn()} {...props}>
        <p>Universidad del Sur</p>
      </ConfirmDialog>,
    );
  }

  it("Tab recorre los controles desde el diálogo, en ambos sentidos, e ignora otras teclas", () => {
    renderDialog();
    const dialog = screen.getByRole("dialog");
    const [confirm, cancel] = within(dialog).getAllByRole("button");

    dialog.focus();
    fireEvent.keyDown(dialog, { key: "a" });
    expect(document.activeElement).toBe(dialog);

    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(confirm);

    dialog.focus();
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(cancel);
  });

  it("mientras está pendiente no hay controles, y Tab deja el foco en el diálogo", () => {
    renderDialog({ pending: true });
    const dialog = screen.getByRole("dialog");

    fireEvent.keyDown(dialog, { key: "Tab" });

    expect(document.activeElement).toBe(dialog);
  });

  it("si el diálogo ya está abierto al montarse, no lo vuelve a abrir", () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    const openDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "open");
    Object.defineProperty(HTMLDialogElement.prototype, "open", { configurable: true, get: () => true });
    try {
      renderDialog();
      expect(showModal).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(HTMLDialogElement.prototype, "open", openDescriptor);
      showModal.mockRestore();
    }
  });

  it("si nadie lo abrió desde un botón, al cerrarse lleva el foco al contenido", () => {
    const main = document.createElement("main");
    main.id = CONTENT_ID;
    main.tabIndex = -1;
    document.body.append(main);
    const { unmount } = renderDialog();

    unmount();

    expect(document.activeElement).toBe(main);
    main.remove();
  });
});
