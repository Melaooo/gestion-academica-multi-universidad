import { fireEvent, screen, within } from "@testing-library/react";
import { Outlet } from "react-router-dom";
import { afterAll, beforeAll } from "vitest";

import AppShell from "../../components/AppShell";

// Apoyos de las pruebas de la feature. No es un archivo de pruebas: lo importan los *.test.jsx.

// Layout de las rutas de prueba: el contexto de App y, con `shell`, el marco real, para
// verificar el título (h1) y el breadcrumb que la pantalla declara con usePageTitle().
export function TestLayout({ context, shell = false }) {
  const outlet = <Outlet context={context} />;
  return shell ? <AppShell session={context.session}>{outlet}</AppShell> : outlet;
}

// El título de la pantalla en la topbar (solo con `shell`).
export function pageTitle() {
  return screen.getByRole("heading", { level: 1 }).textContent;
}

// El breadcrumb de la topbar (solo con `shell`).
export function breadcrumb() {
  return screen.getByRole("navigation", { name: "Ubicación" });
}

// jsdom no implementa la modalidad nativa de <dialog>: sin esto el diálogo queda oculto.
export function installDialogMock() {
  const original = {};
  beforeAll(() => {
    for (const name of ["showModal", "close"]) {
      original[name] = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name);
    }
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.close = function close() {
      if (!this.open) return;
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
  });
  afterAll(() => {
    for (const name of ["showModal", "close"]) {
      if (original[name]) Object.defineProperty(HTMLDialogElement.prototype, name, original[name]);
      else delete HTMLDialogElement.prototype[name];
    }
  });
}

// El diálogo de confirmación abierto.
export function dialog() {
  return screen.getByRole("dialog");
}

// Pulsa un botón del diálogo de confirmación («Cancelar» o el de confirmar).
export function answerDialog(label) {
  fireEvent.click(within(dialog()).getByRole("button", { name: label }));
}
