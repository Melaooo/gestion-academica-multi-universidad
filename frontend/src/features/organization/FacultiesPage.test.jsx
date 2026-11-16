import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { installDialogMock } from "../platform/test/dialog";
import FacultiesPage from "./FacultiesPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

// jsdom no implementa showModal(); el ConfirmDialog del sistema lo necesita.
installDialogMock();

const UNIVERSITY = { id: 1, name: "Universidad de Prueba" };
const ENGINEERING = { id: 7, name: "Facultad de Ingeniería", is_active: true, university: UNIVERSITY };
const ARTS = { id: 8, name: "Facultad de Artes", is_active: false, university: UNIVERSITY };

function renderPage(roles = ["university_admin"]) {
  const session = { authenticated: true, user: { email: "admin@prueba.cl", roles } };
  const router = createMemoryRouter(
    [{ element: <Outlet context={{ session }} />, children: [{ path: "/facultades", element: <FacultiesPage /> }] }],
    { initialEntries: ["/facultades"] },
  );
  return render(<RouterProvider router={router} />);
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("FacultiesPage (E1-12 a E1-15)", () => {
  it("lista las facultades con su estado y cuenta cuántas hay", async () => {
    apiFetch.mockResolvedValueOnce([ENGINEERING, ARTS]);

    renderPage();

    expect((await screen.findByRole("link", { name: "Facultad de Ingeniería" })).getAttribute("href")).toBe("/facultades/7");
    expect(screen.getByText("Activa")).toBeTruthy();
    expect(screen.getByText("Desactivada")).toBeTruthy();
    expect(screen.getByText("2 de 2 facultades")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/faculties/");
    // El Admin de Universidad solo ve la suya: no hay columna de universidad.
    expect(screen.queryByRole("columnheader", { name: "Universidad" })).toBeNull();
  });

  it("al SuperAdmin le muestra de qué universidad es cada facultad", async () => {
    apiFetch.mockResolvedValueOnce([ENGINEERING]);

    renderPage(["superadmin"]);

    expect(await screen.findByRole("columnheader", { name: "Universidad" })).toBeTruthy();
    expect(screen.getByText("Universidad de Prueba")).toBeTruthy();
  });

  it("ofrece crear una facultad y avisa si no hay ninguna", async () => {
    apiFetch.mockResolvedValueOnce([]);

    renderPage();

    expect(await screen.findByText("No hay facultades registradas.")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Nueva facultad" })[0].getAttribute("href")).toBe("/facultades/nueva");
    expect(screen.getByText("0 de 0 facultades")).toBeTruthy();
  });

  it("busca por nombre y avisa si ninguna coincide", async () => {
    apiFetch.mockResolvedValueOnce([ENGINEERING, ARTS]);

    renderPage();
    await screen.findByRole("link", { name: "Facultad de Ingeniería" });
    fireEvent.change(screen.getByLabelText("Buscar facultad"), { target: { value: "artes" } });

    expect(screen.queryByRole("link", { name: "Facultad de Ingeniería" })).toBeNull();
    expect(screen.getByText("1 de 2 facultades")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Buscar facultad"), { target: { value: "zzz" } });
    expect(screen.getByText("Ninguna facultad coincide con la búsqueda.")).toBeTruthy();
  });

  it("si no carga, lo dice y deja reintentar", async () => {
    apiFetch.mockRejectedValueOnce(new Error("sin conexión"));
    apiFetch.mockResolvedValueOnce([ENGINEERING]);

    renderPage();

    expect(await screen.findByText("No se pudieron cargar las facultades.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("link", { name: "Facultad de Ingeniería" })).toBeTruthy();
  });

  it("una facultad desactivada no se edita y una activa no se elimina", async () => {
    apiFetch.mockResolvedValueOnce([ENGINEERING, ARTS]);

    renderPage();
    await screen.findByRole("link", { name: "Facultad de Ingeniería" });

    expect(screen.getByRole("link", { name: "Editar Facultad de Ingeniería" }).getAttribute("href")).toBe("/facultades/7/editar");
    expect(screen.getByRole("button", { name: "Editar Facultad de Artes" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Eliminar Facultad de Ingeniería" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Eliminar Facultad de Artes" }).hasAttribute("disabled")).toBe(false);
  });

  it("desactiva una facultad después de confirmar", async () => {
    apiFetch.mockResolvedValueOnce([ENGINEERING]);
    apiFetch.mockResolvedValueOnce({ ...ENGINEERING, is_active: false });

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Desactivar Facultad de Ingeniería" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Desactivar facultad" }));

    expect(await screen.findByText("Desactivada")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/faculties/7/deactivate/", { method: "POST" });
  });

  it("cancelar la confirmación no cambia nada", async () => {
    apiFetch.mockResolvedValueOnce([ENGINEERING]);

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Desactivar Facultad de Ingeniería" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("reactiva una facultad desactivada", async () => {
    apiFetch.mockResolvedValueOnce([ARTS]);
    apiFetch.mockResolvedValueOnce({ ...ARTS, is_active: true });

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Reactivar Facultad de Artes" }));

    expect(await screen.findByText("Activa")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/faculties/8/activate/", { method: "POST" });
  });

  it("elimina una facultad desactivada después de confirmar", async () => {
    apiFetch.mockResolvedValueOnce([ARTS]);
    apiFetch.mockResolvedValueOnce(undefined);

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Eliminar Facultad de Artes" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Eliminar facultad" }));

    expect(await screen.findByText("No hay facultades registradas.")).toBeTruthy();
    expect(apiFetch).toHaveBeenLastCalledWith("/api/organization/faculties/8/", { method: "DELETE" });
  });

  it("muestra el detail de la API si la acción falla", async () => {
    apiFetch.mockResolvedValueOnce([ARTS]);
    apiFetch.mockRejectedValueOnce(apiError(409, { detail: "La facultad tiene carreras asociadas." }));

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Eliminar Facultad de Artes" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Eliminar facultad" }));

    expect(await screen.findByText("La facultad tiene carreras asociadas.")).toBeTruthy();
  });

  it("usa un mensaje general si la API no da detalle", async () => {
    apiFetch.mockResolvedValueOnce([ARTS]);
    apiFetch.mockRejectedValueOnce(new Error("caída"));

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Reactivar Facultad de Artes" }));

    expect(await screen.findByText("No se pudo completar la acción.")).toBeTruthy();
  });
});

describe("FacultiesPage: casos de borde", () => {
  it("al desactivar una facultad, las demás quedan igual", async () => {
    const CIENCIAS = { id: 9, name: "Facultad de Ciencias", is_active: true, university: UNIVERSITY };
    apiFetch.mockResolvedValueOnce([ENGINEERING, CIENCIAS]).mockResolvedValueOnce({ ...ENGINEERING, is_active: false });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Desactivar Facultad de Ingeniería" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Desactivar facultad" }));

    expect(await screen.findByRole("button", { name: "Reactivar Facultad de Ingeniería" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Desactivar Facultad de Ciencias" })).toBeTruthy();
  });
});
