import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import EditCoursePage from "./EditCoursePage";
import { breadcrumb, TestLayout } from "./testUtils";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const COURSE = {
  id: 12,
  code: "ICC4204",
  name: "Ingeniería de Software",
  is_active: true,
  program: { id: 3, name: "Ingeniería Civil" },
  faculty: { id: 7, name: "Facultad de Ingeniería" },
  university: { id: 1, name: "Universidad de Prueba" },
  sections: [],
};

function renderPage({ shell = false } = {}) {
  const session = { authenticated: true, user: { email: "jefe@prueba.cl", roles: ["program_admin"] } };
  const router = createMemoryRouter(
    [
      {
        element: <TestLayout context={{ session }} shell={shell} />,
        children: [
          { path: "/cursos/:id/editar", element: <EditCoursePage /> },
          { path: "/cursos/:id", element: <p>Detalle del curso</p> },
        ],
      },
    ],
    { initialEntries: ["/cursos/12/editar"] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

function submit() {
  fireEvent.submit(screen.getByLabelText("Nombre del curso").closest("form"));
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("EditCoursePage (E2-07)", () => {
  it("carga el curso con su nombre actual y muestra la sigla, la facultad y la carrera sin dejar editarlas", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage();

    expect((await screen.findByLabelText("Nombre del curso")).value).toBe("Ingeniería de Software");
    expect(apiFetch).toHaveBeenCalledWith("/api/academics/courses/12/");
    for (const [label, value] of [
      ["Sigla", "ICC4204"],
      ["Facultad", "Facultad de Ingeniería"],
      ["Carrera", "Ingeniería Civil"],
    ]) {
      const input = screen.getByLabelText(label);
      expect(input.value).toBe(value);
      expect(input.readOnly).toBe(true);
    }
  });

  it("guarda el nombre con PATCH, sin la sigla ni la carrera, y vuelve al detalle avisando que se editó", async () => {
    apiFetch.mockResolvedValueOnce(COURSE).mockResolvedValueOnce({ ...COURSE, name: "Taller de Software" });

    const { router } = renderPage();
    fireEvent.change(await screen.findByLabelText("Nombre del curso"), { target: { value: "Taller de Software" } });
    submit();

    await waitFor(() => expect(router.state.location.pathname).toBe("/cursos/12"));
    expect(router.state.location.state).toEqual({ edited: true });
    expect(apiFetch).toHaveBeenLastCalledWith("/api/academics/courses/12/", {
      method: "PATCH",
      body: { name: "Taller de Software" },
    });
  });

  it("deshabilita Guardar mientras se envía, para no mandarlo dos veces", async () => {
    apiFetch.mockResolvedValueOnce(COURSE).mockReturnValueOnce(new Promise(() => {}));

    renderPage();
    await screen.findByLabelText("Nombre del curso");
    submit();

    await waitFor(() => expect(screen.getByRole("button", { name: "Guardar" }).disabled).toBe(true));
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it("muestra el error del nombre bajo el campo y deja volver a intentar", async () => {
    apiFetch
      .mockResolvedValueOnce(COURSE)
      .mockRejectedValueOnce(apiError(400, { name: ["Este campo no puede estar en blanco."] }));

    const { router } = renderPage();
    await screen.findByLabelText("Nombre del curso");
    submit();

    expect(await screen.findByText("Este campo no puede estar en blanco.")).toBeTruthy();
    // El foco va al campo con error.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Nombre del curso")));
    expect(router.state.location.pathname).toBe("/cursos/12/editar");
    expect(screen.getByRole("button", { name: "Guardar" }).disabled).toBe(false);
  });

  it("muestra el detail de un 409", async () => {
    apiFetch
      .mockResolvedValueOnce(COURSE)
      .mockRejectedValueOnce(apiError(409, { detail: "El curso está desactivado." }));

    renderPage();
    await screen.findByLabelText("Nombre del curso");
    submit();

    expect(await screen.findByText("El curso está desactivado.")).toBeTruthy();
    // Sin error de campo, el foco va al error general, junto a las acciones.
    await waitFor(() => expect(document.activeElement.textContent).toBe("El curso está desactivado."));
  });

  it("avisa si el curso no existe y no muestra el formulario", async () => {
    apiFetch.mockRejectedValueOnce(apiError(404, { detail: "El curso no existe." }));

    renderPage();

    expect(await screen.findByText("El curso no existe.")).toBeTruthy();
    expect(screen.queryByLabelText("Nombre del curso")).toBeNull();
  });

  it("avisa si el curso no se pudo cargar por otro error", async () => {
    apiFetch.mockRejectedValueOnce(apiError(500));

    renderPage();

    expect(await screen.findByText("No se pudo cargar el curso.")).toBeTruthy();
  });

  it("Cancelar y la sigla del breadcrumb vuelven al detalle del curso", async () => {
    apiFetch.mockResolvedValueOnce(COURSE);

    renderPage({ shell: true });
    await screen.findByLabelText("Nombre del curso");

    expect(screen.getByRole("link", { name: "Cancelar" }).getAttribute("href")).toBe("/cursos/12");
    // La topbar recibe el breadcrumb en un efecto, después de cargar el curso.
    expect((await within(breadcrumb()).findByRole("link", { name: "ICC4204" })).getAttribute("href")).toBe("/cursos/12");
  });
});
