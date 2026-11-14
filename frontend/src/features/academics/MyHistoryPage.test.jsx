import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import MyHistoryPage from "./MyHistoryPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function period(code, id, sections) {
  const [year, term] = code.split("-");
  return { period: { id, code, year: Number(year), term }, sections };
}

function section(id, number, code, name, finalAverage = "5.50", passed = true, evaluated = "100.00") {
  return { id, number, course: { id: id * 10, code, name }, final_average: finalAverage, passed, evaluated_weight: finalAverage === null ? null : evaluated };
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

  it("cada sección enlaza a su material, que se abre desde el historial (E9-04)", async () => {
    apiFetch.mockResolvedValueOnce([
      period("2025-20", 2, [section(7, 1, "ICC4204", "Ingeniería de Software")]),
      period("2025-10", 1, [section(5, 2, "MAT1000", "Cálculo I")]),
    ]);

    renderPage();

    const links = await screen.findAllByRole("link", { name: "Ver material" });
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/mi-historial/7/material", "/mi-historial/5/material"]);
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

  describe("filtro por período (E9-03)", () => {
    const history = () => [
      period("2025-20", 2, [section(7, 1, "ICC4204", "Ingeniería de Software")]),
      period("2025-10", 1, [section(5, 2, "MAT1000", "Cálculo I")]),
    ];
    const periodSelect = () => screen.getByRole("combobox", { name: "Período" });
    const titles = () => screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);

    it("ofrece todos los períodos del historial y empieza mostrándolos todos", async () => {
      apiFetch.mockResolvedValueOnce(history());

      renderPage();

      await screen.findByRole("heading", { name: "Período 2025-20" });
      const options = within(periodSelect()).getAllByRole("option").map((option) => option.textContent);
      expect(options).toEqual(["Todos los períodos", "2025-20", "2025-10"]);
      expect(periodSelect().value).toBe("");
      expect(titles()).toEqual(["Período 2025-20", "Período 2025-10"]);
    });

    it("al elegir un período solo muestra ese período", async () => {
      apiFetch.mockResolvedValueOnce(history());
      renderPage();
      await screen.findByRole("heading", { name: "Período 2025-20" });

      fireEvent.change(periodSelect(), { target: { value: "1" } });

      expect(titles()).toEqual(["Período 2025-10"]);
      expect(screen.getByText("MAT1000 · Cálculo I")).toBeTruthy();
      expect(screen.queryByText("ICC4204 · Ingeniería de Software")).toBeNull();
    });

    it("al quitar el filtro vuelve a mostrar el historial completo", async () => {
      apiFetch.mockResolvedValueOnce(history());
      renderPage();
      await screen.findByRole("heading", { name: "Período 2025-20" });
      fireEvent.change(periodSelect(), { target: { value: "1" } });

      fireEvent.change(periodSelect(), { target: { value: "" } });

      expect(titles()).toEqual(["Período 2025-20", "Período 2025-10"]);
    });

    it("filtrar no vuelve a pedir datos a la API", async () => {
      apiFetch.mockResolvedValueOnce(history());
      renderPage();
      await screen.findByRole("heading", { name: "Período 2025-20" });

      fireEvent.change(periodSelect(), { target: { value: "2" } });

      expect(apiFetch).toHaveBeenCalledTimes(1);
    });

    it("con un solo período no ofrece el filtro", async () => {
      apiFetch.mockResolvedValueOnce([period("2025-20", 2, [section(7, 1, "ICC4204", "Ingeniería de Software")])]);

      renderPage();

      await screen.findByRole("heading", { name: "Período 2025-20" });
      expect(screen.queryByRole("combobox", { name: "Período" })).toBeNull();
    });

    it("sin historial no ofrece el filtro", async () => {
      apiFetch.mockResolvedValueOnce([]);

      renderPage();

      await screen.findByText("No cuenta con cursos anteriores.");
      expect(screen.queryByRole("combobox", { name: "Período" })).toBeNull();
    });
  });

  it("muestra la nota final con dos decimales y si aprobó o reprobó", async () => {
    apiFetch.mockResolvedValueOnce([
      period("2025-20", 2, [
        section(7, 1, "ICC4204", "Ingeniería de Software", "5.2", true),
        section(8, 3, "ICC1000", "Programación", "3.91", false),
      ]),
    ]);

    renderPage();

    const approved = (await screen.findByText("ICC4204 · Ingeniería de Software")).closest("tr");
    expect(within(approved).getByText("5,20")).toBeTruthy();
    expect(within(approved).getByText("Aprobado")).toBeTruthy();
    const failed = screen.getByText("ICC1000 · Programación").closest("tr");
    expect(within(failed).getByText("3,91")).toBeTruthy();
    expect(within(failed).getByText("Reprobado")).toBeTruthy();
  });

  it("sin nota final no dice aprobado ni reprobado", async () => {
    apiFetch.mockResolvedValueOnce([period("2025-20", 2, [section(7, 1, "ICC4204", "Ingeniería de Software", null, null)])]);

    renderPage();

    const row = (await screen.findByText("ICC4204 · Ingeniería de Software")).closest("tr");
    expect(within(row).getByText("Sin nota final")).toBeTruthy();
    expect(within(row).queryByText("Aprobado")).toBeNull();
    expect(within(row).queryByText("Reprobado")).toBeNull();
    expect(within(row).getByText("—")).toBeTruthy();
  });

  it("avisa que la nota final es parcial cuando falta una evaluación (E9-02)", async () => {
    apiFetch.mockResolvedValueOnce([
      period("2025-20", 2, [
        section(7, 1, "ICC4204", "Ingeniería de Software", "7.0", true, "50.00"),
        section(8, 3, "ICC1000", "Programación", "5.5", true, "100.00"),
      ]),
    ]);

    renderPage();

    const partial = (await screen.findByText("ICC4204 · Ingeniería de Software")).closest("tr");
    expect(within(partial).getByText("7,00")).toBeTruthy();
    expect(within(partial).getByText("Parcial · 50 % evaluado")).toBeTruthy();
    expect(within(partial).getByText("Aprobado")).toBeTruthy();
    const complete = screen.getByText("ICC1000 · Programación").closest("tr");
    expect(within(complete).queryByText(/Parcial/)).toBeNull();
  });
});
