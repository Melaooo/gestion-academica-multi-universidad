import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import App from "../../App";
import { apiFetch } from "../../api/client";
import { announcementsRoutes } from "./routes";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const API = "/api/announcements/my-announcements/";
const PATH = "/mis-anuncios";
const author = { id: 9, email: "profesora@prueba.cl", full_name: "Ana Rojas" };
const recent = {
  id: 3,
  section: {
    id: 7, number: 2,
    course: { id: 4, code: "ICC4204", name: "Ingeniería de Software" },
    period: { id: 3, code: "2026-20" },
  },
  title: "Cambio de sala",
  body: "La clase será en la sala 204.",
  author,
  created_at: "2026-11-13T10:00:00-03:00",
};
const older = {
  id: 1,
  section: {
    id: 8, number: 1,
    course: { id: 5, code: "ICC1001", name: "Programación" },
    period: { id: 3, code: "2026-20" },
  },
  title: "Lectura para la clase",
  body: "Revisen el capítulo dos.",
  author,
  created_at: "2026-11-10T12:00:00-03:00",
};

function renderPage({ read = () => Promise.resolve([]), path = PATH, roles = ["student"] } = {}) {
  const session = { authenticated: true, user: { email: "alumno@prueba.cl", roles } };
  apiFetch.mockImplementation((url) => {
    if (url === "/api/accounts/session/") return Promise.resolve(session);
    if (url === API) return read();
    throw new Error(`Solicitud inesperada: ${url}`);
  });
  const router = createMemoryRouter([{
    path: "/",
    element: <App />,
    children: [
      { path: "inicio", element: <p>Página inicial</p> },
      ...announcementsRoutes,
    ],
  }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Mis anuncios", () => {
  it("abre desde la navegación del alumno y muestra solo los resultados de la API en su orden", async () => {
    const router = renderPage({ path: "/inicio", read: () => Promise.resolve([recent, older]) });
    const panel = await screen.findByRole("navigation", { name: "Mis cursos" });
    fireEvent.click(within(panel).getByRole("link", { name: "Anuncios" }));

    const list = await within(screen.getByRole("main")).findByRole("list");
    const items = within(list).getAllByRole("listitem");
    expect(router.state.location.pathname).toBe(PATH);
    expect(within(panel).getByRole("link", { name: "Anuncios" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("heading", { level: 1, name: "Anuncios" })).toBeTruthy();
    expect(items.map((item) => within(item).getByRole("heading").textContent)).toEqual([recent.title, older.title]);
    expect(within(items[0]).getByText("ICC4204 · Ingeniería de Software · Sección 2 · Período 2026-20")).toBeTruthy();
    expect(within(items[1]).getByText("ICC1001 · Programación · Sección 1 · Período 2026-20")).toBeTruthy();
    expect(within(items[0]).getByRole("time").dateTime).toBe(recent.created_at);
    expect(within(items[0]).getByText(recent.body)).toBeTruthy();
    expect(within(items[1]).getByText(older.body)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Publicar|Editar|Eliminar/i })).toBeNull();
    expect(apiFetch.mock.calls).toEqual([["/api/accounts/session/"], [API]]);
  });

  it("anuncia la carga y muestra el estado vacío al recibir una lista sin anuncios", async () => {
    const { promise, resolve } = Promise.withResolvers();
    renderPage({ read: () => promise });
    expect(await screen.findByText("Cargando anuncios…")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Cargando anuncios…");

    expect(screen.queryByText(/semestres anteriores/)).toBeNull();
    await act(async () => { resolve([]); });
    expect(await screen.findByText("Todavía no hay anuncios en tus cursos.")).toBeTruthy();
    expect(within(screen.getByRole("main")).queryByRole("list")).toBeNull();
  });

  it("indica que los anuncios de semestres anteriores siguen en cada curso", async () => {
    const router = renderPage({ read: () => Promise.resolve([recent]) });
    const main = await screen.findByRole("main");
    await within(main).findByRole("heading", { name: recent.title });

    expect(within(main).getByText(/Los anuncios de semestres anteriores siguen en cada curso/)).toBeTruthy();
    expect(within(main).getByRole("link", { name: "Mis cursos" }).getAttribute("href")).toBe("/mis-cursos");
    expect(router.state.location.pathname).toBe(PATH);
  });

  it("anuncia el error y reintenta la consulta desde el mismo panel", async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error("Sin red")).mockResolvedValueOnce([recent]);
    renderPage({ read });

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("No se pudieron cargar los anuncios.")).toBeTruthy();
    fireEvent.click(within(alert).getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByRole("heading", { name: recent.title })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("redirige al profesor sin consultar el feed ni ofrecer su enlace", async () => {
    const router = renderPage({ roles: ["professor"] });

    expect(await screen.findByText("Página inicial")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/inicio");
    expect(screen.queryByRole("link", { name: "Anuncios" })).toBeNull();
    expect(apiFetch.mock.calls).toEqual([["/api/accounts/session/"]]);
  });
});
