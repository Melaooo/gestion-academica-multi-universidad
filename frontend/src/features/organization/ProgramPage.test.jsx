import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import AppShell from "../../components/AppShell";
import ProgramPage from "./ProgramPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function session(roles) {
  return { authenticated: true, user: { email: "decano@prueba.cl", roles } };
}

// La pantalla va dentro del marco, que dibuja el título y el breadcrumb que ella declara.
function renderPage(roles) {
  const current = session(roles);
  const router = createMemoryRouter(
    [
      {
        element: (
          <AppShell session={current}>
            <Outlet context={{ session: current }} />
          </AppShell>
        ),
        children: [{ path: "/facultades/:id/carreras/:programId", element: <ProgramPage /> }],
      },
    ],
    { initialEntries: ["/facultades/7/carreras/3"] },
  );
  return render(<RouterProvider router={router} />);
}

const breadcrumb = () => screen.getByRole("navigation", { name: "Ubicación" });
// El nombre de la carrera también encabeza el resumen dentro del lienzo.
const canvasHeading = (name) => within(screen.getByRole("main")).findByRole("heading", { name });

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ProgramPage (E1-17)", () => {
  it("muestra los datos de la carrera, con el breadcrumb hacia la facultad para el Admin de Universidad", async () => {
    apiFetch.mockResolvedValueOnce({
      id: 3,
      name: "Ingeniería Civil",
      is_active: true,
      faculty: { id: 7, name: "Facultad de Ingeniería", is_active: true },
    });

    renderPage(["university_admin"]);

    expect(await canvasHeading("Ingeniería Civil")).toBeTruthy();
    const facultyLink = await within(breadcrumb()).findByRole("link", { name: "Facultad de Ingeniería" });
    expect(facultyLink.getAttribute("href")).toBe("/facultades/7");
    // El título lo pone un efecto (usePageTitle), que puede correr un poco después de mostrar la ficha.
    await waitFor(() => expect(document.title).toBe("Ingeniería Civil · Berliné"));
    expect(apiFetch).toHaveBeenCalledWith("/api/organization/programs/3/");
    // En el resumen, cada campo es el encabezado de su fila.
    const summary = screen.getByRole("table", { name: "Resumen de Ingeniería Civil" });
    expect(within(summary).getAllByRole("rowheader").map((th) => th.textContent)).toEqual([
      "Nombre",
      "Facultad",
      "Estado de la carrera",
      "Estado de la facultad",
    ]);
  });

  it("muestra el breadcrumb hacia mi-facultad para el Admin de Facultad", async () => {
    apiFetch.mockResolvedValueOnce({
      id: 3,
      name: "Ingeniería Civil",
      is_active: true,
      faculty: { id: 7, name: "Facultad de Ingeniería", is_active: true },
    });

    renderPage(["faculty_admin"]);

    expect(await canvasHeading("Ingeniería Civil")).toBeTruthy();
    expect(within(breadcrumb()).getByRole("link", { name: "Mi facultad" }).getAttribute("href")).toBe("/mi-facultad");
    expect(within(breadcrumb()).queryByText("Facultad de Ingeniería")).toBeNull();
  });

  it("ofrece registrar un administrador solo si la carrera y su facultad están activas", async () => {
    apiFetch.mockResolvedValueOnce({
      id: 3,
      name: "Ingeniería Civil",
      is_active: true,
      faculty: { id: 7, name: "Facultad de Ingeniería", is_active: true },
    });

    renderPage(["faculty_admin"]);

    expect(await screen.findByRole("link", { name: "Registrar administrador" })).toBeTruthy();
  });

  it("oculta el registro de administradores si la facultad está desactivada", async () => {
    apiFetch.mockResolvedValueOnce({
      id: 3,
      name: "Ingeniería Civil",
      is_active: true,
      faculty: { id: 7, name: "Facultad de Ingeniería", is_active: false },
    });

    renderPage(["university_admin"]);

    expect(await canvasHeading("Ingeniería Civil")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Registrar administrador" })).toBeNull();
    expect(screen.getByText("Facultad desactivada")).toBeTruthy();
  });

  it("informa si la carrera no existe", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404 }));

    renderPage(["faculty_admin"]);

    expect(await screen.findByText("La carrera no existe.")).toBeTruthy();
    // Una carrera inexistente no se arregla reintentando.
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("deja reintentar si la carrera no se pudo cargar", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("500"), { status: 500 })).mockResolvedValueOnce({
      id: 3,
      name: "Ingeniería Civil",
      is_active: true,
      faculty: { id: 7, name: "Facultad de Ingeniería", is_active: true },
    });

    renderPage(["faculty_admin"]);

    expect(await screen.findByText("No se pudo cargar la carrera.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await canvasHeading("Ingeniería Civil")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });
});

describe("ProgramPage: casos de borde", () => {
  it("muestra el mensaje con que se llega, y avisa que una carrera desactivada no admite administradores", async () => {
    const current = session(["university_admin"]);
    apiFetch.mockResolvedValueOnce({ id: 3, name: "Ingeniería Civil", is_active: false, faculty: { id: 7, name: "Facultad de Ingeniería", is_active: true } });
    apiFetch.mockResolvedValue([]);
    const router = createMemoryRouter(
      [{ element: <Outlet context={{ session: current }} />, children: [{ path: "/facultades/:id/carreras/:programId", element: <ProgramPage /> }] }],
      { initialEntries: [{ pathname: "/facultades/7/carreras/3", state: { message: "Administrador registrado: jefe@prueba.cl." } }] },
    );
    render(<RouterProvider router={router} />);

    expect(await screen.findByText("Carrera desactivada")).toBeTruthy();
    expect(screen.getByText("Administrador registrado: jefe@prueba.cl.")).toBeTruthy();
  });
});
