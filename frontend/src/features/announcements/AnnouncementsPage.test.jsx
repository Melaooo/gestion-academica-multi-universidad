import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { announcementsRoutes } from "./routes";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const PATH = "/mis-cursos/7/anuncios";
const API = "/api/announcements/sections/7/";
const DETAIL = "/api/announcements/2/";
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
  author: professor, can_manage: true, created_at: "2026-11-13T10:00:00-03:00",
};
const older = {
  id: 1, section: 7, title: "Lectura para la clase", body: "Revisen el capítulo dos.",
  author: previousProfessor, can_manage: false, created_at: "2026-11-10T12:00:00-03:00",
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
    if (url === DETAIL && options?.method) return write(url, options);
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
    expect(screen.queryByRole("button", { name: /Editar:|Eliminar:/ })).toBeNull();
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
        can_publish: false, publish_blocker: "El período académico está desactivado.", announcements: [recent, older],
      })),
    });
    expect(await screen.findByText("El período académico está desactivado.")).toBeTruthy();
    expect(screen.getByText(older.body)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publicar anuncio" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Editar:|Eliminar:/ })).toBeNull();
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

describe("Gestionar anuncios propios", () => {
  const editing = () => within(screen.getByRole("form", { name: "Editar anuncio" }));
  const removal = () => within(screen.getByRole("dialog", { name: "Eliminar anuncio" }));
  const showModal = HTMLDialogElement.prototype.showModal;
  const close = HTMLDialogElement.prototype.close;

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  });

  afterEach(() => {
    HTMLDialogElement.prototype.showModal = showModal;
    HTMLDialogElement.prototype.close = close;
  });

  async function openEditor() {
    fireEvent.click(await screen.findByRole("button", { name: `Editar: ${recent.title}` }));
    return editing();
  }

  async function openRemoval() {
    fireEvent.click(await screen.findByRole("button", { name: `Eliminar: ${recent.title}` }));
    return removal();
  }

  it("precarga el anuncio elegido y cancela sin tocar su contenido ni el borrador de publicación", async () => {
    renderPage({ read: () => Promise.resolve(sectionData({ announcements: [recent, older] })) });
    await fillForm("Borrador de otro aviso", "Mensaje del borrador");
    expect(screen.queryByRole("button", { name: `Editar: ${older.title}` })).toBeNull();
    expect(screen.queryByRole("button", { name: `Eliminar: ${older.title}` })).toBeNull();

    const form = await openEditor();
    expect(form.getByLabelText("Título").value).toBe(recent.title);
    expect(form.getByLabelText("Mensaje").value).toBe(recent.body);
    fireEvent.change(form.getByLabelText("Mensaje"), { target: { value: "Borrador de corrección" } });
    fireEvent.click(form.getByRole("button", { name: "Cancelar" }));

    expect(screen.getByText(recent.body)).toBeTruthy();
    expect(screen.getByLabelText("Título").value).toBe("Borrador de otro aviso");
    expect(screen.getByLabelText("Mensaje").value).toBe("Mensaje del borrador");
    expect(apiFetch).not.toHaveBeenCalledWith(DETAIL, expect.anything());
  });

  it("guarda la edición seleccionada, conserva el orden y el alumno lee la versión nueva", async () => {
    const updated = { ...recent, title: "Sala confirmada", body: "La clase se hará en la sala 204." };
    let items = [recent, older];
    let finish;
    const write = vi.fn(() => new Promise((resolve) => {
      finish = () => { items = [updated, older]; resolve(updated); };
    }));
    renderPage({ read: () => Promise.resolve(sectionData({ announcements: items })), write });
    const form = await openEditor();
    fireEvent.change(form.getByLabelText("Título"), { target: { value: updated.title } });
    fireEvent.change(form.getByLabelText("Mensaje"), { target: { value: updated.body } });
    fireEvent.click(form.getByRole("button", { name: "Guardar cambios" }));

    expect(form.getByRole("button", { name: "Guardando…" }).disabled).toBe(true);
    expect(form.getByRole("button", { name: "Cancelar" }).disabled).toBe(true);
    expect(write).toHaveBeenCalledWith(DETAIL, { method: "PATCH", body: { title: updated.title, body: updated.body } });

    await act(async () => finish());
    expect(screen.getByText("Se guardaron los cambios del anuncio.")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([updated.title, older.title]);

    cleanup();
    renderPage({
      roles: ["student"],
      read: () => Promise.resolve(sectionData({ viewer: "student", can_publish: false, announcements: items })),
    });
    expect(await screen.findByText(updated.body)).toBeTruthy();
    expect(screen.queryByText(recent.body)).toBeNull();
    expect(screen.queryByRole("button", { name: /Editar:|Eliminar:/ })).toBeNull();
  });

  it("valida la edición y muestra errores de API sin descartar lo escrito", async () => {
    const write = vi.fn().mockRejectedValueOnce(apiError(400, { body: ["Revisa el mensaje."] }))
      .mockRejectedValueOnce(apiError(409, { detail: "La sección está desactivada." }));
    renderPage({ read: () => Promise.resolve(sectionData({ announcements: [recent] })), write });
    const form = await openEditor();
    fireEvent.change(form.getByLabelText("Título"), { target: { value: " " } });
    fireEvent.click(form.getByRole("button", { name: "Guardar cambios" }));
    expect(form.getByText("Ingresa un título.")).toBeTruthy();
    expect(write).not.toHaveBeenCalled();

    fireEvent.change(form.getByLabelText("Título"), { target: { value: "Corrección" } });
    fireEvent.click(form.getByRole("button", { name: "Guardar cambios" }));
    expect(await form.findByText("Revisa el mensaje.")).toBeTruthy();
    fireEvent.click(form.getByRole("button", { name: "Guardar cambios" }));
    expect(await form.findByText("La sección está desactivada.")).toBeTruthy();
    expect(form.getByLabelText("Título").value).toBe("Corrección");
  });

  it("nombra el anuncio en la confirmación y cancelar no envía una eliminación", async () => {
    renderPage({ read: () => Promise.resolve(sectionData({ announcements: [recent, older] })) });
    const dialog = await openRemoval();
    expect(dialog.getByText(/«Cambio de sala» dejará de aparecer/)).toBeTruthy();
    expect(document.activeElement).toBe(dialog.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(recent.body)).toBeTruthy();
    expect(apiFetch).not.toHaveBeenCalledWith(DETAIL, expect.anything());
  });

  it("retira un solo anuncio, ignora una confirmación repetida y el alumno ya no lo ve", async () => {
    let items = [recent, older];
    let finish;
    const write = vi.fn(() => new Promise((resolve) => {
      finish = () => { items = [older]; resolve(null); };
    }));
    renderPage({ read: () => Promise.resolve(sectionData({ announcements: items })), write });
    const dialog = await openRemoval();
    const confirm = dialog.getByRole("button", { name: "Eliminar anuncio" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(write).toHaveBeenCalledExactlyOnceWith(DETAIL, { method: "DELETE" });
    expect(confirm.disabled).toBe(true);
    expect(dialog.getByRole("button", { name: "Cancelar" }).disabled).toBe(true);
    expect(screen.getByText(recent.body)).toBeTruthy();

    await act(async () => finish());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("El anuncio se retiró de la sección.")).toBeTruthy();
    expect(screen.queryByText(recent.body)).toBeNull();
    expect(screen.getByText(older.body)).toBeTruthy();

    cleanup();
    renderPage({
      roles: ["student"],
      read: () => Promise.resolve(sectionData({ viewer: "student", can_publish: false, announcements: items })),
    });
    expect(await screen.findByText(older.body)).toBeTruthy();
    expect(screen.queryByText(recent.body)).toBeNull();
    expect(screen.queryByRole("button", { name: /Editar:|Eliminar:/ })).toBeNull();
  });

  it("mantiene visible el anuncio y permite cerrar el diálogo si la API rechaza la eliminación", async () => {
    const write = vi.fn().mockRejectedValue(apiError(409, { detail: "La sección está desactivada." }));
    renderPage({ read: () => Promise.resolve(sectionData({ announcements: [recent] })), write });
    const dialog = await openRemoval();
    fireEvent.click(dialog.getByRole("button", { name: "Eliminar anuncio" }));
    expect(await dialog.findByText("La sección está desactivada.")).toBeTruthy();
    expect(screen.getByText(recent.body)).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
