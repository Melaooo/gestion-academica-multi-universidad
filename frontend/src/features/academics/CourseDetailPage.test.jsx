import { cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import CourseDetailPage from "./CourseDetailPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const PERIOD = { id: 20, code: "2026-20", start_date: "2026-08-01", end_date: "2026-12-31" };

function section(number, fields = {}) {
  return { id: 100 + number, number, capacity: 45, is_active: true, academic_period: PERIOD, ...fields };
}

// Desde E2-11 el detalle trae las secciones del curso.
const COURSE = {
  id: 12,
  code: "ICC4204",
  name: "Ingeniería de Software",
  is_active: true,
  program: { id: 3, name: "Ingeniería Civil" },
  faculty: { id: 7, name: "Facultad de Ingeniería" },
  university: { id: 1, name: "Universidad de Prueba" },
  sections: [section(1), section(2), section(3)],
};

function summaryValue(field) {
  return screen.getByText(field).closest("tr").lastChild.textContent;
}

function renderPage(entry = "/cursos/12", roles = ["program_admin"]) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session: { authenticated: true, user: { email: "jefe@prueba.cl", roles } } }} />,
        children: [{ path: "/cursos/:id", element: <CourseDetailPage /> }],
      },
    ],
    { initialEntries: [entry] },
  );
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("CourseDetailPage (E2-05)", () => {
  it("muestra la sigla, el nombre, la carrera y la facultad del curso", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage();

    expect(await screen.findByRole("heading", { name: "ICC4204 · Ingeniería de Software" })).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/courses/12/");
    expect(screen.getByText("Sigla")).toBeTruthy();
    expect(screen.getByText("Ingeniería Civil")).toBeTruthy();
    expect(screen.getByText("Facultad de Ingeniería")).toBeTruthy();
    expect(screen.getByText("Activo")).toBeTruthy();
  });

  it("no muestra TODO al usuario en los datos que todavía no existen", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage();

    await screen.findByRole("heading", { name: "ICC4204 · Ingeniería de Software" });
    expect(screen.queryByText(/TODO/)).toBeNull();
  });

  it("muestra el aviso de éxito y el botón para crear otro al venir de crearlo", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage({ pathname: "/cursos/12", state: { created: true } });

    expect(await screen.findByText("Curso creado correctamente")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Crear otro curso" }).getAttribute("href")).toBe("/cursos/nuevo");
  });

  it("no muestra el aviso si se entra directo por la URL", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage();

    await screen.findByRole("heading", { name: "ICC4204 · Ingeniería de Software" });
    expect(screen.queryByText("Curso creado correctamente")).toBeNull();
    expect(screen.queryByRole("link", { name: "Crear otro curso" })).toBeNull();
  });

  it("muestra el estado desactivado", async () => {
    apiFetch.mockResolvedValueOnce({ ...COURSE, is_active: false });

    renderPage();

    expect(await screen.findByText("Desactivado")).toBeTruthy();
  });

  it("avisa si el curso no existe", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404, data: { detail: "El curso no existe." } }));

    renderPage();

    expect(await screen.findByText("El curso no existe.")).toBeTruthy();
  });
});

describe("CourseDetailPage: la sección 1 (E2-11)", () => {
  it("muestra en las tarjetas el número, los cupos, los inscritos y el período de la sección 1", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage();

    expect(await screen.findByText("Sección 1")).toBeTruthy();
    expect(screen.getByText("45")).toBeTruthy();
    expect(screen.getByText("0 inscritos")).toBeTruthy();
    expect(screen.getByText("2026-20")).toBeTruthy();
    expect(screen.getByText("Activo")).toBeTruthy();
  });

  it("muestra el período con sus meses, como en el mockup", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage();

    await screen.findByText("Sección 1");
    expect(summaryValue("Período")).toBe("2026-20 · Agosto – Diciembre 2026");
  });

  it("muestra los dos años si el período cruza de año", async () => {
    const period = { ...PERIOD, start_date: "2026-12-01", end_date: "2027-03-31" };
    apiFetch.mockResolvedValueOnce({ ...COURSE, sections: [section(1, { academic_period: period })] });

    renderPage();

    await screen.findByText("Sección 1");
    expect(summaryValue("Período")).toBe("2026-20 · Diciembre 2026 – Marzo 2027");
  });

  it("no corre las fechas por la zona horaria: el primer día del mes sigue en su mes", async () => {
    const period = { ...PERIOD, start_date: "2026-03-01", end_date: "2026-07-01" };
    apiFetch.mockResolvedValueOnce({ ...COURSE, sections: [section(1, { academic_period: period })] });

    renderPage();

    await screen.findByText("Sección 1");
    expect(summaryValue("Período")).toBe("2026-20 · Marzo – Julio 2026");
  });

  it("usa la sección número 1 aunque no venga primera", async () => {
    apiFetch.mockResolvedValueOnce({ ...COURSE, sections: [section(2, { capacity: 30 }), section(1, { capacity: 40 })] });

    renderPage();

    expect(await screen.findByText("Sección 1")).toBeTruthy();
    expect(screen.getByText("40")).toBeTruthy();
    expect(screen.queryByText("30")).toBeNull();
  });

  it("muestra desactivado si la sección 1 está desactivada", async () => {
    apiFetch.mockResolvedValueOnce({ ...COURSE, sections: [section(1, { is_active: false })] });

    renderPage();

    expect(await screen.findByText("Desactivado")).toBeTruthy();
  });

  it("el profesor sigue sin asignar", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage();

    await screen.findByText("Sección 1");
    expect(summaryValue("Profesor asignado")).toBe("—");
  });

  it("muestra el profesor de la sección 1 como profesor asignado y lista las secciones", async () => {
    const ana = { id: 10, email: "ana@prueba.cl", full_name: "Ana Rojas" };
    apiFetch.mockResolvedValueOnce({ ...COURSE, sections: [section(1, { professor: ana }), section(2)] });

    renderPage();

    await screen.findByText("Sección 1");
    expect(summaryValue("Profesor asignado")).toBe("Ana Rojas");
    expect(screen.getByText("Secciones")).toBeTruthy();
    expect(screen.getByText("Sin profesor")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Traspasar" })).toHaveLength(1);
  });

  it("el SuperAdmin ve las secciones pero no el traspaso, que es solo del Admin de Carrera", async () => {
    const ana = { id: 10, email: "ana@prueba.cl", full_name: "Ana Rojas" };
    apiFetch.mockResolvedValueOnce({ ...COURSE, sections: [section(1, { professor: ana })] });

    renderPage("/cursos/12", ["superadmin"]);

    await screen.findByText("Secciones");
    // Ana aparece en el resumen (sección 1) y en la tabla de secciones.
    expect(screen.getAllByRole("cell", { name: "Ana Rojas" })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Traspasar" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Traspasar" })).toBeNull();
  });

  it("al venir de crearlo, el aviso dice cuántas secciones se crearon y en qué período", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage({ pathname: "/cursos/12", state: { created: true } });

    expect(await screen.findByText("Se crearon 3 secciones en el período 2026-20.")).toBeTruthy();
  });

  it("el aviso usa el singular si se creó una sola sección", async () => {
    apiFetch.mockResolvedValueOnce({ ...COURSE, sections: [section(1)] });

    renderPage({ pathname: "/cursos/12", state: { created: true } });

    expect(await screen.findByText("Se creó 1 sección en el período 2026-20.")).toBeTruthy();
  });

  it("un curso sin secciones se muestra sin romperse", async () => {
    apiFetch.mockResolvedValueOnce({ ...COURSE, sections: [] });

    renderPage({ pathname: "/cursos/12", state: { created: true } });

    expect(await screen.findByText("Sin secciones")).toBeTruthy();
    expect(screen.getByText("El curso no tiene secciones.")).toBeTruthy();
    expect(summaryValue("Período")).toBe("—");
    expect(screen.getByText("Activo")).toBeTruthy();
  });
});

describe("CourseDetailPage: editar el curso (E2-07)", () => {
  it("muestra el botón Editar, que lleva al formulario de edición", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage();

    expect((await screen.findByRole("link", { name: "Editar" })).getAttribute("href")).toBe("/cursos/12/editar");
  });

  it("el SuperAdmin también ve el botón Editar", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage("/cursos/12", ["superadmin"]);

    expect(await screen.findByRole("link", { name: "Editar" })).toBeTruthy();
  });

  it("oculta Editar si el curso está desactivado", async () => {
    apiFetch.mockResolvedValueOnce({ ...COURSE, is_active: false });

    renderPage();

    await screen.findByRole("heading", { name: "ICC4204 · Ingeniería de Software" });
    expect(screen.queryByRole("link", { name: "Editar" })).toBeNull();
  });

  it("muestra Editar aunque la sección 1 esté desactivada: lo que se edita es el curso", async () => {
    apiFetch.mockResolvedValueOnce({ ...COURSE, sections: [section(1, { is_active: false })] });

    renderPage();

    expect(await screen.findByRole("link", { name: "Editar" })).toBeTruthy();
  });

  it("muestra el aviso al volver de editarlo", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage({ pathname: "/cursos/12", state: { edited: true } });

    expect(await screen.findByText("Curso editado.")).toBeTruthy();
    expect(screen.queryByText("Curso creado correctamente")).toBeNull();
  });

  it("no muestra el aviso de editado si se entra directo por la URL", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage();

    await screen.findByRole("heading", { name: "ICC4204 · Ingeniería de Software" });
    expect(screen.queryByText("Curso editado.")).toBeNull();
  });
});
