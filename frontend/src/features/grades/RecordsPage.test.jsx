import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import RecordsPage from "./RecordsPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const OPEN = {
  id: 1,
  number: 1,
  is_active: true,
  record_closed: false,
  course: { code: "ICC4204", name: "Ingeniería de Software" },
  period: { code: "2026-20" },
  program: "Ingeniería Civil",
  grades_deadline: "2026-12-11",
  professor: { id: 9, email: "profe@prueba.cl", full_name: "Paula Profesora" },
};
const CLOSED = {
  ...OPEN,
  id: 2,
  record_closed: true,
  course: { code: "ICC2304", name: "Bases de Datos" },
  period: { code: "2026-10" },
  grades_deadline: "2026-07-10",
  professor: null,
};

function renderPage() {
  const router = createMemoryRouter(
    [{ element: <Outlet context={{ setPageTitle: () => {} }} />, children: [{ path: "/actas", element: <RecordsPage /> }] }],
    { initialEntries: ["/actas"] },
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

describe("RecordsPage (E7-04)", () => {
  it("muestra si cada acta está abierta o cerrada, y la cerrada como bloqueada", async () => {
    apiFetch.mockResolvedValue([OPEN, CLOSED]);
    renderPage();

    await screen.findByText(/ICC4204 ·/);
    expect(within(row("ICC4204")).getByText("Abierta")).toBeTruthy();
    expect(within(row("ICC4204")).queryByText("Notas bloqueadas")).toBeNull();
    expect(within(row("ICC2304")).getByText("Cerrada")).toBeTruthy();
    expect(within(row("ICC2304")).getByText("Notas bloqueadas")).toBeTruthy();
    expect(within(row("ICC2304")).getByText("10-07-2026")).toBeTruthy();
  });

  it("filtra por estado y busca por curso", async () => {
    apiFetch.mockResolvedValue([OPEN, CLOSED]);
    renderPage();
    await screen.findByText(/ICC4204 ·/);

    fireEvent.click(screen.getByRole("button", { name: /Cerradas/ }));
    expect(screen.queryByText(/ICC4204 ·/)).toBeNull();
    expect(screen.getByText(/ICC2304 ·/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Todas/ }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "software" } });
    expect(screen.getByText(/ICC4204 ·/)).toBeTruthy();
    expect(screen.queryByText(/ICC2304 ·/)).toBeNull();
  });

  it("avisa si la facultad no tiene secciones", async () => {
    apiFetch.mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText("Tu facultad todavía no tiene secciones.")).toBeTruthy();
  });

  it("muestra el error y permite reintentar", async () => {
    apiFetch.mockRejectedValueOnce(new Error("500")).mockResolvedValue([OPEN]);
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /Reintentar/ }));
    expect(await screen.findByText(/ICC4204 ·/)).toBeTruthy();
  });
});

describe("RecordsPage: casos de borde", () => {
  it("«Abiertas» deja solo las actas abiertas", async () => {
    apiFetch.mockResolvedValue([OPEN, CLOSED]);
    renderPage();
    await screen.findByText(/ICC4204 ·/);

    fireEvent.click(screen.getByRole("button", { name: /Abiertas/ }));

    expect(screen.getByText(/ICC4204 ·/)).toBeTruthy();
    expect(screen.queryByText(/ICC2304 ·/)).toBeNull();
  });
});
