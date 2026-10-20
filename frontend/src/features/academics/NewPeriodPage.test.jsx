import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import NewPeriodPage from "./NewPeriodPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

function session(roles) {
  return { authenticated: true, user: { email: "admin@prueba.cl", roles } };
}

function renderPage(roles = ["university_admin"]) {
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session: session(roles) }} />,
        children: [
          { path: "/periodos/nuevo", element: <NewPeriodPage /> },
          { path: "/periodos", element: <p>Lista de períodos</p> },
        ],
      },
    ],
    { initialEntries: ["/periodos/nuevo"] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

function fill(fields) {
  for (const [label, value] of Object.entries(fields)) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
}

function fillValidPeriod() {
  fill({
    Año: "2027",
    Semestre: "10",
    "Fecha de inicio": "2027-03-01",
    "Fecha límite de cierre de notas": "2027-07-09",
    "Fecha de término": "2027-07-16",
  });
}

function submit() {
  fireEvent.submit(screen.getByLabelText("Año").closest("form"));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("NewPeriodPage (E2-01)", () => {
  it("crea el período con los datos del formulario y vuelve a la lista", async () => {
    apiFetch.mockResolvedValueOnce({ id: 9, code: "2027-10" });

    const { router } = renderPage();
    fillValidPeriod();
    submit();

    await waitFor(() => expect(router.state.location.pathname).toBe("/periodos"));
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/periods/", {
      method: "POST",
      body: {
        year: 2027,
        term: "10",
        start_date: "2027-03-01",
        grades_deadline: "2027-07-09",
        end_date: "2027-07-16",
      },
    });
  });

  it("muestra los errores de la API bajo cada campo y se queda en el formulario", async () => {
    apiFetch.mockRejectedValueOnce(
      Object.assign(new Error("400"), {
        status: 400,
        data: { grades_deadline: ["La fecha de cierre de notas debe estar entre el inicio y el término del período."] },
      }),
    );

    const { router } = renderPage();
    fillValidPeriod();
    submit();

    expect(
      await screen.findByText("La fecha de cierre de notas debe estar entre el inicio y el término del período."),
    ).toBeTruthy();
    // El foco va al primer campo con error.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Fecha límite de cierre de notas")));
    expect(router.state.location.pathname).toBe("/periodos/nuevo");
    expect(screen.getByRole("button", { name: "Crear" }).disabled).toBe(false);
  });

  it("muestra el aviso de período repetido", async () => {
    apiFetch.mockRejectedValueOnce(
      Object.assign(new Error("400"), {
        status: 400,
        data: { non_field_errors: ["Esta universidad ya tiene un período con ese año y semestre."] },
      }),
    );

    renderPage();
    fillValidPeriod();
    submit();

    expect(await screen.findByText("Esta universidad ya tiene un período con ese año y semestre.")).toBeTruthy();
    // Sin error de campo, el foco va al error general, junto a las acciones.
    await waitFor(() => expect(document.activeElement.textContent).toBe("Esta universidad ya tiene un período con ese año y semestre."));
  });

  it("el Admin de Universidad no elige universidad", () => {
    renderPage();

    expect(screen.queryByLabelText("Universidad")).toBeNull();
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("el SuperAdmin elige entre las universidades activas y la envía al crear", async () => {
    apiFetch
      .mockResolvedValueOnce([
        { id: 1, name: "Universidad de Prueba", is_active: true },
        { id: 2, name: "Universidad Cerrada", is_active: false },
      ])
      .mockResolvedValueOnce({ id: 9 });

    const { router } = renderPage(["superadmin"]);

    expect(await screen.findByRole("option", { name: "Universidad de Prueba" })).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Universidad Cerrada" })).toBeNull();
    fill({ Universidad: "1" });
    fillValidPeriod();
    submit();

    await waitFor(() => expect(router.state.location.pathname).toBe("/periodos"));
    expect(apiFetch.mock.calls[1][1].body.university).toBe("1");
  });
});
