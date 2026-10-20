import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import CoursesPage from "./CoursesPage";
import { TestLayout } from "./testUtils";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const PROGRAM = { id: 3, name: "Ingeniería Civil" };

function course(fields) {
  return {
    id: 1,
    code: "ICC4204",
    name: "Ingeniería de Software",
    is_active: true,
    program: PROGRAM,
    faculty: { id: 7, name: "Facultad de Ingeniería" },
    university: { id: 1, name: "Universidad de Prueba" },
    ...fields,
  };
}

// Por defecto, un Admin de Carrera con su carrera en la sesión.
function session(roles) {
  return { authenticated: true, user: { email: "jefe@prueba.cl", roles, program: roles.includes("superadmin") ? null : PROGRAM } };
}

function renderPage(roles = ["program_admin"], entry = "/cursos", { shell = false } = {}) {
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session: session(roles) }} shell={shell} />,
        children: [{ path: "/cursos", element: <CoursesPage /> }],
      },
    ],
    { initialEntries: [entry] },
  );
  return render(<RouterProvider router={router} />);
}

// La fila de la tabla que contiene la sigla del curso.
function row(code) {
  return screen.getByText(code).closest("tr");
}

// La métrica con el rótulo indicado ("Cursos" o "Desactivados").
function stat(label) {
  return screen.getByText(label, { selector: ".sga-metric__label" }).closest(".sga-metric");
}

function search(text) {
  fireEvent.change(screen.getByPlaceholderText("Buscar por sigla o nombre…"), { target: { value: text } });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("CoursesPage (E2-06)", () => {
  it("lista los cursos con su sigla, nombre y estado", async () => {
    apiFetch.mockResolvedValueOnce([course()]);

    renderPage();

    expect(await screen.findByRole("link", { name: "ICC4204" })).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/courses/");
    expect(screen.getByRole("link", { name: "ICC4204" }).getAttribute("href")).toBe("/cursos/1");
    expect(within(row("ICC4204")).getByText("Ingeniería de Software")).toBeTruthy();
    expect(within(row("ICC4204")).getByText("Activo")).toBeTruthy();
    // La lista no trae las secciones de cada curso: no hay una columna que siempre diga «—».
    expect(screen.queryByRole("columnheader", { name: "Secciones" })).toBeNull();
  });

  it("enlaza el botón para crear un curso", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderPage();

    expect((await screen.findByRole("link", { name: "Nuevo curso" })).getAttribute("href")).toBe("/cursos/nuevo");
  });

  it("avisa si no hay cursos", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderPage();

    expect(await screen.findByText("No hay cursos registrados.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("avisa si no se pudieron cargar", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 }));

    renderPage();

    expect(await screen.findByText("No se pudieron cargar los cursos.")).toBeTruthy();
  });

  it("no muestra TODO al usuario", async () => {
    apiFetch.mockResolvedValueOnce([course()]);

    renderPage();

    await screen.findByRole("link", { name: "ICC4204" });
    expect(screen.queryByText(/TODO/)).toBeNull();
  });

  it("muestra la carrera, la facultad y la universidad solo al SuperAdmin", async () => {
    apiFetch.mockResolvedValueOnce([course()]);

    renderPage(["superadmin"]);

    await screen.findByRole("link", { name: "ICC4204" });
    for (const name of ["Carrera", "Facultad", "Universidad"]) {
      expect(screen.getByRole("columnheader", { name })).toBeTruthy();
    }
    expect(within(row("ICC4204")).getByText("Ingeniería Civil")).toBeTruthy();
    expect(within(row("ICC4204")).getByText("Facultad de Ingeniería")).toBeTruthy();
    expect(within(row("ICC4204")).getByText("Universidad de Prueba")).toBeTruthy();
  });

  it("al Admin de Carrera no le muestra esas columnas", async () => {
    apiFetch.mockResolvedValueOnce([course()]);

    renderPage();

    await screen.findByRole("link", { name: "ICC4204" });
    for (const name of ["Carrera", "Facultad", "Universidad"]) {
      expect(screen.queryByRole("columnheader", { name })).toBeNull();
    }
  });

  it("muestra la carrera del Admin de Carrera en el título", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderPage(["program_admin"], "/cursos", { shell: true });

    expect(await screen.findByRole("heading", { level: 1, name: "Cursos · Ingeniería Civil" })).toBeTruthy();
  });

  it("el título del SuperAdmin no lleva carrera", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderPage(["superadmin"], "/cursos", { shell: true });

    expect(await screen.findByRole("heading", { level: 1, name: "Cursos" })).toBeTruthy();
  });

  it("muestra los desactivados en su propia sección, atenuados", async () => {
    apiFetch.mockResolvedValueOnce([
      course({ id: 1, code: "ICC1001", name: "Programación", is_active: false }),
      course({ id: 2, code: "ICC4204" }),
    ]);

    renderPage();

    const heading = await screen.findByRole("heading", { name: "Desactivados" });
    const [activeTable, inactiveTable] = screen.getAllByRole("table");
    expect(within(activeTable).getByText("ICC4204")).toBeTruthy();
    expect(within(activeTable).queryByText("ICC1001")).toBeNull();
    expect(within(inactiveTable).getByText("ICC1001")).toBeTruthy();
    expect(within(row("ICC1001")).getByText("Desactivado")).toBeTruthy();
    expect(row("ICC1001").closest(".sga-academics-inactive")).toBeTruthy();
    expect(row("ICC4204").closest(".sga-academics-inactive")).toBeNull();
    // La sección va después de la tabla de activos.
    expect(activeTable.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("no muestra la sección de desactivados si no hay ninguno", async () => {
    apiFetch.mockResolvedValueOnce([course()]);

    renderPage();

    await screen.findByRole("link", { name: "ICC4204" });
    expect(screen.queryByRole("heading", { name: "Desactivados" })).toBeNull();
    expect(screen.getAllByRole("table")).toHaveLength(1);
  });

  it("si todos están desactivados, lo avisa y los muestra en su sección", async () => {
    apiFetch.mockResolvedValueOnce([course({ is_active: false })]);

    renderPage();

    expect(await screen.findByText("No hay cursos activos que mostrar.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Desactivados" })).toBeTruthy();
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(row("ICC4204").closest(".sga-academics-inactive")).toBeTruthy();
  });

  it("cuenta los activos y los desactivados en las tarjetas", async () => {
    apiFetch.mockResolvedValueOnce([
      course({ id: 1, code: "ICC1001" }),
      course({ id: 2, code: "ICC2101" }),
      course({ id: 3, code: "ICC4204", is_active: false }),
    ]);

    renderPage();

    await screen.findByRole("link", { name: "ICC1001" });
    expect(within(stat("Cursos")).getByText("2")).toBeTruthy();
    expect(within(stat("Desactivados")).getByText("1")).toBeTruthy();
  });

  it("busca por sigla y por nombre, sin importar mayúsculas", async () => {
    apiFetch.mockResolvedValueOnce([
      course({ id: 1, code: "ICC1001", name: "Programación" }),
      course({ id: 2, code: "ICC4204", name: "Ingeniería de Software" }),
    ]);

    renderPage();
    await screen.findByRole("link", { name: "ICC1001" });

    search("icc42");
    expect(screen.getByRole("link", { name: "ICC4204" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "ICC1001" })).toBeNull();

    search("PROGRAM");
    expect(screen.getByRole("link", { name: "ICC1001" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "ICC4204" })).toBeNull();
  });

  it("la búsqueda también filtra los desactivados", async () => {
    apiFetch.mockResolvedValueOnce([
      course({ id: 1, code: "ICC1001", name: "Programación", is_active: false }),
      course({ id: 2, code: "ICC4204" }),
    ]);

    renderPage();
    await screen.findByRole("heading", { name: "Desactivados" });

    search("ICC4204");

    expect(screen.queryByRole("heading", { name: "Desactivados" })).toBeNull();
    expect(screen.queryByRole("link", { name: "ICC1001" })).toBeNull();
  });

  it("avisa si ningún curso coincide con la búsqueda", async () => {
    apiFetch.mockResolvedValueOnce([course()]);

    renderPage();
    await screen.findByRole("link", { name: "ICC4204" });

    search("XYZ");

    expect(screen.getByText("Ningún curso coincide con la búsqueda.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("las tarjetas cuentan todos los cursos, no solo los de la búsqueda", async () => {
    apiFetch.mockResolvedValueOnce([
      course({ id: 1, code: "ICC1001" }),
      course({ id: 2, code: "ICC4204" }),
      course({ id: 3, code: "ICC9999", is_active: false }),
    ]);

    renderPage();
    await screen.findByRole("link", { name: "ICC1001" });

    search("ICC4204");

    expect(within(stat("Cursos")).getByText("2")).toBeTruthy();
    expect(within(stat("Desactivados")).getByText("1")).toBeTruthy();
  });
});

describe("CoursesPage: aviso al eliminar un curso (E2-08)", () => {
  it("muestra el aviso al volver de eliminar un curso", async () => {
    apiFetch.mockResolvedValueOnce([course()]);

    renderPage(["program_admin"], { pathname: "/cursos", state: { deleted: true } });

    expect(await screen.findByRole("status")).toBeTruthy();
    expect(screen.getByText("Curso eliminado.")).toBeTruthy();
  });

  it("no muestra el aviso si se entra directo por la URL", async () => {
    apiFetch.mockResolvedValueOnce([course()]);

    renderPage();

    await screen.findByRole("link", { name: "ICC4204" });
    expect(screen.queryByText("Curso eliminado.")).toBeNull();
  });
});
