import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import MyFacultyPage from "./MyFacultyPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const session = {
  authenticated: true,
  user: {
    email: "decano@prueba.cl",
    roles: ["faculty_admin"],
    university: { id: 1, name: "Prueba" },
    faculty: { id: 7, name: "Facultad de Ingeniería" },
  },
};

function renderPage() {
  const router = createMemoryRouter(
    [{ element: <Outlet context={{ session }} />, children: [{ path: "/mi-facultad", element: <MyFacultyPage /> }] }],
    { initialEntries: ["/mi-facultad"] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("MyFacultyPage (E1-20)", () => {
  it("muestra la facultad del Admin de Facultad", async () => {
    apiFetch.mockResolvedValueOnce({ id: 7, name: "Facultad de Ingeniería", is_active: true });
    apiFetch.mockResolvedValueOnce([]);
    apiFetch.mockResolvedValueOnce([]);

    renderPage();

    expect(await screen.findByRole("heading", { name: "Facultad de Ingeniería" })).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/my-faculty/");
    // Las tablas de carreras y de administradores cargan en sus propios efectos, después del título.
    await waitFor(() => {
      expect(apiFetch).toHaveBeenCalledWith("/api/organization/programs/?faculty=7");
      expect(apiFetch).toHaveBeenCalledWith("/api/organization/program-admins/?faculty=7");
    });
  });

  it("resume en métricas las carreras y los administradores que cargan sus tablas", async () => {
    const faculty = { id: 7, name: "Facultad de Ingeniería", is_active: true };
    apiFetch.mockResolvedValueOnce(faculty);
    apiFetch.mockResolvedValueOnce([
      { id: 3, name: "Ingeniería Civil", is_active: true, faculty },
      { id: 4, name: "Antigua", is_active: false, faculty },
    ]);
    apiFetch.mockResolvedValueOnce([
      { id: 5, email: "jefe@prueba.cl", is_active: true, program: { id: 3, name: "Ingeniería Civil", faculty } },
    ]);

    renderPage();

    // La etiqueta «Carreras» también es el título de la tabla; se busca la de la métrica.
    const metric = (label) => screen.getAllByText(label).map((el) => el.closest(".sga-metric")).find(Boolean);
    await screen.findByText("jefe@prueba.cl");
    // Las secciones avisan a la ficha en el render siguiente: se espera a que la métrica deje de cargar.
    expect(await within(metric("Carreras")).findByText("2")).toBeTruthy();
    expect(within(metric("Carreras")).getByText("1 activa")).toBeTruthy();
    expect(await within(metric("Administradores de carrera")).findByText("1")).toBeTruthy();
    expect(within(metric("Administradores de carrera")).getByText("1 activo")).toBeTruthy();
  });

  it("informa si el usuario no administra ninguna facultad", async () => {
    apiFetch.mockRejectedValueOnce(
      Object.assign(new Error("403"), { status: 403, data: { detail: "No administras ninguna facultad." } }),
    );

    renderPage();

    expect(await screen.findByText("No administras ninguna facultad.")).toBeTruthy();
    // Un 403 no se arregla reintentando.
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("avisa si la facultad está desactivada", async () => {
    apiFetch.mockRejectedValueOnce(
      Object.assign(new Error("403"), { status: 403, data: { detail: "Tu facultad está desactivada." } }),
    );

    renderPage();

    expect(await screen.findByText("Tu facultad está desactivada.")).toBeTruthy();
  });
});

describe("MyFacultyPage: casos de borde", () => {
  it("si la facultad no se puede cargar por otra causa, lo dice y deja reintentar", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 }));
    apiFetch.mockResolvedValueOnce({ id: 7, name: "Facultad de Ingeniería", is_active: true });
    apiFetch.mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText("No se pudo cargar tu facultad.")).toBeTruthy();
    screen.getByRole("button", { name: "Reintentar" }).click();
    expect(await screen.findByRole("heading", { name: "Facultad de Ingeniería" })).toBeTruthy();
  });

  it("sin la lista de carreras muestra un guion, y cuenta en plural los administradores activos", async () => {
    const faculty = { id: 7, name: "Facultad de Ingeniería", is_active: true };
    const admin = (id) => ({ id, email: `jefe${id}@prueba.cl`, is_active: true, program: { id: 3, name: "Ingeniería Civil", faculty } });
    apiFetch.mockResolvedValueOnce(faculty);
    apiFetch.mockImplementation((url) =>
      url.startsWith("/api/organization/programs/") ? Promise.reject(Object.assign(new Error("500"), { status: 500 })) : Promise.resolve([admin(5), admin(6)]),
    );
    renderPage();

    expect(await screen.findByText("2 activos")).toBeTruthy();
    const carreras = screen.getByText("Carreras", { selector: ".sga-metric__label" }).closest(".sga-metric");
    await waitFor(() => expect(within(carreras).getByText("—")).toBeTruthy());
  });
});
