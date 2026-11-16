import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { answerDialog, dialog, installDialogMock } from "../academics/testUtils";
import SectionEvaluationsPage from "./SectionEvaluationsPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

installDialogMock();

const URL = "/api/grades/my-sections/5/evaluations/";
const WEIGHTS_URL = "/api/grades/my-sections/5/weights/";
const SECTION = {
  id: 5,
  number: 2,
  is_active: true,
  course: { code: "ICC4204", name: "Ingeniería de Software" },
  period: { code: "2026-20" },
};
const CONTROL = { id: 1, name: "Control 1", date: "2026-09-15", weight: "30.00" };
const EXAMEN = { id: 2, name: "Examen", date: null, weight: null };

function structure({ section = {}, evaluations = [CONTROL, EXAMEN], weights = { total: "30.00", valid: false } } = {}) {
  return { section: { ...SECTION, ...section }, evaluations, weights };
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

function renderPage() {
  const session = { authenticated: true, user: { email: "profe@prueba.cl", roles: ["professor"] } };
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [{ path: "/mis-secciones/:sectionId/evaluaciones", element: <SectionEvaluationsPage /> }],
      },
    ],
    { initialEntries: ["/mis-secciones/5/evaluaciones"] },
  );
  return render(<RouterProvider router={router} />);
}

function evaluationsTable() {
  return screen.getByRole("table", { name: "Evaluaciones" });
}

function weightInput(name) {
  return screen.getByRole("spinbutton", { name: `Ponderación de ${name} (%)` });
}

function saveWeightsButton() {
  return screen.getByRole("button", { name: "Guardar ponderaciones" });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("SectionEvaluationsPage (E6-01 a E6-05)", () => {
  it("muestra la sección y sus evaluaciones con su fecha y su ponderación", async () => {
    apiFetch.mockResolvedValueOnce(structure());

    renderPage();

    expect(await screen.findByText("ICC4204 · sección 2")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL);
    expect(screen.getByText("Ingeniería de Software · período 2026-20 · 2 evaluaciones")).toBeTruthy();
    const [, control, examen] = within(evaluationsTable()).getAllByRole("row");
    expect(control.textContent).toContain("Control 1");
    expect(control.textContent).toContain("15-09-2026");
    expect(control.textContent).toContain("30 %");
    // Sin fecha ni ponderación: un guion, con el motivo para lectores de pantalla.
    expect(examen.textContent).toContain("sin fecha");
    expect(examen.textContent).toContain("no entra al promedio");
    expect(screen.getByRole("link", { name: "Volver a mis secciones" }).getAttribute("href")).toBe("/mis-secciones");
    expect(screen.getByRole("link", { name: "Libro de notas" }).getAttribute("href")).toBe("/mis-secciones/5/libro-de-notas");
  });

  it("enlaza a las notas de cada evaluación y a las notas pendientes de la sección", async () => {
    apiFetch.mockResolvedValueOnce(structure());

    renderPage();

    const link = await screen.findByRole("link", { name: "Ingresar notas de Control 1" });
    expect(link.getAttribute("href")).toBe("/mis-secciones/5/evaluaciones/1/notas");
    expect(screen.getByRole("link", { name: "Ingresar notas de Examen" }).getAttribute("href")).toBe(
      "/mis-secciones/5/evaluaciones/2/notas",
    );
    expect(screen.getByRole("link", { name: "Notas pendientes" }).getAttribute("href")).toBe(
      "/mis-secciones/5/notas-pendientes",
    );
  });

  it("avisa si las ponderaciones guardadas no suman 100 % y confirma cuando sí", async () => {
    apiFetch.mockResolvedValueOnce(structure());

    renderPage();

    expect(await screen.findByText("Suman 30 %: deben sumar 100 %")).toBeTruthy();
    cleanup();

    apiFetch.mockResolvedValueOnce(
      structure({ evaluations: [{ ...CONTROL, weight: "100.00" }], weights: { total: "100.00", valid: true } }),
    );
    renderPage();

    expect(await screen.findByText("Ponderaciones válidas: 100 %")).toBeTruthy();
  });

  it("avisa cuando la sección no tiene evaluaciones y no ofrece ponderaciones", async () => {
    apiFetch.mockResolvedValueOnce(structure({ evaluations: [], weights: { total: "0", valid: false } }));

    renderPage();

    expect(await screen.findByText("Esta sección todavía no tiene evaluaciones.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Guardar ponderaciones" })).toBeNull();
    expect(screen.queryByText(/deben sumar 100 %/)).toBeNull();
    expect(screen.getByRole("button", { name: "Crear evaluación" })).toBeTruthy();
  });

  it("crea una evaluación con su nombre y su fecha y recarga la lista", async () => {
    const nueva = { id: 3, name: "Tarea 1", date: "2026-10-01", weight: null };
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockResolvedValueOnce(nueva)
      .mockResolvedValueOnce(structure({ evaluations: [CONTROL, EXAMEN, nueva] }));

    renderPage();

    fireEvent.change(await screen.findByLabelText("Nombre"), { target: { value: "Tarea 1" } });
    fireEvent.change(screen.getByLabelText("Fecha (opcional)"), { target: { value: "2026-10-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Crear evaluación" }));

    expect(await within(evaluationsTable()).findByText("Tarea 1")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL, { method: "POST", body: { name: "Tarea 1", date: "2026-10-01" } });
    expect(screen.getByText("Se creó la evaluación «Tarea 1».").closest('[role="status"]')).toBeTruthy();
    // El formulario queda vacío y con el foco en el nombre, para crear la siguiente.
    const name = screen.getByLabelText("Nombre");
    expect(name.value).toBe("");
    await waitFor(() => expect(document.activeElement).toBe(name));
  });

  it("crea una evaluación sin fecha sin enviar el campo", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockResolvedValueOnce({ id: 3, name: "Tarea 1", date: null, weight: null })
      .mockResolvedValueOnce(structure());

    renderPage();

    fireEvent.change(await screen.findByLabelText("Nombre"), { target: { value: "Tarea 1" } });
    fireEvent.click(screen.getByRole("button", { name: "Crear evaluación" }));

    expect(await screen.findByText("Se creó la evaluación «Tarea 1».")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL, { method: "POST", body: { name: "Tarea 1" } });
  });

  it("muestra en el campo el error de nombre repetido", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockRejectedValueOnce(apiError(400, { name: ["La sección ya tiene una evaluación con ese nombre."] }));

    renderPage();

    fireEvent.change(await screen.findByLabelText("Nombre"), { target: { value: "control 1" } });
    fireEvent.click(screen.getByRole("button", { name: "Crear evaluación" }));

    expect(await screen.findByText("La sección ya tiene una evaluación con ese nombre.")).toBeTruthy();
    const name = screen.getByLabelText("Nombre");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(name));
    // El nombre escrito se conserva para corregirlo.
    expect(name.value).toBe("control 1");
  });

  it("edita el nombre y la fecha de una evaluación y devuelve el foco a su fila", async () => {
    const editada = { ...CONTROL, name: "Control 1 recuperativo", date: null };
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockResolvedValueOnce(editada)
      .mockResolvedValueOnce(structure({ evaluations: [editada, EXAMEN] }));

    renderPage();

    const edit = await screen.findByRole("button", { name: "Editar Control 1" });
    fireEvent.click(edit);
    expect(screen.getByRole("heading", { name: "Editar «Control 1»" })).toBeTruthy();
    const name = screen.getByLabelText("Nombre");
    expect(name.value).toBe("Control 1");
    expect(screen.getByLabelText("Fecha (opcional)").value).toBe("2026-09-15");
    await waitFor(() => expect(document.activeElement).toBe(name));

    fireEvent.change(name, { target: { value: "Control 1 recuperativo" } });
    fireEvent.change(screen.getByLabelText("Fecha (opcional)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await within(evaluationsTable()).findByText("Control 1 recuperativo")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(`${URL}1/`, {
      method: "PATCH",
      body: { name: "Control 1 recuperativo", date: null },
    });
    expect(screen.getByText("Se guardó la evaluación «Control 1 recuperativo».")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Nueva evaluación" })).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Editar Control 1 recuperativo" })),
    );
  });

  it("cancela la edición sin guardar", async () => {
    apiFetch.mockResolvedValueOnce(structure());

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Editar Examen" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(screen.getByRole("heading", { name: "Nueva evaluación" })).toBeTruthy();
    expect(screen.getByLabelText("Nombre").value).toBe("");
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Editar Examen" }));
  });

  it("muestra el error de la API al editar", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockRejectedValueOnce(apiError(400, { name: ["La sección ya tiene una evaluación con ese nombre."] }));

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Editar Examen" }));
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Control 1" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText("La sección ya tiene una evaluación con ese nombre.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Editar «Examen»" })).toBeTruthy();
  });

  it("elimina una evaluación tras confirmar y recarga la lista", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(structure({ evaluations: [EXAMEN], weights: { total: "0", valid: false } }));

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Eliminar Control 1" }));
    expect(dialog().textContent).toContain("¿Eliminar la evaluación «Control 1» de la sección?");
    // Tenía ponderación: se avisa que las demás tendrán que volver a sumar 100 %.
    expect(dialog().textContent).toContain("tendrás que ajustar las demás");
    answerDialog("Eliminar evaluación");

    expect(await screen.findByText("Se eliminó la evaluación «Control 1».")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(`${URL}1/`, { method: "DELETE" });
    expect(within(evaluationsTable()).queryByText("Control 1")).toBeNull();
    // La fila desaparece: el foco pasa a la tabla.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("region", { name: "Evaluaciones" })));
  });

  it("no elimina nada si el profesor cancela la confirmación", async () => {
    apiFetch.mockResolvedValueOnce(structure());

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Eliminar Examen" }));
    expect(dialog().textContent).not.toContain("tendrás que ajustar las demás");
    answerDialog("Cancelar");

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(within(evaluationsTable()).getByText("Examen")).toBeTruthy();
  });

  it("muestra el error si no se puede eliminar", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockRejectedValueOnce(apiError(404, { detail: "La evaluación no existe." }));

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Eliminar Examen" }));
    answerDialog("Eliminar evaluación");

    expect(await screen.findByText("La evaluación no existe.")).toBeTruthy();
  });

  it("recalcula el total de las ponderaciones al escribir y solo deja guardar si suman 100 %", async () => {
    apiFetch.mockResolvedValueOnce(structure());

    renderPage();

    expect(await screen.findByText("Total: 30 %: deben sumar 100 % (faltan 70 %).")).toBeTruthy();
    expect(weightInput("Control 1").value).toBe("30");
    expect(weightInput("Examen").value).toBe("");
    expect(saveWeightsButton().disabled).toBe(true);

    fireEvent.change(weightInput("Examen"), { target: { value: "80" } });
    expect(screen.getByText("Total: 110 %: deben sumar 100 % (sobran 10 %).")).toBeTruthy();
    expect(saveWeightsButton().disabled).toBe(true);

    fireEvent.change(weightInput("Examen"), { target: { value: "70" } });
    const status = screen.getByText("Total: 100 % · listas para guardar.").closest('[role="status"]');
    expect(status).toBeTruthy();
    expect(saveWeightsButton().disabled).toBe(false);
  });

  it("avisa de una ponderación inválida o de que ninguna tiene valor", async () => {
    apiFetch.mockResolvedValueOnce(structure());

    renderPage();

    fireEvent.change(await screen.findByRole("spinbutton", { name: "Ponderación de Control 1 (%)" }), {
      target: { value: "33.333" },
    });
    expect(screen.getByText(/^Revisa «Control 1»: cada ponderación debe ser mayor que 0 y hasta 100/)).toBeTruthy();
    expect(weightInput("Control 1").getAttribute("aria-invalid")).toBe("true");
    expect(saveWeightsButton().disabled).toBe(true);

    fireEvent.change(weightInput("Control 1"), { target: { value: "" } });
    expect(screen.getByText("Al menos una evaluación debe tener ponderación.")).toBeTruthy();
    expect(saveWeightsButton().disabled).toBe(true);
  });

  it("guarda las ponderaciones de todas las evaluaciones, con null para las que no entran al promedio", async () => {
    const tarea = { id: 3, name: "Tarea", date: null, weight: null };
    const saved = structure({
      evaluations: [
        { ...CONTROL, weight: "40.00" },
        { ...EXAMEN, weight: "60.00" },
        tarea,
      ],
      weights: { total: "100.00", valid: true },
    });
    apiFetch.mockResolvedValueOnce(structure({ evaluations: [CONTROL, EXAMEN, tarea] })).mockResolvedValueOnce(saved);

    renderPage();

    fireEvent.change(await screen.findByRole("spinbutton", { name: "Ponderación de Control 1 (%)" }), {
      target: { value: "40" },
    });
    fireEvent.change(weightInput("Examen"), { target: { value: "60" } });
    fireEvent.click(saveWeightsButton());

    expect(await screen.findByText("Se guardaron las ponderaciones.")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(WEIGHTS_URL, {
      method: "PUT",
      body: {
        weights: [
          { evaluation: 1, weight: 40 },
          { evaluation: 2, weight: 60 },
          { evaluation: 3, weight: null },
        ],
      },
    });
    expect(screen.getByText("Ponderaciones válidas: 100 %")).toBeTruthy();
    const [, control, examen] = within(evaluationsTable()).getAllByRole("row");
    expect(control.textContent).toContain("40 %");
    expect(examen.textContent).toContain("60 %");
  });

  it("acepta ponderaciones con decimales que suman exactamente 100 %", async () => {
    const tercio = (id, name) => ({ id, name, date: null, weight: null });
    apiFetch
      .mockResolvedValueOnce(structure({ evaluations: [tercio(1, "C1"), tercio(2, "C2"), tercio(3, "C3")] }))
      .mockResolvedValueOnce(structure());

    renderPage();

    fireEvent.change(await screen.findByRole("spinbutton", { name: "Ponderación de C1 (%)" }), {
      target: { value: "33.33" },
    });
    fireEvent.change(weightInput("C2"), { target: { value: "33.33" } });
    fireEvent.change(weightInput("C3"), { target: { value: "33.34" } });

    expect(screen.getByText("Total: 100 % · listas para guardar.")).toBeTruthy();
    fireEvent.click(saveWeightsButton());

    await screen.findByText("Se guardaron las ponderaciones.");
    expect(apiFetch.mock.calls[1][1].body.weights.map((item) => item.weight)).toEqual([33.33, 33.33, 33.34]);
  });

  it("muestra el error de la API si rechaza las ponderaciones y no las da por guardadas", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockRejectedValueOnce(apiError(400, { weights: ["Las ponderaciones deben sumar 100 %; ahora suman 90 %."] }));

    renderPage();

    fireEvent.change(await screen.findByRole("spinbutton", { name: "Ponderación de Examen (%)" }), {
      target: { value: "70" },
    });
    fireEvent.click(saveWeightsButton());

    const message = await screen.findByText("Las ponderaciones deben sumar 100 %; ahora suman 90 %.");
    expect(message.getAttribute("role")).toBe("alert");
    expect(screen.queryByText("Se guardaron las ponderaciones.")).toBeNull();
    // Lo escrito se conserva y el resumen guardado no cambia.
    expect(weightInput("Examen").value).toBe("70");
    expect(screen.getByText("Suman 30 %: deben sumar 100 %")).toBeTruthy();
  });

  it("en una sección desactivada muestra las evaluaciones pero no ofrece cambiarlas", async () => {
    apiFetch.mockResolvedValueOnce(structure({ section: { is_active: false } }));

    renderPage();

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
    expect(within(evaluationsTable()).getByText("Control 1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Editar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Eliminar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Crear evaluación" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Guardar ponderaciones" })).toBeNull();
    expect(screen.queryByRole("spinbutton")).toBeNull();
    // Las notas se pueden consultar igual.
    expect(screen.getByRole("link", { name: "Ver notas de Control 1" }).getAttribute("href")).toBe(
      "/mis-secciones/5/evaluaciones/1/notas",
    );
  });

  it("con el acta cerrada muestra las evaluaciones pero no ofrece cambiarlas (E7-05)", async () => {
    apiFetch.mockResolvedValueOnce(structure({ section: { record_closed: true } }));

    renderPage();

    expect(await screen.findByText("El acta de la sección está cerrada.")).toBeTruthy();
    expect(within(evaluationsTable()).getByText("Control 1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Editar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Eliminar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Crear evaluación" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Guardar ponderaciones" })).toBeNull();
    expect(screen.getByRole("link", { name: "Ver notas de Control 1" })).toBeTruthy();
  });

  it("muestra el aviso de la API si la sección se desactivó mientras se creaba", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockRejectedValueOnce(apiError(409, { detail: "La sección está desactivada." }));

    renderPage();

    fireEvent.change(await screen.findByLabelText("Nombre"), { target: { value: "Tarea 1" } });
    fireEvent.click(screen.getByRole("button", { name: "Crear evaluación" }));

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
  });

  it("avisa que la sección no existe cuando no es del profesor", async () => {
    apiFetch.mockRejectedValueOnce(apiError(404, { detail: "La sección no existe." }));

    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("muestra un error si falla la carga y deja reintentar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(500, null)).mockResolvedValueOnce(structure());

    renderPage();

    expect(await screen.findByText("No se pudieron cargar las evaluaciones.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByText("ICC4204 · sección 2")).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });
});

describe("SectionEvaluationsPage: casos de borde", () => {
  it("si la evaluación editada ya no está al recargar, cierra la edición igual", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockResolvedValueOnce({ ...EXAMEN, name: "Examen final" })
      .mockResolvedValueOnce(structure({ evaluations: [CONTROL] }));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Editar Examen" }));
    fireEvent.change(screen.getByLabelText("Nombre"), { target: { value: "Examen final" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText("Se guardó la evaluación «Examen final».")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Nueva evaluación" })).toBeTruthy();
  });

  it("si la fila de la evaluación editada ya no está, cancelar cierra la edición sin buscar su botón", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockResolvedValueOnce(structure({ evaluations: [{ ...CONTROL, weight: "100.00" }], weights: { total: "100.00", valid: true } }));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Editar Examen" }));
    fireEvent.change(weightInput("Control 1"), { target: { value: "100" } });
    fireEvent.click(saveWeightsButton());
    expect(await screen.findByText("Se guardaron las ponderaciones.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Editar Examen" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByRole("heading", { name: "Editar «Examen»" })).toBeNull();
  });

  it("eliminar la evaluación que se está editando cierra su edición", async () => {
    apiFetch
      .mockResolvedValueOnce(structure())
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(structure({ evaluations: [CONTROL] }));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Editar Examen" }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar Examen" }));
    answerDialog("Eliminar evaluación");

    expect(await screen.findByText("Se eliminó la evaluación «Examen».")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Editar «Examen»" })).toBeNull();
  });

  it("si no se puede eliminar y la API no dice por qué, lo dice igual", async () => {
    apiFetch.mockResolvedValueOnce(structure()).mockRejectedValueOnce(apiError(500));
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Eliminar Examen" }));
    answerDialog("Eliminar evaluación");

    expect(await screen.findByText("No se pudo eliminar la evaluación.")).toBeTruthy();
  });

  it("si la evaluación no se puede crear y la API no dice por qué, lo dice igual", async () => {
    apiFetch.mockResolvedValueOnce(structure()).mockRejectedValueOnce(apiError(500));
    renderPage();

    fireEvent.change(await screen.findByLabelText("Nombre"), { target: { value: "Control 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Crear evaluación" }));

    expect(await screen.findByText("No se pudo crear la evaluación.")).toBeTruthy();
  });
});
