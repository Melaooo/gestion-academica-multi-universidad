import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import AuditPage from "./AuditPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const SOFTWARE = {
  id: 1,
  number: 1,
  is_active: true,
  record_closed: false,
  course: { code: "ICC4204", name: "Ingeniería de Software" },
  period: { code: "2026-20" },
  program: "Ingeniería Civil",
  grades_deadline: "2026-12-11",
  professor: { id: 9, email: "profe@prueba.cl", full_name: "Paula Profesora" },
  changes_count: 2,
};
const DATABASES = { ...SOFTWARE, id: 2, course: { code: "ICC2304", name: "Bases de Datos" }, changes_count: 0 };

function renderPage() {
  const router = createMemoryRouter(
    [{ element: <Outlet context={{}} />, children: [{ path: "/auditoria", element: <AuditPage /> }] }],
    { initialEntries: ["/auditoria"] },
  );
  render(<RouterProvider router={router} />);
}

function row(code) {
  return screen.getByText(new RegExp(`${code} ·`)).closest("tr");
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("AuditPage (E7-02)", () => {
  it("muestra las secciones con sus cambios de notas y enlaza a su revisión", async () => {
    apiFetch.mockResolvedValue([SOFTWARE, DATABASES]);
    renderPage();

    await screen.findByText(/ICC4204 ·/);
    expect(screen.getByText("1 sección con notas modificadas")).toBeTruthy();
    expect(within(row("ICC4204")).getByText("2")).toBeTruthy();
    expect(within(row("ICC4204")).getByRole("link", { name: /Revisar ICC4204/ }).getAttribute("href")).toBe(
      "/auditoria/1",
    );
  });

  it("busca por curso", async () => {
    apiFetch.mockResolvedValue([SOFTWARE, DATABASES]);
    renderPage();
    await screen.findByText(/ICC4204 ·/);

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "datos" } });

    expect(screen.queryByText(/ICC4204 ·/)).toBeNull();
    expect(screen.getByText(/ICC2304 ·/)).toBeTruthy();
  });

  it("avisa si la facultad no tiene secciones", async () => {
    apiFetch.mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText("Tu facultad todavía no tiene secciones.")).toBeTruthy();
  });
});

describe("AuditPage: casos de borde", () => {
  it("una sección sin profesor lo marca con un guion", async () => {
    apiFetch.mockResolvedValue([{ ...SOFTWARE, professor: null }]);
    renderPage();

    await screen.findByText(/ICC4204 ·/);
    expect(within(row("ICC4204")).getByText("—")).toBeTruthy();
  });

  it("si no se pueden cargar las secciones, muestra el motivo de la API o uno general, y reintenta", async () => {
    apiFetch
      .mockRejectedValueOnce(Object.assign(new Error("403"), { status: 403, data: { detail: "No tienes permiso." } }))
      .mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 }))
      .mockResolvedValueOnce([SOFTWARE]);
    renderPage();

    expect(await screen.findByText("No tienes permiso.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("No se pudieron cargar las secciones.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText(/ICC4204 ·/)).toBeTruthy();
  });
});
