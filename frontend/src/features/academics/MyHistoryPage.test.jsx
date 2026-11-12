import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import MyHistoryPage from "./MyHistoryPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function period(code, id, sections) {
  const [year, term] = code.split("-");
  return { period: { id, code, year: Number(year), term }, sections };
}

function section(id, number, code, name) {
  return { id, number, course: { id: id * 10, code, name } };
}

function renderPage() {
  const session = { authenticated: true, user: { email: "alumno@prueba.cl", roles: ["student"] } };
  const router = createMemoryRouter(
    [{ element: <Outlet context={{ session }} />, children: [{ path: "/mi-historial", element: <MyHistoryPage /> }] }],
    { initialEntries: ["/mi-historial"] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("MyHistoryPage (E9-01)", () => {
  it("agrupa las secciones por período, con el curso y el número de sección", async () => {
    apiFetch.mockResolvedValueOnce([
      period("2025-20", 2, [section(7, 1, "ICC4204", "Ingeniería de Software"), section(8, 3, "ICC1000", "Programación")]),
      period("2025-10", 1, [section(5, 2, "MAT1000", "Cálculo I")]),
    ]);

    renderPage();

    const recent = (await screen.findByRole("heading", { name: "Período 2025-20" })).closest("section");
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/my-history/");
    expect(within(recent).getByText("ICC4204 · Ingeniería de Software")).toBeTruthy();
    expect(within(recent).getByText("ICC1000 · Programación")).toBeTruthy();
    const old = screen.getByRole("heading", { name: "Período 2025-10" }).closest("section");
    expect(within(old).getByText("MAT1000 · Cálculo I")).toBeTruthy();
    expect(within(old).queryByText("ICC4204 · Ingeniería de Software")).toBeNull();
  });

  it("muestra los períodos en el orden que entrega la API, del más reciente al más antiguo", async () => {
    apiFetch.mockResolvedValueOnce([
      period("2025-20", 2, [section(7, 1, "ICC4204", "Ingeniería de Software")]),
      period("2025-10", 1, [section(5, 2, "MAT1000", "Cálculo I")]),
    ]);

    renderPage();

    await screen.findByRole("heading", { name: "Período 2025-20" });
    const titles = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    expect(titles).toEqual(["Período 2025-20", "Período 2025-10"]);
  });

  it("sin historial dice que no cuenta con cursos anteriores", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderPage();

    expect(await screen.findByText("No cuenta con cursos anteriores.")).toBeTruthy();
  });

  it("mientras carga muestra el estado de carga", () => {
    apiFetch.mockReturnValueOnce(new Promise(() => {}));

    renderPage();

    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("sin permiso (403) indica el motivo", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("403"), { status: 403 }));

    renderPage();

    expect(await screen.findByText("No tienes acceso al historial académico.")).toBeTruthy();
  });

  it("sin conexión indica el motivo y permite reintentar", async () => {
    apiFetch.mockRejectedValueOnce(new Error("Failed to fetch"));
    apiFetch.mockResolvedValueOnce([period("2025-20", 2, [section(7, 1, "ICC4204", "Ingeniería de Software")])]);

    renderPage();

    expect(await screen.findByText("No se pudo conectar. Comprueba tu conexión e intenta nuevamente.")).toBeTruthy();
    screen.getByRole("button", { name: "Reintentar" }).click();
    expect(await screen.findByRole("heading", { name: "Período 2025-20" })).toBeTruthy();
  });

  it("ante otro error del servidor dice que no se pudo cargar el historial", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 }));

    renderPage();

    expect(await screen.findByText("No se pudo cargar tu historial académico.")).toBeTruthy();
  });
});
