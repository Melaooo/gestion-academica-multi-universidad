import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { announcementsRoutes } from "./routes";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const PATH = "/mis-cursos/7/anuncios";
const API = "/api/announcements/sections/7/";
const section = {
  id: 7,
  number: 2,
  course: { id: 4, code: "ICC4204", name: "Ingeniería de Software" },
  period: { id: 3, code: "2026-20" },
};

const professor = { id: 9, email: "profesor@prueba.cl", full_name: "Ana Rojas" };
// El profesor anterior de la sección, antes de un traspaso, sin nombre en su perfil.
const previousProfessor = { id: 8, email: "profesor2@prueba.cl", full_name: "" };

const recent = {
  id: 2, section: 7, title: "Cambio de sala", body: "La clase se realizará en otra sala.",
  author: professor, created_at: "2026-11-13T10:00:00-03:00",
};
const older = {
  id: 1, section: 7, title: "Lectura para la clase", body: "Revisen el capítulo dos.",
  author: previousProfessor, created_at: "2026-11-10T12:00:00-03:00",
};

function sectionData(fields) {
  return { section, viewer: "staff", can_publish: true, publish_blocker: null, announcements: [], ...fields };
}

function renderPage({ roles = ["professor"], read, write } = {}) {
  const session = roles
    ? { authenticated: true, user: { email: "usuario@prueba.cl", roles } }
    : { authenticated: false };
  apiFetch.mockImplementation((url, options) => {
    if (url === "/api/syllabus/my-sections/") return Promise.resolve([section]);
    if (url.startsWith("/api/announcements/sections/")) {
      return options?.method === "POST" ? write(url, options) : read ? read(url) : Promise.resolve(sectionData());
    }
    throw new Error(`Solicitud inesperada: ${url}`);
  });
  const router = createMemoryRouter([{
    path: "/",
    element: <Outlet context={{ session }} />,
    children: [
      ...announcementsRoutes,
      { path: "inicio", element: <p>Inicio</p> },
      { path: "login", element: <p>Iniciar sesión</p> },
    ],
  }], { initialEntries: [PATH] });
  render(<RouterProvider router={router} />);
  return router;
}

function submit() {
  fireEvent.click(screen.getByRole("button", { name: "Publicar anuncio" }));
}

async function fillForm(title = recent.title, body = recent.body) {
  fireEvent.change(await screen.findByLabelText("Título"), { target: { value: title } });
  fireEvent.change(screen.getByLabelText("Mensaje"), { target: { value: body } });
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Anuncios por sección", () => {
  it("valida título y mensaje vacíos o demasiado largos antes de publicar", async () => {
    renderPage();
    await fillForm("  ", " ");
    submit();
    expect(screen.getByText("Ingresa un título.")).toBeTruthy();
    expect(screen.getByText("Ingresa un mensaje.")).toBeTruthy();

    await fillForm("x".repeat(151), "x".repeat(5001));
    submit();
    expect(screen.getByText("Usa como máximo 150 caracteres.")).toBeTruthy();
    expect(screen.getByText("Usa como máximo 5000 caracteres.")).toBeTruthy();
    expect(apiFetch.mock.calls.filter(([, opts]) => opts?.method === "POST")).toEqual([]);
  });

  it("publica a la sección y antepone el anuncio devuelto sin recargar", async () => {
    let finish;
    const write = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    renderPage({ read: () => Promise.resolve(sectionData({ announcements: [older] })), write });
    await fillForm(` ${recent.title} `, recent.body);
    submit();

    expect(screen.getByRole("button", { name: "Publicando…" }).disabled).toBe(true);
    expect(write).toHaveBeenCalledWith(API, { method: "POST", body: { title: recent.title, body: recent.body } });

    await act(async () => finish(recent));
    expect(screen.getByText("El anuncio se publicó para toda la sección.")).toBeTruthy();
    expect(screen.getByLabelText("Título").value).toBe("");
    const list = screen.getByRole("list");
    expect(within(list).getAllByRole("heading").map((heading) => heading.textContent)).toEqual([recent.title, older.title]);
    expect(within(list).getAllByRole("time")[0].dateTime).toBe(recent.created_at);
    expect(screen.getByText("Sección 2 · Período 2026-20")).toBeTruthy();
    expect(apiFetch.mock.calls.filter(([url, options]) => url === API && !options)).toHaveLength(1);
  });

  it("muestra errores de validación y conflicto de la API sin perder el borrador", async () => {
    const write = vi.fn()
      .mockRejectedValueOnce(apiError(400, { title: ["Revisa el título."] }))
      .mockRejectedValueOnce(apiError(409, { detail: "La sección está desactivada." }));
    renderPage({ write });
    await fillForm();
    submit();
    expect(await screen.findByText("Revisa el título.")).toBeTruthy();
    expect(screen.getByLabelText("Título").getAttribute("aria-invalid")).toBe("true");

    submit();
    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
    expect(screen.getByLabelText("Mensaje").value).toBe(recent.body);
  });

  it("el alumno inscrito ve título, contenido y fecha en el orden de la API sin formulario", async () => {
    renderPage({
      roles: ["student"],
      read: () => Promise.resolve(sectionData({ viewer: "student", can_publish: false, announcements: [recent, older] })),
    });
    expect(await screen.findByText(recent.body)).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([recent.title, older.title]);
    expect(screen.getAllByRole("time")[1].dateTime).toBe(older.created_at);
    expect(screen.queryByLabelText("Título")).toBeNull();
    expect(apiFetch).toHaveBeenCalledWith(API);
  });

  it("muestra quién publicó cada anuncio junto a su fecha, también los del profesor anterior", async () => {
    renderPage({ read: () => Promise.resolve(sectionData({ announcements: [recent, older] })) });
    const [first, second] = await screen.findAllByRole("article");

    expect(within(first).getByText(/Publicado por Ana Rojas/).querySelector("time").dateTime).toBe(recent.created_at);
    // Sin nombre en el perfil, el correo.
    expect(within(second).getByText(/Publicado por profesor2@prueba\.cl/)).toBeTruthy();
  });

  it("muestra carga, error de red y estado vacío al reintentar", async () => {
    let fail;
    const read = vi.fn()
      .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }))
      .mockResolvedValueOnce(sectionData({ viewer: "student", can_publish: false }));
    renderPage({ roles: ["student"], read });
    expect(screen.getByText("Cargando anuncios…")).toBeTruthy();

    await act(async () => fail(new Error("sin conexión")));
    expect(screen.getByText("No se pudieron cargar los anuncios.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Todavía no hay anuncios en esta sección.")).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("mantiene la lista visible y oculta el formulario si la publicación está bloqueada", async () => {
    renderPage({
      read: () => Promise.resolve(sectionData({
        can_publish: false, publish_blocker: "El período académico está desactivado.", announcements: [older],
      })),
    });
    expect(await screen.findByText("El período académico está desactivado.")).toBeTruthy();
    expect(screen.getByText(older.body)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publicar anuncio" })).toBeNull();
  });

  it("retira el contenido si el profesor pierde acceso al publicar", async () => {
    renderPage({
      read: () => Promise.resolve(sectionData({ announcements: [older] })),
      write: () => Promise.reject(apiError(404, { detail: "La sección no existe." })),
    });
    await fillForm();
    submit();
    expect(await screen.findByText("No puedes acceder a esta sección.")).toBeTruthy();
    expect(screen.queryByText(older.body)).toBeNull();
    expect(screen.queryByLabelText("Título")).toBeNull();
  });

  it.each([
    [["teaching_assistant"], "/inicio"],
    [["superadmin"], "/inicio"],
    [null, "/login"],
  ])("redirige la ruta si la sesión no permite leer (%j)", async (roles, target) => {
    const router = renderPage({ roles });
    await waitFor(() => expect(router.state.location.pathname).toBe(target));
    expect(apiFetch).not.toHaveBeenCalledWith(API);
  });

  it("descarta la respuesta pendiente al cambiar a otra sección", async () => {
    let finish;
    const router = renderPage({
      read: (url) => url === API
        ? new Promise((resolve) => { finish = resolve; })
        : Promise.reject(apiError(404, { detail: "La sección no existe." })),
    });
    await act(async () => router.navigate("/mis-cursos/8/anuncios"));
    expect(await screen.findByText("No puedes acceder a esta sección.")).toBeTruthy();
    await act(async () => finish(sectionData({ announcements: [older] })));
    expect(screen.queryByText(older.body)).toBeNull();
  });
});
