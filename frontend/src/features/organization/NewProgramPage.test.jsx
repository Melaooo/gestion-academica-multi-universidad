import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import NewProgramPage from "./NewProgramPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function session(roles) {
  return { authenticated: true, user: { email: "decano@prueba.cl", roles } };
}

function renderPage(roles) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session: session(roles) }} />,
        children: [
          { path: "/facultades/:id/carreras/nueva", element: <NewProgramPage /> },
          { path: "/mi-facultad", element: <p>Mi facultad</p> },
          { path: "/facultades/:id", element: <p>Detalle de la facultad</p> },
        ],
      },
    ],
    { initialEntries: [{ pathname: "/facultades/7/carreras/nueva", state: { facultyName: "Facultad de Ingeniería" } }] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

async function fillAndSubmit(name) {
  fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: name } });
  fireEvent.submit(screen.getByLabelText("Nombre").closest("form"));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("NewProgramPage (E1-16)", () => {
  it("al crear, el Admin de Facultad vuelve a mi-facultad con el mensaje de éxito", async () => {
    apiFetch.mockResolvedValueOnce({ id: 3, name: "Ingeniería Civil" });

    const { router } = renderPage(["faculty_admin"]);
    await fillAndSubmit("Ingeniería Civil");

    await waitFor(() => expect(router.state.location.pathname).toBe("/mi-facultad"));
    expect(router.state.location.state).toEqual({ message: "Carrera creada: Ingeniería Civil." });
  });

  it("al crear, el Admin de Universidad vuelve al detalle de la facultad", async () => {
    apiFetch.mockResolvedValueOnce({ id: 3, name: "Ingeniería Civil" });

    const { router } = renderPage(["university_admin"]);
    await fillAndSubmit("Ingeniería Civil");

    await waitFor(() => expect(router.state.location.pathname).toBe("/facultades/7"));
  });
});

describe("NewProgramPage: casos de borde", () => {
  function renderWithoutFaculty() {
    const router = createMemoryRouter(
      [{ element: <Outlet context={{ session: session(["university_admin"]) }} />, children: [{ path: "/facultades/:id/carreras/nueva", element: <NewProgramPage /> }] }],
      { initialEntries: ["/facultades/7/carreras/nueva"] },
    );
    render(<RouterProvider router={router} />);
  }

  it("sin el nombre de la facultad, el formulario no lo menciona", () => {
    renderWithoutFaculty();

    expect(screen.getByText("Datos de la carrera")).toBeTruthy();
  });

  it("muestra el error de la API en su campo, o uno general si no da ninguno", async () => {
    apiFetch
      .mockRejectedValueOnce(Object.assign(new Error("400"), { status: 400, data: { name: ["Ya existe una carrera con ese nombre."] } }))
      .mockRejectedValueOnce(new Error("offline"));
    renderWithoutFaculty();

    await fillAndSubmit("Ingeniería Civil");
    expect(await screen.findByText("Ya existe una carrera con ese nombre.")).toBeTruthy();

    await fillAndSubmit("Ingeniería Civil");
    expect(await screen.findByText("No se pudo crear la carrera.")).toBeTruthy();
  });
});
