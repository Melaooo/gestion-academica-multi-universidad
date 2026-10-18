import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import NewCoursePage from "./NewCoursePage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const MY_PROGRAM = { id: 3, name: "Ingeniería Civil", is_active: true, faculty: { id: 7, name: "Facultad de Ingeniería" } };

const UNIVERSITIES = [
  { id: 1, name: "Universidad de Prueba", is_active: true },
  { id: 2, name: "Otra Universidad", is_active: true },
];
const FACULTIES = [
  { id: 7, name: "Facultad de Ingeniería", is_active: true, university: { id: 1, name: "Universidad de Prueba" } },
  { id: 8, name: "Facultad Cerrada", is_active: false, university: { id: 1, name: "Universidad de Prueba" } },
  { id: 9, name: "Facultad de Economía", is_active: true, university: { id: 2, name: "Otra Universidad" } },
];
const PROGRAMS = [
  { id: 3, name: "Ingeniería Civil", is_active: true, faculty: { id: 7, name: "Facultad de Ingeniería" } },
  { id: 4, name: "Carrera Cerrada", is_active: false, faculty: { id: 7, name: "Facultad de Ingeniería" } },
  { id: 5, name: "Carrera de Facultad Cerrada", is_active: true, faculty: { id: 8, name: "Facultad Cerrada" } },
  { id: 6, name: "Ingeniería Comercial", is_active: true, faculty: { id: 9, name: "Facultad de Economía" } },
];

function session(roles) {
  return { authenticated: true, user: { email: "jefe@prueba.cl", roles } };
}

function renderPage(roles) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session: session(roles) }} />,
        children: [
          { path: "/cursos/nuevo", element: <NewCoursePage /> },
          { path: "/cursos/:id", element: <p>Detalle del curso</p> },
        ],
      },
    ],
    { initialEntries: ["/cursos/nuevo"] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

function fill(fields) {
  for (const [label, value] of Object.entries(fields)) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
}

function submit() {
  fireEvent.submit(screen.getByLabelText("Sigla").closest("form"));
}

function mockSuperadminLists() {
  apiFetch.mockResolvedValueOnce(UNIVERSITIES).mockResolvedValueOnce(FACULTIES).mockResolvedValueOnce(PROGRAMS);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("NewCoursePage como Admin de Carrera (E2-05)", () => {
  it("no elige universidad ni carrera y ve la facultad de su carrera", async () => {
    apiFetch.mockResolvedValueOnce(MY_PROGRAM);

    renderPage(["program_admin"]);

    await waitFor(() => expect(screen.getByLabelText("Facultad").value).toBe("Facultad de Ingeniería"));
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/my-program/");
    expect(screen.queryByLabelText("Universidad")).toBeNull();
    expect(screen.queryByLabelText("Carrera")).toBeNull();
  });

  it("crea el curso solo con sigla y nombre, y va al detalle con el aviso de creado", async () => {
    apiFetch.mockResolvedValueOnce(MY_PROGRAM).mockResolvedValueOnce({ id: 12, code: "ICC4204" });

    const { router } = renderPage(["program_admin"]);
    fill({ "Nombre del curso": "Ingeniería de Software", Sigla: "icc4204" });
    submit();

    await waitFor(() => expect(router.state.location.pathname).toBe("/cursos/12"));
    expect(router.state.location.state).toEqual({ created: true });
    expect(apiFetch).toHaveBeenLastCalledWith("/api/academics/courses/", {
      method: "POST",
      body: { code: "icc4204", name: "Ingeniería de Software" },
    });
  });

  it("muestra el error de sigla repetida bajo el campo y se queda en el formulario", async () => {
    apiFetch
      .mockResolvedValueOnce(MY_PROGRAM)
      .mockRejectedValueOnce(
        Object.assign(new Error("400"), {
          status: 400,
          data: { code: ["Ya existe un curso con esa sigla en esta carrera."] },
        }),
      );

    const { router } = renderPage(["program_admin"]);
    fill({ "Nombre del curso": "Ingeniería de Software", Sigla: "ICC4204" });
    submit();

    expect(await screen.findByText("Ya existe un curso con esa sigla en esta carrera.")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/cursos/nuevo");
    expect(screen.getByRole("button", { name: "Crear curso" }).disabled).toBe(false);
  });

  it("muestra el aviso de la API si su carrera está desactivada", async () => {
    apiFetch.mockRejectedValueOnce(
      Object.assign(new Error("403"), { status: 403, data: { detail: "Tu carrera está desactivada." } }),
    );

    renderPage(["program_admin"]);

    expect(await screen.findByText("Tu carrera está desactivada.")).toBeTruthy();
  });

  it("los campos de la sección se ven bloqueados con un texto neutro, sin TODO", async () => {
    apiFetch.mockResolvedValueOnce(MY_PROGRAM);

    renderPage(["program_admin"]);

    for (const label of ["Período", "Sección", "Cupos", "Bloque horario"]) {
      const field = screen.getByLabelText(label);
      expect(field.disabled).toBe(true);
      expect(field.placeholder).toBe("Se define al crear la sección");
    }
    expect(screen.queryByText(/TODO/)).toBeNull();
  });
});

describe("NewCoursePage como SuperAdmin (E2-05)", () => {
  it("la carrera queda bloqueada hasta elegir la universidad", async () => {
    mockSuperadminLists();

    renderPage(["superadmin"]);

    expect(await screen.findByRole("option", { name: "Universidad de Prueba" })).toBeTruthy();
    expect(screen.getByLabelText("Carrera").disabled).toBe(true);
  });

  it("muestra solo las carreras activas de facultades activas de la universidad elegida", async () => {
    mockSuperadminLists();

    renderPage(["superadmin"]);
    await screen.findByRole("option", { name: "Universidad de Prueba" });
    fill({ Universidad: "1" });

    expect(screen.getByLabelText("Carrera").disabled).toBe(false);
    expect(screen.getByRole("option", { name: "Facultad de Ingeniería · Ingeniería Civil" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /Carrera Cerrada/ })).toBeNull();
    expect(screen.queryByRole("option", { name: /Carrera de Facultad Cerrada/ })).toBeNull();
    expect(screen.queryByRole("option", { name: /Ingeniería Comercial/ })).toBeNull();
  });

  it("completa la facultad con la de la carrera elegida y la vacía al cambiar de universidad", async () => {
    mockSuperadminLists();

    renderPage(["superadmin"]);
    await screen.findByRole("option", { name: "Universidad de Prueba" });
    fill({ Universidad: "1" });
    fill({ Carrera: "3" });

    expect(screen.getByLabelText("Facultad").value).toBe("Facultad de Ingeniería");
    fill({ Universidad: "2" });
    expect(screen.getByLabelText("Carrera").value).toBe("");
    expect(screen.getByLabelText("Facultad").value).toBe("");
  });

  it("envía la carrera elegida, sin la universidad", async () => {
    mockSuperadminLists();
    apiFetch.mockResolvedValueOnce({ id: 12 });

    const { router } = renderPage(["superadmin"]);
    await screen.findByRole("option", { name: "Universidad de Prueba" });
    fill({ Universidad: "1" });
    fill({ Carrera: "3", "Nombre del curso": "Ingeniería de Software", Sigla: "ICC4204" });
    submit();

    await waitFor(() => expect(router.state.location.pathname).toBe("/cursos/12"));
    expect(apiFetch).toHaveBeenLastCalledWith("/api/academics/courses/", {
      method: "POST",
      body: { code: "ICC4204", name: "Ingeniería de Software", program: "3" },
    });
  });
});
