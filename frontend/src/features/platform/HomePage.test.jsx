import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";

import HomePage from "./HomePage";

// Panel institucional (E1-10): métricas y accesos según los roles de la sesión.
const university = { id: 1, name: "Universidad de Prueba" };
const json = (value) => new Response(JSON.stringify(value), { status: 200, headers: { "Content-Type": "application/json" } });
let responses, router, setContext;

function user(roles, extra = {}) {
  return { email: "persona@prueba.cl", university, roles, faculty: null, program: null, ...extra };
}

// La sesión llega por el contexto del Outlet, como en la aplicación; setContext la cambia.
function Harness({ initial }) {
  const [context, set] = useState(initial);
  setContext = set;
  return <Outlet context={context} />;
}

function renderHome(sessionUser) {
  const context = { session: { authenticated: true, user: sessionUser }, logout: vi.fn() };
  router = createMemoryRouter([{ path: "/", element: <Harness initial={context} />, children: [{ path: "inicio", element: <HomePage /> }] }], {
    initialEntries: ["/inicio"],
  });
  render(<RouterProvider router={router} />);
}

const linkNames = () => screen.queryAllByRole("link").map((link) => link.textContent);

beforeEach(() => {
  responses = {};
  vi.stubGlobal("fetch", vi.fn((path) => Promise.resolve().then(() => (path in responses ? responses[path]() : json([])))));
});
afterEach(() => {
  cleanup();
  router?.dispose();
  vi.unstubAllGlobals();
});

describe("panel institucional según el rol", () => {
  it("al Admin de Facultad le cuenta las carreras de su facultad, también desde una página con count", async () => {
    responses["/api/organization/programs/?faculty=3"] = () => json({ count: 4, results: [] });
    renderHome(user(["faculty_admin"], { faculty: { id: 3, name: "Ingeniería" } }));

    expect(await screen.findByText("4")).toBeTruthy();
    expect(screen.getByText("Carreras")).toBeTruthy();
    expect(linkNames()).toEqual(["Mi facultad: Ingeniería"]);
  });

  it("al Admin de Facultad sin facultad no le muestra métricas", () => {
    renderHome(user(["faculty_admin"]));

    expect(screen.queryByText("Carreras")).toBeNull();
    expect(linkNames()).toEqual(["Mi facultad"]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("al Admin de Carrera le cuenta cursos y secciones, también desde una página con results", async () => {
    responses["/api/academics/courses/"] = () => json({ results: [{ id: 1 }, { id: 2 }] });
    responses["/api/academics/sections/"] = () => json([{ id: 1 }, { id: 2 }, { id: 3 }]);
    renderHome(user(["program_admin"], { program: { id: 5, name: "Ingeniería Civil" } }));

    expect(await screen.findByText("2")).toBeTruthy();
    expect(await screen.findByText("3")).toBeTruthy();
    expect(linkNames()).toEqual(["Mi carrera: Ingeniería Civil", "Cursos", "Secciones", "Syllabus por aprobar"]);
  });

  it("al Admin de Carrera sin carrera lo lleva a «Mi carrera»", () => {
    renderHome(user(["program_admin"]));

    expect(linkNames()[0]).toBe("Mi carrera");
  });

  it("al ayudante y al corrector les muestra sus secciones de apoyo, sin número si la respuesta no es una lista", async () => {
    responses["/api/academics/my-support-sections/"] = () => json({ detail: "otra forma" });
    renderHome(user(["teaching_assistant", "grader"]));

    expect(screen.getByText("Secciones de apoyo", { selector: ".sga-metric__label" })).toBeTruthy();
    await waitFor(() => expect(document.querySelector(".sga-metric__value .sga-dash")).toBeTruthy());
    expect(linkNames()).toEqual(["Secciones de apoyo"]);
  });

  it("al alumno lo lleva a sus cursos, sin métricas", () => {
    renderHome(user(["student"]));

    expect(linkNames()).toEqual(["Mis cursos"]);
    expect(document.querySelector(".sga-metric")).toBeNull();
  });

  it("con un rol que no conoce muestra su clave, y sin pantallas lo dice", () => {
    renderHome(user(["rol_nuevo"]));

    expect(screen.getByText(/rol_nuevo/)).toBeTruthy();
    expect(screen.getByText("Tu cuenta todavía no tiene pantallas asignadas.")).toBeTruthy();
  });

  it("sin roles dice que la cuenta no tiene rol asignado", () => {
    renderHome(user([]));

    expect(screen.getByText(/sin rol asignado/)).toBeTruthy();
  });
});

describe("conteos del panel", () => {
  it("si la pantalla se cierra antes de que llegue un conteo, lo descarta", async () => {
    let answer;
    responses["/api/academics/my-sections/"] = () => new Promise((resolve) => { answer = resolve; });
    renderHome(user(["professor"]));
    await waitFor(() => expect(answer).toBeTypeOf("function"));

    cleanup();
    await act(async () => answer(json([{ id: 1 }])));

    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("si cambian los roles, vuelve a contar desde cero", async () => {
    responses["/api/academics/my-sections/"] = () => json([{ id: 1 }]);
    responses["/api/academics/courses/"] = () => json([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }]);
    responses["/api/academics/sections/"] = () => json([]);
    renderHome(user(["professor"]));
    expect(await screen.findByText("1")).toBeTruthy();

    act(() => setContext((context) => ({ ...context, session: { authenticated: true, user: user(["program_admin"]) } })));

    expect(screen.queryByText("Mis secciones", { selector: ".sga-metric__label" })).toBeNull();
    expect(await screen.findByText("5")).toBeTruthy();
  });
});
