import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import MyProgramPage from "./MyProgramPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const session = {
  authenticated: true,
  user: {
    email: "jefe@prueba.cl",
    roles: ["program_admin"],
    university: { id: 1, name: "Prueba" },
    program: { id: 3, name: "Ingeniería Civil", faculty_id: 7 },
  },
};

function renderPage() {
  const router = createMemoryRouter(
    [{ element: <Outlet context={{ session }} />, children: [{ path: "/mi-carrera", element: <MyProgramPage /> }] }],
    { initialEntries: ["/mi-carrera"] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("MyProgramPage (E1-21)", () => {
  it("muestra la carrera del Admin de Carrera", async () => {
    apiFetch.mockResolvedValueOnce({
      id: 3,
      name: "Ingeniería Civil",
      is_active: true,
      faculty: { id: 7, name: "Facultad de Ingeniería" },
    });

    renderPage();

    expect(await screen.findByRole("heading", { name: "Ingeniería Civil" })).toBeTruthy();
    // El resumen campo/valor muestra la facultad de la carrera.
    const facultyRow = screen.getByText("Facultad de Ingeniería").closest("tr");
    expect(within(facultyRow).getByText("Facultad")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/my-program/");
  });

  it("informa si el usuario no administra ninguna carrera", async () => {
    apiFetch.mockRejectedValueOnce(
      Object.assign(new Error("403"), { status: 403, data: { detail: "No administras ninguna carrera." } }),
    );

    renderPage();

    expect(await screen.findByText("No administras ninguna carrera.")).toBeTruthy();
  });

  it("avisa si la carrera está desactivada", async () => {
    apiFetch.mockRejectedValueOnce(
      Object.assign(new Error("403"), { status: 403, data: { detail: "Tu carrera está desactivada." } }),
    );

    renderPage();

    expect(await screen.findByText("Tu carrera está desactivada.")).toBeTruthy();
  });
});

describe("MyProgramPage: casos de borde", () => {
  it("si la carrera no se puede cargar por otra causa, lo dice y deja reintentar; una desactivada se muestra así", async () => {
    apiFetch
      .mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 }))
      .mockResolvedValueOnce({ id: 3, name: "Ingeniería Civil", is_active: false, faculty: { id: 7, name: "Facultad de Ingeniería" } });
    renderPage();

    expect(await screen.findByText("No se pudo cargar tu carrera.")).toBeTruthy();
    screen.getByRole("button", { name: "Reintentar" }).click();
    expect(await screen.findByText("Desactivada")).toBeTruthy();
  });
});
