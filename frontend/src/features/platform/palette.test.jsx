import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";

import App from "../../App";
import { useUniversityPalette } from "./palette";
import { platformRoutes } from "./routes";
import { installDialogMock } from "./test/dialog";

// E1-30 · Configurar paleta de colores institucional.
const URL = "/api/institutions/universities/";
const university = { id: 1, name: "Universidad de Prueba", domain: "prueba.cl", is_active: true, uses_support_roles: true, palette: "blue" };
const sessionWith = (palette, roles = ["university_admin"]) => ({
  authenticated: true,
  user: { email: "admin@prueba.cl", roles, university: { id: 1, name: university.name, uses_support_roles: true, palette } },
});
const superadmin = { authenticated: true, user: { email: "superadmin@example.com", roles: ["superadmin"], university: null } };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const palette = () => document.documentElement.dataset.palette;
const mutations = () => api.mock.calls.filter(([, options]) => options.method !== "GET");

let session, api, router;
installDialogMock();
beforeEach(() => {
  session = vi.fn(() => sessionWith("blue"));
  api = vi.fn((path, options) => {
    if (path === `${URL}1/` && options.method === "GET") return json(university);
    if (path === URL && options.method === "GET") return json([university]);
    throw new Error(`Solicitud inesperada: ${options.method} ${path}`);
  });
  vi.stubGlobal("fetch", vi.fn((path, options) => Promise.resolve().then(() => {
    if (path === "/api/health/") return json({ status: "ok" });
    if (path === "/api/accounts/session/") return json(session());
    return api(path, options);
  })));
});
afterEach(() => {
  cleanup();
  router?.dispose();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.palette;
});

function mount(path) {
  router = createMemoryRouter([{ path: "/", element: <App />, children: platformRoutes }], { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}

function PaletteProbe({ session: value }) {
  useUniversityPalette(value);
  return null;
}

describe("useUniversityPalette", () => {
  it("aplica la paleta de la universidad de la sesión y la quita al cerrar sesión", () => {
    const { rerender } = render(<PaletteProbe session={sessionWith("teal")} />);
    expect(palette()).toBe("teal");

    rerender(<PaletteProbe session={sessionWith("violet")} />);
    expect(palette()).toBe("violet");

    rerender(<PaletteProbe session={{ authenticated: false }} />);
    expect(palette()).toBeUndefined();
  });

  it("deja los colores por defecto mientras se consulta la sesión y para quien no tiene universidad", () => {
    const { rerender } = render(<PaletteProbe session={null} />);
    expect(palette()).toBeUndefined();

    rerender(<PaletteProbe session={superadmin} />);
    expect(palette()).toBeUndefined();
  });

  it("al entrar con una cuenta de otra universidad cambia a su paleta", () => {
    const { rerender } = render(<PaletteProbe session={sessionWith("burgundy")} />);
    rerender(<PaletteProbe session={{ authenticated: false }} />);
    rerender(<PaletteProbe session={sessionWith("green")} />);

    expect(palette()).toBe("green");
  });
});

describe("Paleta en Mi universidad", () => {
  it("aplica la paleta a toda la interfaz del usuario institucional", async () => {
    session.mockReturnValue(sessionWith("blue", ["professor"]));
    mount("/inicio");

    await waitFor(() => expect(palette()).toBe("blue"));
  });

  it("muestra la paleta guardada, cada opción con sus propios colores", async () => {
    mount("/mi-universidad");

    const blue = await screen.findByRole("radio", { name: "Azul" });
    expect(blue.checked).toBe(true);
    expect(screen.getByRole("radio", { name: "Terracota" }).checked).toBe(false);
    expect(blue.closest("label").dataset.palette).toBe("blue");
    expect(screen.getByRole("radio", { name: "Violeta" }).closest("label").dataset.palette).toBe("violet");
    expect(screen.getByRole("row", { name: /Paleta de colores/ }).textContent).toContain("Azul");
  });

  it("guarda la paleta elegida y la aplica sin recargar", async () => {
    mount("/mi-universidad");
    fireEvent.click(await screen.findByRole("radio", { name: "Violeta" }));
    api.mockImplementationOnce((path, options) => json({ ...university, ...JSON.parse(options.body) }));
    session.mockReturnValue(sessionWith("violet"));

    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));

    await screen.findByText("Cambios guardados.");
    expect(mutations()[0][0]).toBe(`${URL}1/`);
    expect(mutations()[0][1].method).toBe("PATCH");
    expect(JSON.parse(mutations()[0][1].body).palette).toBe("violet");
    await waitFor(() => expect(palette()).toBe("violet"));
  });

  it("muestra el error de la API junto a la paleta", async () => {
    mount("/mi-universidad");
    await screen.findByRole("radio", { name: "Azul" });
    api.mockImplementationOnce(() => json({ palette: ["«fucsia» no es una elección válida."] }, 400));

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Guardar" })));

    expect((await screen.findByText("«fucsia» no es una elección válida.")).getAttribute("role")).toBe("alert");
    expect(screen.getByRole("radio", { name: "Azul" }).getAttribute("aria-invalid")).toBe("true");
    expect(palette()).toBe("blue");
  });
});

describe("Paleta en el área SuperAdmin", () => {
  it("elige la paleta al registrar una universidad, sin cambiar los colores del SuperAdmin", async () => {
    session.mockReturnValue(superadmin);
    mount("/superadmin/universidades/nueva");
    fireEvent.change(await screen.findByLabelText("Nombre"), { target: { value: "Universidad del Sur" } });
    fireEvent.change(screen.getByLabelText("Dominio institucional"), { target: { value: "sur.cl" } });
    expect(screen.getByRole("radio", { name: "Terracota" }).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Petróleo" }));
    api.mockImplementationOnce((path, options) => json({ id: 3, is_active: true, uses_support_roles: true, ...JSON.parse(options.body) }, 201));

    fireEvent.click(screen.getByRole("button", { name: "Registrar universidad" }));

    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(JSON.parse(mutations()[0][1].body)).toEqual({ name: "Universidad del Sur", domain: "sur.cl", palette: "teal" });
    expect(palette()).toBeUndefined();
  });

  it("cambia la paleta al editar una universidad", async () => {
    session.mockReturnValue(superadmin);
    mount("/superadmin/universidades/1/editar");
    fireEvent.click(await screen.findByRole("radio", { name: "Verde" }));
    api.mockImplementationOnce((path, options) => json({ ...university, ...JSON.parse(options.body) }));

    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(mutations()).toHaveLength(1));
    expect(JSON.parse(mutations()[0][1].body).palette).toBe("green");
  });
});
