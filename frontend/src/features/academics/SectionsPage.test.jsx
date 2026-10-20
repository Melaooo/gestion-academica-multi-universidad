import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import SectionsPage from "./SectionsPage";
import { TestLayout } from "./testUtils";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const SECTIONS_URL = "/api/academics/sections/";
const PERIODS_URL = "/api/academics/periods/";
const STAFF_URL = "/api/academics/my-program/staff/";
const PROGRAM = { id: 3, name: "Ingeniería Civil" };

// El status lo calcula la API según la fecha de hoy; aquí va fijo.
const CURRENT = { id: 1, code: "2026-20", status: "current", start_date: "2026-08-01", end_date: "2026-12-31" };
const UPCOMING = { id: 2, code: "2027-10", status: "upcoming", start_date: "2027-03-01", end_date: "2027-07-31" };
const FINISHED = { id: 3, code: "2026-10", status: "finished", start_date: "2026-03-01", end_date: "2026-07-31" };

function period(fields) {
  return { ...fields, is_active: fields.status !== "inactive", university: { id: 1, name: "Universidad de Prueba" } };
}

// Por defecto, una sección del período vigente sin profesor.
function section({ periodData = CURRENT, course: courseFields, ...fields } = {}) {
  const { status: _status, ...academicPeriod } = periodData;
  return {
    id: 1,
    number: 1,
    capacity: 40,
    is_active: true,
    academic_period: academicPeriod,
    professor: null,
    course: { id: 5, code: "ICC4204", name: "Ingeniería de Software", is_active: true, ...courseFields },
    program: PROGRAM,
    university: { id: 1, name: "Universidad de Prueba" },
    ...fields,
  };
}

// La API responde las secciones, la planta docente y los períodos según la URL pedida.
function mockApi(sections, periods = [period(CURRENT), period(UPCOMING), period(FINISHED)], staff = []) {
  apiFetch.mockImplementation((url) => {
    if (url === SECTIONS_URL) return Promise.resolve(sections);
    if (url === STAFF_URL) return Promise.resolve(staff);
    return Promise.resolve(periods);
  });
}

// Por defecto, un Admin de Carrera con su carrera en la sesión.
function session(roles) {
  return { authenticated: true, user: { email: "jefe@prueba.cl", roles, program: roles.includes("superadmin") ? null : PROGRAM } };
}

function renderPage(roles = ["program_admin"], { shell = false } = {}) {
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session: session(roles) }} shell={shell} />,
        children: [{ path: "/secciones", element: <SectionsPage /> }],
      },
    ],
    { initialEntries: ["/secciones"] },
  );
  return render(<RouterProvider router={router} />);
}

// Las filas de las tablas como "SIGLA-número", en el orden en que se ven.
function listed() {
  return screen
    .queryAllByRole("row")
    .filter((tr) => tr.closest("tbody"))
    .map((tr) => {
      const cells = within(tr).getAllByRole("cell");
      return `${cells[0].textContent}-${cells[2].textContent}`;
    });
}

// La fila de la sección indicada ("ICC4204", 2).
function row(code, number = 1) {
  return screen
    .getAllByRole("row")
    .find((tr) => tr.closest("tbody") && tr.cells[0].textContent === code && tr.cells[2].textContent === String(number));
}

function chip(name) {
  return screen.getByRole("button", { name });
}

// La métrica con el rótulo indicado.
function stat(label) {
  return screen.getByText(label, { selector: ".sga-metric__label" }).closest(".sga-metric");
}

function search(text) {
  fireEvent.change(screen.getByPlaceholderText("Buscar por sigla o nombre del curso…"), { target: { value: text } });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("SectionsPage (E2-12)", () => {
  it("lista las secciones con su sigla, curso, número, profesor, cupos y estado", async () => {
    mockApi([section()]);

    renderPage();

    expect(await screen.findByRole("link", { name: "ICC4204" })).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(SECTIONS_URL);
    expect(apiFetch).toHaveBeenCalledWith(PERIODS_URL);
    const cells = within(row("ICC4204")).getAllByRole("cell").map((cell) => cell.textContent);
    // La última celda es la columna Acciones del Admin de Carrera (E2-15 y E2-16).
    expect(cells).toEqual(["ICC4204", "Ingeniería de Software", "1", "Sin asignar", "40", "Activa", "AsignarAlumnos"]);
  });

  it("la sigla enlaza al detalle del curso", async () => {
    mockApi([section()]);

    renderPage();

    expect((await screen.findByRole("link", { name: "ICC4204" })).getAttribute("href")).toBe("/cursos/5");
  });

  it("muestra el nombre del profesor asignado", async () => {
    mockApi([section({ professor: { id: 9, email: "ana@prueba.cl", full_name: "Ana Pérez" } })]);

    renderPage();

    await screen.findByRole("link", { name: "ICC4204" });
    expect(within(row("ICC4204")).getByText("Ana Pérez")).toBeTruthy();
    expect(within(row("ICC4204")).queryByText("Sin asignar")).toBeNull();
  });

  it("parte en el período vigente", async () => {
    mockApi([
      section({ id: 1, course: { code: "ICC1001" } }),
      section({ id: 2, course: { code: "ICC2101" }, periodData: UPCOMING }),
    ]);

    renderPage();

    await screen.findByRole("table");
    expect(chip("2026-20 · vigente (1)").getAttribute("aria-pressed")).toBe("true");
    expect(listed()).toEqual(["ICC1001-1"]);
    // Con un solo período no hace falta la columna Período.
    expect(screen.queryByRole("columnheader", { name: "Período" })).toBeNull();
  });

  it("sin período vigente parte en el próximo en comenzar", async () => {
    const later = period({ id: 4, code: "2027-20", status: "upcoming", start_date: "2027-08-01", end_date: "2027-12-31" });
    mockApi([section({ periodData: FINISHED })], [period(FINISHED), later, period(UPCOMING)]);

    renderPage();

    expect((await screen.findByRole("button", { name: "2027-10 (0)" })).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("No hay secciones en este período.")).toBeTruthy();
  });

  it("sin vigente ni próximos parte en el último que terminó", async () => {
    const older = period({ id: 5, code: "2025-20", status: "finished", start_date: "2025-08-01", end_date: "2025-12-31" });
    mockApi([section({ periodData: FINISHED })], [older, period(FINISHED)]);

    renderPage();

    expect((await screen.findByRole("button", { name: "2026-10 (1)" })).getAttribute("aria-pressed")).toBe("true");
    expect(listed()).toEqual(["ICC4204-1"]);
  });

  it("no parte en un período desactivado; sin otros parte en Todos", async () => {
    mockApi([section()], [period({ ...CURRENT, status: "inactive" })]);

    renderPage();

    expect((await screen.findByRole("button", { name: "Todos (1)" })).getAttribute("aria-pressed")).toBe("true");
    expect(listed()).toEqual(["ICC4204-1"]);
  });

  it("muestra el chip del período vigente aunque no tenga secciones", async () => {
    mockApi([section({ periodData: FINISHED })]);

    renderPage();

    expect((await screen.findByRole("button", { name: "2026-20 · vigente (0)" })).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("No hay secciones en este período.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("ordena los chips del período más reciente al más antiguo, después de Todos", async () => {
    mockApi([
      section({ id: 1, periodData: FINISHED }),
      section({ id: 2, periodData: UPCOMING }),
      section({ id: 3 }),
    ]);

    renderPage();

    await screen.findByRole("table");
    const names = within(screen.getByRole("group", { name: "Período" }))
      .getAllByRole("button")
      .map((button) => button.textContent);
    expect(names).toEqual(["Todos (3)", "2027-10 (1)", "2026-20 · vigente (1)", "2026-10 (1)"]);
  });

  it("al elegir otro período cambian las secciones", async () => {
    mockApi([
      section({ id: 1, course: { code: "ICC1001" } }),
      section({ id: 2, course: { code: "ICC2101" }, periodData: UPCOMING }),
    ]);

    renderPage();

    await screen.findByRole("table");
    fireEvent.click(chip("2027-10 (1)"));

    expect(listed()).toEqual(["ICC2101-1"]);
    expect(chip("2027-10 (1)").getAttribute("aria-pressed")).toBe("true");
    expect(chip("2026-20 · vigente (1)").getAttribute("aria-pressed")).toBe("false");
  });

  it("Todos muestra las secciones de todos los períodos, con su período", async () => {
    mockApi([
      section({ id: 1, course: { code: "ICC1001" } }),
      section({ id: 2, course: { code: "ICC2101" }, periodData: UPCOMING }),
    ]);

    renderPage();

    await screen.findByRole("table");
    fireEvent.click(chip("Todos (2)"));

    expect(listed()).toEqual(["ICC1001-1", "ICC2101-1"]);
    expect(screen.getByRole("columnheader", { name: "Período" })).toBeTruthy();
    expect(within(row("ICC2101")).getByText("2027-10")).toBeTruthy();
  });

  it("agrupa en un solo chip el mismo período de varias universidades", async () => {
    const otherCurrent = { ...CURRENT, id: 7 };
    mockApi(
      [section({ id: 1 }), section({ id: 2, course: { id: 6, code: "ECO1000" }, periodData: otherCurrent })],
      [period(CURRENT), { ...period(otherCurrent), university: { id: 2, name: "Otra Universidad" } }],
    );

    renderPage(["superadmin"]);

    await screen.findByRole("table");
    expect(screen.getAllByRole("button", { name: /^2026-20/ })).toHaveLength(1);
    expect(listed()).toEqual(["ICC4204-1", "ECO1000-1"]);
  });

  it("busca por sigla o nombre del curso, sin importar mayúsculas", async () => {
    mockApi([
      section({ id: 1, course: { id: 1, code: "ICC1001", name: "Programación" } }),
      section({ id: 2, course: { id: 2, code: "ICC4204", name: "Ingeniería de Software" } }),
    ]);

    renderPage();

    await screen.findByRole("table");
    search("icc1001");
    expect(listed()).toEqual(["ICC1001-1"]);

    search("SOFTWARE");
    expect(listed()).toEqual(["ICC4204-1"]);

    search("química");
    expect(listed()).toEqual([]);
    expect(screen.getByText("Ninguna sección coincide con la búsqueda.")).toBeTruthy();
  });

  it("la búsqueda se aplica dentro del período elegido", async () => {
    mockApi([section({ id: 1 }), section({ id: 2, periodData: UPCOMING })]);

    renderPage();

    await screen.findByRole("table");
    search("ICC4204");

    expect(listed()).toEqual(["ICC4204-1"]);
    expect(within(row("ICC4204")).queryByText("2027-10")).toBeNull();
  });

  it("cuenta las secciones del período elegido en las tarjetas, sin la búsqueda", async () => {
    mockApi([
      section({ id: 1, number: 1 }),
      section({ id: 2, number: 2, professor: { id: 9, email: "ana@prueba.cl", full_name: "Ana Pérez" } }),
      section({ id: 3, number: 3, is_active: false }),
      section({ id: 4, number: 1, periodData: UPCOMING }),
    ]);

    renderPage();

    await screen.findByRole("heading", { name: "Desactivadas" });
    search("nada");
    expect(within(stat("Secciones")).getByText("2")).toBeTruthy();
    expect(within(stat("Sin profesor")).getByText("1")).toBeTruthy();
    expect(within(stat("Desactivadas")).getByText("1")).toBeTruthy();

    fireEvent.click(chip("Todos (4)"));
    expect(within(stat("Secciones")).getByText("3")).toBeTruthy();
    expect(within(stat("Sin profesor")).getByText("2")).toBeTruthy();
  });

  it("muestra las desactivadas en su propia sección, atenuadas", async () => {
    mockApi([section({ id: 1, number: 1, is_active: false }), section({ id: 2, number: 2 })]);

    renderPage();

    const heading = await screen.findByRole("heading", { name: "Desactivadas" });
    const [activeTable, inactiveTable] = screen.getAllByRole("table");
    expect(within(activeTable).getAllByRole("row")).toHaveLength(2);
    expect(within(inactiveTable).getByText("Desactivada")).toBeTruthy();
    expect(row("ICC4204", 1).closest(".sga-academics-inactive")).toBeTruthy();
    expect(row("ICC4204", 2).closest(".sga-academics-inactive")).toBeNull();
    // La sección va después de la tabla de activas.
    expect(activeTable.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("si todas están desactivadas, lo avisa y las muestra en su sección", async () => {
    mockApi([section({ is_active: false })]);

    renderPage();

    expect(await screen.findByText("No hay secciones activas que mostrar.")).toBeTruthy();
    expect(screen.getAllByRole("table")).toHaveLength(1);
  });

  it("avisa si el curso de la sección está desactivado", async () => {
    mockApi([section({ id: 1, course: { is_active: false } }), section({ id: 2, number: 2 })]);

    renderPage();

    await screen.findByRole("table");
    expect(within(row("ICC4204", 1)).getByText("Activa")).toBeTruthy();
    expect(within(row("ICC4204", 1)).getByText("Curso desactivado")).toBeTruthy();
    expect(within(row("ICC4204", 2)).queryByText("Curso desactivado")).toBeNull();
  });

  it("muestra Cargando… mientras espera la API", () => {
    apiFetch.mockReturnValue(new Promise(() => {}));

    renderPage();

    // Las métricas y la tabla dicen «Cargando…» a los lectores de pantalla.
    expect(screen.getAllByText("Cargando…").length).toBeGreaterThan(0);
  });

  it("avisa si no hay secciones", async () => {
    mockApi([]);

    renderPage();

    expect(await screen.findByText("No hay secciones registradas.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("avisa si no se pudieron cargar", async () => {
    apiFetch.mockImplementation((url) =>
      url === PERIODS_URL ? Promise.reject(Object.assign(new Error("500"), { status: 500 })) : Promise.resolve([]),
    );

    renderPage();

    expect(await screen.findByText("No se pudieron cargar las secciones.")).toBeTruthy();
    expect(screen.queryByText("Cargando…")).toBeNull();
  });

  it("no muestra TODO al usuario", async () => {
    mockApi([section()]);

    renderPage();

    await screen.findByRole("table");
    expect(screen.queryByText(/TODO/)).toBeNull();
  });

  it("muestra la carrera y la universidad solo al SuperAdmin", async () => {
    mockApi([section()]);

    renderPage(["superadmin"]);

    await screen.findByRole("table");
    for (const name of ["Carrera", "Universidad"]) {
      expect(screen.getByRole("columnheader", { name })).toBeTruthy();
    }
    expect(within(row("ICC4204")).getByText("Ingeniería Civil")).toBeTruthy();
    expect(within(row("ICC4204")).getByText("Universidad de Prueba")).toBeTruthy();
  });

  it("al Admin de Carrera no le muestra esas columnas", async () => {
    mockApi([section()]);

    renderPage();

    await screen.findByRole("table");
    for (const name of ["Carrera", "Universidad"]) {
      expect(screen.queryByRole("columnheader", { name })).toBeNull();
    }
  });

  it("muestra la carrera del Admin de Carrera en el título", async () => {
    mockApi([]);

    renderPage(["program_admin"], { shell: true });

    expect(await screen.findByRole("heading", { level: 1, name: "Secciones · Ingeniería Civil" })).toBeTruthy();
  });

  it("el título del SuperAdmin no lleva carrera", async () => {
    mockApi([]);

    renderPage(["superadmin"], { shell: true });

    expect(await screen.findByRole("heading", { level: 1, name: "Secciones" })).toBeTruthy();
  });
});

const ANA = { id: 3, email: "ana@prueba.cl", full_name: "Ana Rojas" };
const BETO = { id: 4, email: "beto@prueba.cl", full_name: "Beto Soto" };
const STAFF = [
  { id: 7, professor: ANA },
  { id: 8, professor: BETO },
];

describe("SectionsPage · asignar profesor (E2-15)", () => {
  it("al Admin de Carrera le ofrece Asignar o Cambiar en la columna Acciones", async () => {
    mockApi([section({ id: 1 }), section({ id: 2, number: 2, professor: ANA })], undefined, STAFF);

    renderPage();

    await screen.findByRole("table");
    expect(screen.getByRole("columnheader", { name: "Acciones" })).toBeTruthy();
    expect(within(row("ICC4204", 1)).getByRole("button", { name: /Asignar profesor/ })).toBeTruthy();
    expect(within(row("ICC4204", 2)).getByRole("button", { name: /Cambiar profesor/ })).toBeTruthy();
  });

  it("pide la planta docente una sola vez", async () => {
    mockApi([section({ id: 1 }), section({ id: 2, number: 2 })], undefined, STAFF);

    renderPage();

    await screen.findByRole("table");
    expect(apiFetch.mock.calls.filter(([url]) => url === STAFF_URL)).toHaveLength(1);
  });

  it("al SuperAdmin no le muestra la columna ni pide la planta", async () => {
    mockApi([section()], undefined, STAFF);

    renderPage(["superadmin"]);

    await screen.findByRole("table");
    expect(screen.queryByRole("columnheader", { name: "Acciones" })).toBeNull();
    expect(screen.queryByRole("button", { name: /profesor de/ })).toBeNull();
    expect(apiFetch).not.toHaveBeenCalledWith(STAFF_URL);
  });

  it("en una sección desactivada no ofrece asignar", async () => {
    mockApi([section({ id: 1 }), section({ id: 2, number: 2, is_active: false })], undefined, STAFF);

    renderPage();

    await screen.findByRole("heading", { name: "Desactivadas" });
    expect(within(row("ICC4204", 1)).getByRole("button", { name: /Asignar profesor/ })).toBeTruthy();
    expect(within(row("ICC4204", 2)).queryByRole("button")).toBeNull();
  });

  it("al asignar, la fila muestra al profesor nuevo y las tarjetas se actualizan", async () => {
    mockApi([section()], undefined, STAFF);
    renderPage();
    await screen.findByRole("table");
    expect(within(stat("Sin profesor")).getByText("1")).toBeTruthy();
    expect(within(row("ICC4204")).getByText("Sin asignar")).toBeTruthy();
    const base = apiFetch.getMockImplementation();
    apiFetch.mockImplementation((url, options = {}) =>
      options.method === "PUT" ? Promise.resolve({ id: 1, professor: BETO }) : base(url, options),
    );

    fireEvent.click(within(row("ICC4204")).getByRole("button", { name: /Asignar profesor/ }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(BETO.id) } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(await within(row("ICC4204")).findByText("Beto Soto")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/sections/1/professor/", {
      method: "PUT",
      body: { professor: 4 },
    });
    expect(within(row("ICC4204")).queryByText("Sin asignar")).toBeNull();
    expect(within(stat("Sin profesor")).getByText("0")).toBeTruthy();
    expect(within(row("ICC4204")).getByRole("button", { name: /Cambiar profesor/ })).toBeTruthy();
  });

  it("al cambiar, la fila pasa del profesor anterior al nuevo", async () => {
    mockApi([section({ professor: ANA })], undefined, STAFF);
    renderPage();
    await screen.findByRole("table");
    expect(within(row("ICC4204")).getByText("Ana Rojas")).toBeTruthy();
    const base = apiFetch.getMockImplementation();
    apiFetch.mockImplementation((url, options = {}) =>
      options.method === "PUT" ? Promise.resolve({ id: 1, professor: BETO }) : base(url, options),
    );

    fireEvent.click(within(row("ICC4204")).getByRole("button", { name: /Cambiar profesor/ }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(BETO.id) } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    expect(await within(row("ICC4204")).findByText("Beto Soto")).toBeTruthy();
    expect(within(row("ICC4204")).queryByText("Ana Rojas")).toBeNull();
    expect(within(stat("Sin profesor")).getByText("0")).toBeTruthy();
  });

  it("cada sección enlaza a sus alumnos, también las desactivadas", async () => {
    mockApi([section({ id: 1 }), section({ id: 2, number: 2, is_active: false })], undefined, STAFF);

    renderPage();

    await screen.findByRole("heading", { name: "Desactivadas" });
    const first = within(row("ICC4204", 1)).getByRole("link", { name: "Alumnos de ICC4204 · sección 1" });
    expect(first.getAttribute("href")).toBe("/secciones/1/alumnos");
    const second = within(row("ICC4204", 2)).getByRole("link", { name: "Alumnos de ICC4204 · sección 2" });
    expect(second.getAttribute("href")).toBe("/secciones/2/alumnos");
  });

  it("al SuperAdmin no le muestra el enlace a los alumnos", async () => {
    mockApi([section()], undefined, STAFF);

    renderPage(["superadmin"]);

    await screen.findByRole("table");
    expect(screen.queryByRole("link", { name: /^Alumnos/ })).toBeNull();
  });

  it("avisa si no se pudo cargar la planta docente", async () => {
    apiFetch.mockImplementation((url) =>
      url === STAFF_URL
        ? Promise.reject(Object.assign(new Error("500"), { status: 500 }))
        : Promise.resolve(url === SECTIONS_URL ? [section()] : [period(CURRENT)]),
    );

    renderPage();

    expect(await screen.findByText("No se pudo cargar la planta docente.")).toBeTruthy();
    expect(within(row("ICC4204")).getByRole("button", { name: /Asignar profesor/ }).disabled).toBe(true);
  });
});
