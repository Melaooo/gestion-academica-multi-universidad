import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import PeriodsPage from "./PeriodsPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const UNIVERSITY = { id: 1, name: "Universidad de Prueba" };

function period(fields) {
  return {
    id: 1,
    code: "2026-20",
    year: 2026,
    term: "20",
    start_date: "2026-08-03",
    grades_deadline: "2026-12-11",
    end_date: "2026-12-18",
    is_active: true,
    status: "current",
    university: UNIVERSITY,
    ...fields,
  };
}

function session(roles) {
  return { authenticated: true, user: { email: "admin@prueba.cl", roles } };
}

function renderPage(roles = ["university_admin"]) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session: session(roles) }} />,
        children: [{ path: "/periodos", element: <PeriodsPage /> }],
      },
    ],
    { initialEntries: ["/periodos"] },
  );
  return render(<RouterProvider router={router} />);
}

// La fila de la tabla que contiene el código del período.
function row(code) {
  return screen.getByText(code).closest("tr");
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("PeriodsPage (E2-02)", () => {
  it("lista los períodos con sus fechas y su estado", async () => {
    apiFetch.mockResolvedValueOnce([
      period({ id: 1, code: "2027-10", status: "upcoming" }),
      period({ id: 2, code: "2026-20", status: "current" }),
      period({ id: 3, code: "2026-10", status: "finished" }),
      period({ id: 4, code: "2025-20", status: "inactive", is_active: false }),
    ]);

    renderPage();

    expect(await screen.findByText("2027-10")).toBeTruthy();
    expect(within(row("2027-10")).getByText("Por comenzar")).toBeTruthy();
    expect(within(row("2026-20")).getByText("Vigente")).toBeTruthy();
    expect(within(row("2026-10")).getByText("Terminado")).toBeTruthy();
    expect(within(row("2025-20")).getByText("Desactivado")).toBeTruthy();
    expect(within(row("2026-20")).getByText("03-08-2026")).toBeTruthy();
    expect(within(row("2026-20")).getByText("11-12-2026")).toBeTruthy();
    expect(within(row("2026-20")).getByText("18-12-2026")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/periods/");
  });

  it("muestra un guion si el estado no se reconoce", async () => {
    apiFetch.mockResolvedValueOnce([period({ status: undefined })]);

    renderPage();

    expect(await screen.findByText("—")).toBeTruthy();
    expect(screen.queryByText("Vigente")).toBeNull();
  });

  it("avisa si no hay períodos", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderPage();

    expect(await screen.findByText("No hay períodos académicos registrados.")).toBeTruthy();
  });

  it("avisa si no se pudieron cargar", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 }));

    renderPage();

    expect(await screen.findByText("No se pudieron cargar los períodos académicos.")).toBeTruthy();
  });

  it("muestra la universidad de cada período solo al SuperAdmin", async () => {
    apiFetch.mockResolvedValueOnce([period()]);

    renderPage(["superadmin"]);

    expect(await screen.findByText("Universidad de Prueba")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Universidad" })).toBeTruthy();
  });

  it("no muestra la columna Universidad al Admin de Universidad", async () => {
    apiFetch.mockResolvedValueOnce([period()]);

    renderPage();

    await screen.findByText("2026-20");
    expect(screen.queryByRole("columnheader", { name: "Universidad" })).toBeNull();
  });
});

describe("PeriodsPage, botones según el estado (E2-03 y E2-04)", () => {
  it("un período activo se edita y desactiva, pero no se elimina", async () => {
    apiFetch.mockResolvedValueOnce([period()]);

    renderPage();
    await screen.findByText("2026-20");
    const actions = within(row("2026-20"));

    expect(actions.getByRole("link", { name: "Editar" }).getAttribute("href")).toBe("/periodos/1/editar");
    expect(actions.getByRole("button", { name: "Desactivar" })).toBeTruthy();
    expect(actions.getByRole("button", { name: "Eliminar" }).disabled).toBe(true);
  });

  it("un período desactivado no se edita, pero se reactiva y se elimina", async () => {
    apiFetch.mockResolvedValueOnce([period({ is_active: false, status: "inactive" })]);

    renderPage();
    await screen.findByText("2026-20");
    const actions = within(row("2026-20"));

    expect(actions.getByRole("button", { name: "Editar" }).disabled).toBe(true);
    expect(actions.queryByRole("link", { name: "Editar" })).toBeNull();
    expect(actions.getByRole("button", { name: "Reactivar" })).toBeTruthy();
    expect(actions.getByRole("button", { name: "Eliminar" }).disabled).toBe(false);
  });
});

describe("PeriodsPage, acciones (E2-04)", () => {
  it("desactiva tras confirmar y actualiza la fila con la respuesta", async () => {
    vi.stubGlobal("confirm", vi.fn(() => true));
    apiFetch
      .mockResolvedValueOnce([period()])
      .mockResolvedValueOnce(period({ is_active: false, status: "inactive" }));

    renderPage();
    await screen.findByText("2026-20");
    fireEvent.click(screen.getByRole("button", { name: "Desactivar" }));

    expect(await screen.findByText("Desactivado")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/academics/periods/1/deactivate/", { method: "POST" });
    expect(screen.getByRole("button", { name: "Reactivar" })).toBeTruthy();
  });

  it("no desactiva si no se confirma", async () => {
    vi.stubGlobal("confirm", vi.fn(() => false));
    apiFetch.mockResolvedValueOnce([period()]);

    renderPage();
    await screen.findByText("2026-20");
    fireEvent.click(screen.getByRole("button", { name: "Desactivar" }));

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Vigente")).toBeTruthy();
  });

  it("reactiva sin pedir confirmación", async () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal("confirm", confirm);
    apiFetch
      .mockResolvedValueOnce([period({ is_active: false, status: "inactive" })])
      .mockResolvedValueOnce(period());

    renderPage();
    await screen.findByText("2026-20");
    fireEvent.click(screen.getByRole("button", { name: "Reactivar" }));

    expect(await screen.findByText("Vigente")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/academics/periods/1/activate/", { method: "POST" });
    expect(confirm).not.toHaveBeenCalled();
  });

  it("al eliminar avisa que solo se puede si no tiene secciones, y quita la fila", async () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal("confirm", confirm);
    apiFetch.mockResolvedValueOnce([period({ is_active: false, status: "inactive" })]).mockResolvedValueOnce(null);

    renderPage();
    await screen.findByText("2026-20");
    fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));

    await waitFor(() => expect(screen.queryByText("2026-20")).toBeNull());
    expect(confirm.mock.calls[0][0]).toContain("Solo se puede eliminar si no tiene secciones.");
    expect(apiFetch).toHaveBeenLastCalledWith("/api/academics/periods/1/", { method: "DELETE" });
  });

  it("muestra el mensaje del 409 si el período tiene secciones, y no quita la fila", async () => {
    vi.stubGlobal("confirm", vi.fn(() => true));
    apiFetch
      .mockResolvedValueOnce([period({ is_active: false, status: "inactive" })])
      .mockRejectedValueOnce(
        Object.assign(new Error("409"), {
          status: 409,
          data: { detail: "El período académico tiene secciones; no se puede eliminar." },
        }),
      );

    renderPage();
    await screen.findByText("2026-20");
    fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));

    expect(await screen.findByText("El período académico tiene secciones; no se puede eliminar.")).toBeTruthy();
    expect(screen.getByText("2026-20")).toBeTruthy();
  });
});
