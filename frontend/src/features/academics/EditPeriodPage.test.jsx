import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import EditPeriodPage from "./EditPeriodPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const PERIOD = {
  id: 4,
  code: "2026-20",
  year: 2026,
  term: "20",
  start_date: "2026-08-03",
  grades_deadline: "2026-12-11",
  end_date: "2026-12-18",
  is_active: true,
  status: "current",
  university: { id: 1, name: "Universidad de Prueba" },
};

function renderPage() {
  const session = { authenticated: true, user: { email: "admin@prueba.cl", roles: ["university_admin"] } };
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [
          { path: "/periodos/:id/editar", element: <EditPeriodPage /> },
          { path: "/periodos", element: <p>Lista de períodos</p> },
        ],
      },
    ],
    { initialEntries: ["/periodos/4/editar"] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

function submit() {
  fireEvent.submit(screen.getByLabelText("Año").closest("form"));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("EditPeriodPage (E2-03)", () => {
  it("carga el período con sus datos actuales", async () => {
    apiFetch.mockResolvedValueOnce(PERIOD);

    renderPage();

    expect((await screen.findByLabelText("Año")).value).toBe("2026");
    expect(screen.getByLabelText("Semestre").value).toBe("20");
    expect(screen.getByLabelText("Fecha de inicio").value).toBe("2026-08-03");
    expect(screen.getByLabelText("Fecha límite de cierre de notas").value).toBe("2026-12-11");
    expect(screen.getByLabelText("Fecha de término").value).toBe("2026-12-18");
    expect(screen.getByText("Datos del período · Universidad de Prueba")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/periods/4/");
  });

  it("guarda los cambios con PATCH y vuelve a la lista", async () => {
    apiFetch.mockResolvedValueOnce(PERIOD).mockResolvedValueOnce({ ...PERIOD, end_date: "2027-01-15" });

    const { router } = renderPage();
    fireEvent.change(await screen.findByLabelText("Fecha de término"), { target: { value: "2027-01-15" } });
    submit();

    await waitFor(() => expect(router.state.location.pathname).toBe("/periodos"));
    expect(apiFetch).toHaveBeenLastCalledWith("/api/academics/periods/4/", {
      method: "PATCH",
      body: {
        year: 2026,
        term: "20",
        start_date: "2026-08-03",
        grades_deadline: "2026-12-11",
        end_date: "2027-01-15",
      },
    });
  });

  it("muestra los errores de la API bajo cada campo", async () => {
    apiFetch.mockResolvedValueOnce(PERIOD).mockRejectedValueOnce(
      Object.assign(new Error("400"), {
        status: 400,
        data: { end_date: ["La fecha de término debe ser posterior a la de inicio."] },
      }),
    );

    const { router } = renderPage();
    await screen.findByLabelText("Año");
    submit();

    expect(await screen.findByText("La fecha de término debe ser posterior a la de inicio.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Fecha de término")));
    expect(router.state.location.pathname).toBe("/periodos/4/editar");
  });

  it("muestra el detail de un 409", async () => {
    apiFetch.mockResolvedValueOnce(PERIOD).mockRejectedValueOnce(
      Object.assign(new Error("409"), { status: 409, data: { detail: "La universidad está desactivada." } }),
    );

    renderPage();
    await screen.findByLabelText("Año");
    submit();

    expect(await screen.findByText("La universidad está desactivada.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement.textContent).toBe("La universidad está desactivada."));
  });

  it("un período desactivado muestra el aviso y no deja guardar", async () => {
    apiFetch.mockResolvedValueOnce({ ...PERIOD, is_active: false, status: "inactive" });

    renderPage();

    expect(
      await screen.findByText("El período académico está desactivado; primero hay que reactivarlo para editarlo."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Guardar" }).disabled).toBe(true);
  });

  it("avisa si el período no existe", async () => {
    apiFetch.mockRejectedValueOnce(Object.assign(new Error("404"), { status: 404, data: null }));

    renderPage();

    expect(await screen.findByText("El período académico no existe.")).toBeTruthy();
    expect(screen.queryByLabelText("Año")).toBeNull();
  });
});
