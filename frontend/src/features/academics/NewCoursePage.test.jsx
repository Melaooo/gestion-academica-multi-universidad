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

// El Admin de Carrera recibe solo los de su universidad; el SuperAdmin, los de todas.
const PRUEBA = { id: 1, name: "Universidad de Prueba" };
const OWN_PERIODS = [
  { id: 20, code: "2026-20", is_active: true, university: PRUEBA },
  { id: 21, code: "2027-10", is_active: true, university: PRUEBA },
  { id: 22, code: "2025-20", is_active: false, university: PRUEBA },
];
const ALL_PERIODS = [...OWN_PERIODS, { id: 30, code: "2026-10", is_active: true, university: { id: 2, name: "Otra Universidad" } }];

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

// Responde según la URL, porque la pantalla pide sus listas en dos efectos.
// Cada valor es la respuesta o un Error, que se rechaza; `post` es la respuesta al crear.
function mockApi(responses) {
  apiFetch.mockImplementation((url, options) => {
    const value = options?.method === "POST" ? responses.post : responses[url];
    return value instanceof Error ? Promise.reject(value) : Promise.resolve(value);
  });
}

function mockProgramAdmin({ periods = OWN_PERIODS, ...rest } = {}) {
  mockApi({ "/api/organization/my-program/": MY_PROGRAM, "/api/academics/periods/": periods, ...rest });
}

function mockSuperadmin({ periods = ALL_PERIODS, ...rest } = {}) {
  mockApi({
    "/api/institutions/universities/": UNIVERSITIES,
    "/api/organization/faculties/": FACULTIES,
    "/api/organization/programs/": PROGRAMS,
    "/api/academics/periods/": periods,
    ...rest,
  });
}

function optionNames(label) {
  return [...screen.getByLabelText(label).options].filter((o) => !o.disabled).map((o) => o.textContent);
}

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

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("NewCoursePage como Admin de Carrera (E2-05)", () => {
  it("no elige universidad ni carrera y ve la facultad de su carrera", async () => {
    mockProgramAdmin();

    renderPage(["program_admin"]);

    await waitFor(() => expect(screen.getByLabelText("Facultad").value).toBe("Facultad de Ingeniería"));
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/my-program/");
    expect(screen.queryByLabelText("Universidad")).toBeNull();
    expect(screen.queryByLabelText("Carrera")).toBeNull();
  });

  it("crea el curso con sus secciones y va al detalle con el aviso de creado (E2-11)", async () => {
    mockProgramAdmin({ post: { id: 12, code: "ICC4204" } });

    const { router } = renderPage(["program_admin"]);
    await screen.findByRole("option", { name: "2026-20" });
    fill({
      "Nombre del curso": "Ingeniería de Software",
      Sigla: "icc4204",
      Período: "20",
      "Cantidad de secciones": "3",
      "Cupos por sección": "45",
    });
    submit();

    await waitFor(() => expect(router.state.location.pathname).toBe("/cursos/12"));
    expect(router.state.location.state).toEqual({ created: true });
    expect(apiFetch).toHaveBeenLastCalledWith("/api/academics/courses/", {
      method: "POST",
      body: {
        code: "icc4204",
        name: "Ingeniería de Software",
        academic_period: "20",
        section_count: "3",
        capacity: "45",
      },
    });
  });

  it("muestra el error de sigla repetida bajo el campo y se queda en el formulario", async () => {
    mockProgramAdmin({ post: apiError(400, { code: ["Ya existe un curso con esa sigla en esta carrera."] }) });

    const { router } = renderPage(["program_admin"]);
    fill({ "Nombre del curso": "Ingeniería de Software", Sigla: "ICC4204" });
    submit();

    expect(await screen.findByText("Ya existe un curso con esa sigla en esta carrera.")).toBeTruthy();
    // El foco va al primer campo con error.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Sigla")));
    expect(router.state.location.pathname).toBe("/cursos/nuevo");
    expect(screen.getByRole("button", { name: "Crear curso" }).disabled).toBe(false);
  });

  it("muestra el aviso de la API si su carrera está desactivada", async () => {
    mockApi({
      "/api/organization/my-program/": apiError(403, { detail: "Tu carrera está desactivada." }),
      "/api/academics/periods/": OWN_PERIODS,
    });

    renderPage(["program_admin"]);

    expect(await screen.findByText("Tu carrera está desactivada.")).toBeTruthy();
  });

  it("solo el bloque horario se ve bloqueado, con un texto neutro y sin TODO", async () => {
    mockProgramAdmin();

    renderPage(["program_admin"]);

    const schedule = screen.getByLabelText("Bloque horario");
    expect(schedule.disabled).toBe(true);
    expect(schedule.placeholder).toBe("Disponible próximamente");
    for (const label of ["Período", "Cantidad de secciones", "Cupos por sección"]) {
      expect(screen.getByLabelText(label).disabled).toBe(false);
    }
    expect(screen.queryByText(/TODO/)).toBeNull();
  });

  it("los placeholders son ejemplos y la sigla no se corrige ni se capitaliza sola", () => {
    mockProgramAdmin();

    renderPage(["program_admin"]);

    expect(screen.getByLabelText("Nombre del curso").placeholder).toBe("Ej.: Taller de Proyectos de Ingeniería");
    expect(screen.getByLabelText("Cupos por sección").placeholder).toBe("Ej.: 45");
    const code = screen.getByLabelText("Sigla");
    expect(code.placeholder).toBe("Ej.: ICC4204");
    expect(code.getAttribute("spellcheck")).toBe("false");
    expect(code.getAttribute("autocapitalize")).toBe("none");
  });
});

describe("NewCoursePage: período, secciones y cupos (E2-11)", () => {
  it("pide los períodos y ofrece solo los activos, por su código", async () => {
    mockProgramAdmin();

    renderPage(["program_admin"]);

    await screen.findByRole("option", { name: "2026-20" });
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/periods/");
    expect(optionNames("Período")).toEqual(["2026-20", "2027-10"]);
  });

  it("avisa si la universidad no tiene períodos activos", async () => {
    mockProgramAdmin({ periods: [{ ...OWN_PERIODS[2] }] });

    renderPage(["program_admin"]);

    expect(await screen.findByRole("option", { name: "No hay períodos activos en la universidad" })).toBeTruthy();
  });

  it("avisa si no se pudieron cargar los períodos", async () => {
    mockProgramAdmin({ periods: apiError(500, null) });

    renderPage(["program_admin"]);

    expect(await screen.findByText("No se pudieron cargar los períodos.")).toBeTruthy();
  });

  it("la cantidad parte en 1 y los campos tienen los límites de la API", async () => {
    mockProgramAdmin();

    renderPage(["program_admin"]);

    const count = screen.getByLabelText("Cantidad de secciones");
    const capacity = screen.getByLabelText("Cupos por sección");
    expect(count.value).toBe("1");
    expect([count.min, count.max]).toEqual(["1", "20"]);
    expect([capacity.min, capacity.max]).toEqual(["1", "200"]);
    for (const field of [screen.getByLabelText("Período"), count, capacity]) {
      expect(field.required).toBe(true);
    }
  });

  it("muestra los errores de la API bajo el período, la cantidad y los cupos", async () => {
    mockProgramAdmin({
      post: apiError(400, {
        academic_period: ["El período académico está desactivado."],
        section_count: ["Asegúrese de que este valor es menor o igual a 20."],
        capacity: ["Asegúrese de que este valor es mayor o igual a 1."],
      }),
    });

    const { router } = renderPage(["program_admin"]);
    fill({ "Nombre del curso": "Ingeniería de Software", Sigla: "ICC4204" });
    submit();

    expect(await screen.findByText("El período académico está desactivado.")).toBeTruthy();
    expect(screen.getByText("Asegúrese de que este valor es menor o igual a 20.")).toBeTruthy();
    expect(screen.getByText("Asegúrese de que este valor es mayor o igual a 1.")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/cursos/nuevo");
  });
});

describe("NewCoursePage como SuperAdmin (E2-05)", () => {
  it("la carrera queda bloqueada hasta elegir la universidad", async () => {
    mockSuperadmin();

    renderPage(["superadmin"]);

    expect(await screen.findByRole("option", { name: "Universidad de Prueba" })).toBeTruthy();
    expect(screen.getByLabelText("Carrera").disabled).toBe(true);
  });

  it("muestra solo las carreras activas de facultades activas de la universidad elegida", async () => {
    mockSuperadmin();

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
    mockSuperadmin();

    renderPage(["superadmin"]);
    await screen.findByRole("option", { name: "Universidad de Prueba" });
    fill({ Universidad: "1" });
    fill({ Carrera: "3" });

    expect(screen.getByLabelText("Facultad").value).toBe("Facultad de Ingeniería");
    fill({ Universidad: "2" });
    expect(screen.getByLabelText("Carrera").value).toBe("");
    expect(screen.getByLabelText("Facultad").value).toBe("");
  });

  it("envía la carrera y el período elegidos, sin la universidad", async () => {
    mockSuperadmin({ post: { id: 12 } });

    const { router } = renderPage(["superadmin"]);
    await screen.findByRole("option", { name: "Universidad de Prueba" });
    fill({ Universidad: "1" });
    fill({
      Carrera: "3",
      "Nombre del curso": "Ingeniería de Software",
      Sigla: "ICC4204",
      Período: "21",
      "Cupos por sección": "40",
    });
    submit();

    await waitFor(() => expect(router.state.location.pathname).toBe("/cursos/12"));
    expect(apiFetch).toHaveBeenLastCalledWith("/api/academics/courses/", {
      method: "POST",
      body: {
        code: "ICC4204",
        name: "Ingeniería de Software",
        program: "3",
        academic_period: "21",
        section_count: "1",
        capacity: "40",
      },
    });
  });

  it("el período queda bloqueado hasta elegir la universidad (E2-11)", async () => {
    mockSuperadmin();

    renderPage(["superadmin"]);

    await screen.findByRole("option", { name: "Universidad de Prueba" });
    expect(screen.getByLabelText("Período").disabled).toBe(true);
  });

  it("ofrece solo los períodos activos de la universidad elegida (E2-11)", async () => {
    mockSuperadmin();

    renderPage(["superadmin"]);
    await screen.findByRole("option", { name: "Universidad de Prueba" });
    fill({ Universidad: "1" });

    expect(optionNames("Período")).toEqual(["2026-20", "2027-10"]);
    fill({ Universidad: "2" });
    expect(optionNames("Período")).toEqual(["2026-10"]);
  });

  it("vacía el período al cambiar de universidad (E2-11)", async () => {
    mockSuperadmin();

    renderPage(["superadmin"]);
    await screen.findByRole("option", { name: "Universidad de Prueba" });
    fill({ Universidad: "1" });
    fill({ Período: "20" });

    expect(screen.getByLabelText("Período").value).toBe("20");
    fill({ Universidad: "2" });
    expect(screen.getByLabelText("Período").value).toBe("");
  });
});
