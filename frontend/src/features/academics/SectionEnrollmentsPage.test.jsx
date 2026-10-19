import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import SectionEnrollmentsPage from "./SectionEnrollmentsPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const SECTIONS_URL = "/api/academics/sections/";
const STUDENTS_URL = "/api/academics/sections/5/students/";
const CANDIDATES_URL = "/api/academics/sections/5/students/candidates/";

const BETO = { id: 4, email: "beto@prueba.cl", full_name: "Beto Soto" };
const CARLA = { id: 6, email: "carla@prueba.cl", full_name: "Carla Díaz" };

function section(fields) {
  return {
    id: 5,
    number: 1,
    capacity: 40,
    is_active: true,
    professor: null,
    academic_period: { id: 1, code: "2026-20", start_date: "2026-08-01", end_date: "2026-12-31" },
    course: { id: 1, code: "ICC4204", name: "Ingeniería de Software", is_active: true },
    ...fields,
  };
}

// Una inscripción como la lista la API: id de la inscripción y el alumno.
function enrollment(id, student) {
  return { id, student };
}

// Responde según la URL, como la API. `state` se puede modificar desde los manejadores de
// POST y DELETE para que la recarga vea el cambio.
function mockApi(state, { onPost, onDelete } = {}) {
  apiFetch.mockImplementation((url, options = {}) => {
    if (options.method === "POST") return onPost(options.body);
    if (options.method === "DELETE") return onDelete(url);
    if (url === SECTIONS_URL) return Promise.resolve(state.sections ?? [section()]);
    if (url === STUDENTS_URL) return Promise.resolve(state.students ?? []);
    if (url === CANDIDATES_URL) return Promise.resolve(state.candidates ?? []);
    return Promise.reject(new Error(`URL inesperada: ${url}`));
  });
}

// Un Admin de Carrera con su carrera en la sesión, como la entrega el guard de la ruta.
const SESSION = {
  authenticated: true,
  user: { email: "jefe@prueba.cl", roles: ["program_admin"], program: { id: 3, name: "Ingeniería Civil" } },
};

function renderPage() {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session: SESSION }} />,
        children: [{ path: "/secciones/:id/alumnos", element: <SectionEnrollmentsPage /> }],
      },
    ],
    { initialEntries: ["/secciones/5/alumnos"] },
  );
  return render(<RouterProvider router={router} />);
}

function stat(label) {
  return screen.getByText(label).closest(".org-stat");
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("SectionEnrollmentsPage (E2-16 y E2-17)", () => {
  it("muestra la sección y lista a los alumnos inscritos con su nombre y correo", async () => {
    mockApi({ students: [enrollment(9, BETO)] });

    renderPage();

    expect(await screen.findByRole("heading", { name: "Alumnos · ICC4204 · sección 1" })).toBeTruthy();
    const row = screen.getByText("Beto Soto").closest("tr");
    expect(within(row).getByText("beto@prueba.cl")).toBeTruthy();
    expect(within(stat("INSCRITOS")).getByText("1")).toBeTruthy();
    expect(within(stat("PERÍODO")).getByText("2026-20")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(SECTIONS_URL);
    expect(apiFetch).toHaveBeenCalledWith(STUDENTS_URL);
    expect(apiFetch).toHaveBeenCalledWith(CANDIDATES_URL);
  });

  it("muestra Cargando… mientras espera la API", () => {
    apiFetch.mockReturnValue(new Promise(() => {}));

    renderPage();

    expect(screen.getByText("Cargando…")).toBeTruthy();
  });

  it("avisa si todavía no hay alumnos inscritos", async () => {
    mockApi({});

    renderPage();

    expect(await screen.findByText("Todavía no hay alumnos inscritos en esta sección.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(within(stat("INSCRITOS")).getByText("0")).toBeTruthy();
  });

  it("ofrece a los candidatos y no deja inscribir sin elegir uno", async () => {
    mockApi({ candidates: [BETO, CARLA] });

    renderPage();

    expect(await screen.findByRole("option", { name: "Beto Soto · beto@prueba.cl" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Carla Díaz · carla@prueba.cl" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Inscribir" }).disabled).toBe(true);
  });

  it("avisa si no hay alumnos para inscribir", async () => {
    mockApi({});

    renderPage();

    expect(await screen.findByRole("option", { name: "No hay alumnos para inscribir" })).toBeTruthy();
  });

  it("inscribe al alumno elegido y lo muestra en la lista, sacándolo de los candidatos", async () => {
    const state = { candidates: [BETO, CARLA], students: [] };
    const onPost = vi.fn((body) => {
      state.students = [enrollment(9, BETO)];
      state.candidates = [CARLA];
      return Promise.resolve({ id: 9, student: BETO, body });
    });
    mockApi(state, { onPost });
    renderPage();

    await screen.findByRole("option", { name: /Beto Soto/ });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(BETO.id) } });
    fireEvent.click(screen.getByRole("button", { name: "Inscribir" }));

    expect(await screen.findByText("beto@prueba.cl", { selector: "td" })).toBeTruthy();
    expect(onPost).toHaveBeenCalledWith({ student: 4 });
    expect(screen.queryByRole("option", { name: /Beto Soto/ })).toBeNull();
    expect(screen.getByRole("option", { name: /Carla Díaz/ })).toBeTruthy();
    expect(within(stat("INSCRITOS")).getByText("1")).toBeTruthy();
    expect(screen.getByRole("combobox").value).toBe("");
  });

  it("pide la sección una sola vez, aunque se inscriba y se desinscriba", async () => {
    vi.stubGlobal("confirm", vi.fn(() => true));
    const state = { candidates: [BETO], students: [] };
    const onPost = vi.fn(() => {
      state.students = [enrollment(9, BETO)];
      state.candidates = [];
      return Promise.resolve({ id: 9, student: BETO });
    });
    const onDelete = vi.fn(() => {
      state.students = [];
      state.candidates = [BETO];
      return Promise.resolve(null);
    });
    mockApi(state, { onPost, onDelete });
    renderPage();

    await screen.findByRole("option", { name: /Beto Soto/ });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(BETO.id) } });
    fireEvent.click(screen.getByRole("button", { name: "Inscribir" }));
    fireEvent.click(await screen.findByRole("button", { name: "Desinscribir a beto@prueba.cl" }));
    await screen.findByRole("option", { name: /Beto Soto/ });

    expect(apiFetch.mock.calls.filter(([url]) => url === SECTIONS_URL)).toHaveLength(1);
    // Los inscritos sí se piden de nuevo: al entrar, después de inscribir y después de desinscribir.
    expect(apiFetch.mock.calls.filter(([url, options]) => url === STUDENTS_URL && !options)).toHaveLength(3);
  });

  it("muestra el error de la API al inscribir y deja el formulario como estaba", async () => {
    const onPost = vi.fn(() =>
      Promise.reject(
        Object.assign(new Error("400"), { status: 400, data: { student: ["Este alumno ya está inscrito en esta sección."] } }),
      ),
    );
    mockApi({ candidates: [BETO] }, { onPost });
    renderPage();

    await screen.findByRole("option", { name: /Beto Soto/ });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(BETO.id) } });
    fireEvent.click(screen.getByRole("button", { name: "Inscribir" }));

    expect(await screen.findByText("Este alumno ya está inscrito en esta sección.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Inscribir" }).disabled).toBe(false);
  });

  it("usa un mensaje general si la API no responde con detalle al inscribir", async () => {
    mockApi({ candidates: [BETO] }, { onPost: () => Promise.reject(new Error("red")) });
    renderPage();

    await screen.findByRole("option", { name: /Beto Soto/ });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: String(BETO.id) } });
    fireEvent.click(screen.getByRole("button", { name: "Inscribir" }));

    expect(await screen.findByText("No se pudo inscribir al alumno.")).toBeTruthy();
  });

  it("desinscribe al alumno tras confirmar y sale de la lista", async () => {
    const confirm = vi.fn(() => true);
    vi.stubGlobal("confirm", confirm);
    const state = { students: [enrollment(9, BETO)], candidates: [] };
    const onDelete = vi.fn(() => {
      state.students = [];
      state.candidates = [BETO];
      return Promise.resolve(null);
    });
    mockApi(state, { onDelete });
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Desinscribir a beto@prueba.cl" }));

    await waitFor(() => expect(screen.queryByText("Beto Soto", { selector: "td" })).toBeNull());
    expect(onDelete).toHaveBeenCalledWith("/api/academics/sections/5/students/9/");
    expect(confirm.mock.calls[0][0]).toContain("Podrá volver a inscribirse.");
    expect(screen.getByRole("option", { name: /Beto Soto/ })).toBeTruthy();
    expect(within(stat("INSCRITOS")).getByText("0")).toBeTruthy();
  });

  it("no desinscribe si no se confirma", async () => {
    vi.stubGlobal("confirm", vi.fn(() => false));
    const onDelete = vi.fn();
    mockApi({ students: [enrollment(9, BETO)] }, { onDelete });
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Desinscribir a beto@prueba.cl" }));

    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByText("Beto Soto", { selector: "td" })).toBeTruthy();
  });

  it("muestra el detail de la API si falla la desinscripción", async () => {
    vi.stubGlobal("confirm", vi.fn(() => true));
    const onDelete = vi.fn(() =>
      Promise.reject(Object.assign(new Error("409"), { status: 409, data: { detail: "La sección está desactivada." } })),
    );
    mockApi({ students: [enrollment(9, BETO)] }, { onDelete });
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Desinscribir a beto@prueba.cl" }));

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
  });

  it("deshabilita los botones mientras se envía, para que un doble clic no repita la petición", async () => {
    vi.stubGlobal("confirm", vi.fn(() => true));
    let finish;
    const onDelete = vi.fn(() => new Promise((resolve) => (finish = resolve)));
    mockApi({ students: [enrollment(9, BETO)] }, { onDelete });
    renderPage();

    const button = await screen.findByRole("button", { name: "Desinscribir a beto@prueba.cl" });
    fireEvent.click(button);
    fireEvent.click(button);

    await waitFor(() => expect(button.disabled).toBe(true));
    expect(onDelete).toHaveBeenCalledTimes(1);
    finish(null);
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it("en una sección desactivada muestra los alumnos pero no deja inscribir ni desinscribir", async () => {
    mockApi({ sections: [section({ is_active: false })], students: [enrollment(9, BETO)], candidates: [CARLA] });

    renderPage();

    expect(await screen.findByText(/La sección está desactivada/)).toBeTruthy();
    expect(screen.getByText("Beto Soto", { selector: "td" })).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Inscribir" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Desinscribir/ })).toBeNull();
  });

  it("avisa si la sección no está entre las de la carrera", async () => {
    mockApi({ sections: [section({ id: 99 })] });

    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("avisa si la API responde que la sección no existe", async () => {
    apiFetch.mockRejectedValue(Object.assign(new Error("404"), { status: 404 }));

    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
  });

  it("avisa si no se pudieron cargar los alumnos", async () => {
    apiFetch.mockRejectedValue(Object.assign(new Error("500"), { status: 500 }));

    renderPage();

    expect(await screen.findByText("No se pudieron cargar los alumnos.")).toBeTruthy();
    expect(screen.queryByText("Cargando…")).toBeNull();
  });

  it("ofrece volver a las secciones, también por el breadcrumb", async () => {
    mockApi({});

    renderPage();

    expect((await screen.findByRole("link", { name: "Volver a las secciones" })).getAttribute("href")).toBe("/secciones");
    expect(screen.getByRole("link", { name: "Secciones" }).getAttribute("href")).toBe("/secciones");
  });
});
