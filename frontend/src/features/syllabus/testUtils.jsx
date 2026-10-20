import { render } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { vi } from "vitest";

import AppShell from "../../components/AppShell";

// Ayudas para las pruebas de E3: renderizan una pantalla con el contexto que le da E3Layout.

// jsdom no abre los <dialog> con showModal(): sin el atributo open, ConfirmDialog quedaría fuera
// del árbol accesible. Se simula como lo hace el navegador.
if (typeof HTMLDialogElement !== "undefined") {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
  }
  if (!HTMLDialogElement.prototype.close) {
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute("open");
    };
  }
}

export const PERIOD = { id: 3, code: "2026-20", start_date: "2026-08-03", end_date: "2026-12-11" };

export function section(fields) {
  return {
    id: 7,
    number: 1,
    is_active: true,
    course: { id: 2, code: "ICC4204", name: "Introducción a la Ingeniería de Software" },
    period: PERIOD,
    current_structure: null,
    open_structure: null,
    ...fields,
  };
}

export function session(roles, email = "profesor@prueba.cl") {
  return { authenticated: true, user: { email, roles } };
}

export function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

// `routes` son { path, element }; `context` se mezcla con { session, sections, reloadSections }.
// Con `shell: true` la pantalla va dentro del marco real (AppShell), para probar el título (h1)
// y el breadcrumb que declara con usePageTitle.
export function renderE3(routes, path, context = {}, { shell = false } = {}) {
  const value = {
    session: session(["professor"]),
    sections: [section()],
    sectionsError: null,
    reloadSections: vi.fn(async () => {}),
    ...context,
  };
  const outlet = <Outlet context={value} />;
  const router = createMemoryRouter(
    [{ element: shell ? <AppShell session={value.session}>{outlet}</AppShell> : outlet, children: routes }],
    { initialEntries: [path] },
  );
  return { ...render(<RouterProvider router={router} />), context: value };
}
