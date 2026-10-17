import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import ProgramAdminsSection from "./ProgramAdminsSection";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const ADMIN = {
  id: 5,
  email: "jefe@prueba.cl",
  is_active: true,
  program: { id: 3, name: "Ingeniería Civil", is_active: true, faculty: { id: 7, name: "Facultad de Ingeniería" } },
};

function renderSection() {
  return render(
    <MemoryRouter>
      <ProgramAdminsSection facultyId={7} />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ProgramAdminsSection (E1-22)", () => {
  it("lista los administradores con su carrera y su estado", async () => {
    apiFetch.mockResolvedValueOnce([ADMIN, { ...ADMIN, id: 6, email: "otro@prueba.cl", is_active: false }]);

    renderSection();

    expect(await screen.findByText("jefe@prueba.cl")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Ingeniería Civil" })[0].getAttribute("href")).toBe(
      "/facultades/7/carreras/3",
    );
    expect(screen.getByText("Activa")).toBeTruthy();
    expect(screen.getByText("Desactivada")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/program-admins/?faculty=7");
  });

  it("avisa si todavía no hay administradores", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderSection();

    expect(await screen.findByText("Todavía no hay administradores de carrera en esta facultad.")).toBeTruthy();
  });

  it("avisa si no se pudieron cargar", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 }));

    renderSection();

    expect(await screen.findByText("No se pudieron cargar los administradores de carrera.")).toBeTruthy();
  });
});
