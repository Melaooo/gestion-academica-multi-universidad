import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as api from "./api";
import { ANA, apiError, BETO, classState, renderAt, SECTION } from "./testUtils";

vi.mock("./api", () => ({
  getSectionAttendance: vi.fn(),
  recordClass: vi.fn(),
  getClass: vi.fn(),
  correctClass: vi.fn(),
  getSectionSummary: vi.fn(),
}));

const PATH = "/mis-cursos/7/asistencia/5";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("ClassAttendancePage: la asistencia de una clase (E5-02)", () => {
  it("muestra la marca guardada de cada alumno inscrito y quién registró la clase", async () => {
    const carla = { enrollment: 13, student: { id: 23, email: "carla@prueba.cl", full_name: "Carla Díaz" } };
    api.getClass.mockResolvedValue(
      classState({
        students: [
          { ...ANA, status: "excused" },
          { ...BETO, status: "absent" },
          { ...carla, status: null },
        ],
      }),
    );

    renderAt(PATH);

    expect(await screen.findByRole("heading", { name: "Clase del 20-10-2026" })).toBeTruthy();
    expect(api.getClass).toHaveBeenCalledWith("5");
    expect(screen.getByText(/Registrada por Ana Rojas el 20-10-2026/)).toBeTruthy();
    expect(screen.getByText(/0 presentes · 1 ausente · 1 justificado · 1 sin registro/)).toBeTruthy();
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent))).toEqual([
      ["Ana Pérez", "ana@prueba.cl", "Justificado"],
      ["Beto Soto", "beto@prueba.cl", "Ausente"],
      ["Carla Díaz", "carla@prueba.cl", "Sin registro"],
    ]);
    // Las marcas se corrigen solo después de pedirlo (E5-03).
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByRole("button", { name: "Corregir marcas" })).toBeTruthy();
    expect(screen.queryByText(/Se registró/)).toBeNull();
  });

  it("al llegar desde el formulario avisa que se registró", async () => {
    api.getClass.mockResolvedValue(classState());

    renderAt({ pathname: PATH, state: { recorded: true } });

    const notice = await screen.findByText("Se registró la asistencia del 20-10-2026.");
    // El foco lo pone un efecto, que puede correr un poco después de que aparece el aviso.
    await waitFor(() => expect(document.activeElement).toBe(notice.closest("[tabindex]")));
  });

  it("una clase que no es del profesor muestra el error de la API", async () => {
    api.getClass.mockRejectedValue(apiError(404, { detail: "La clase no existe." }));

    renderAt(PATH);

    expect(await screen.findByText("La clase no existe.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Volver a la asistencia" }).getAttribute("href")).toBe(
      "/mis-cursos/7/asistencia",
    );
  });

  it("una clase de otra sección que la de la URL no se muestra", async () => {
    api.getClass.mockResolvedValue(classState({ section: { ...SECTION, id: 8 } }));

    renderAt(PATH);

    expect(await screen.findByText("La clase no existe.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("si la carga falla por otra causa, se puede reintentar", async () => {
    api.getClass.mockRejectedValueOnce(apiError(500, null)).mockResolvedValueOnce(classState());

    renderAt(PATH);

    fireEvent.click(await screen.findByRole("button", { name: /Reintentar/ }));
    expect(await screen.findByRole("heading", { name: "Clase del 20-10-2026" })).toBeTruthy();
  });
});

const CARLA = { enrollment: 13, student: { id: 23, email: "carla@prueba.cl", full_name: "Carla Díaz" } };

async function startCorrecting() {
  fireEvent.click(await screen.findByRole("button", { name: "Corregir marcas" }));
}

function markOf(name) {
  return within(screen.getByRole("group", { name: `Marca de ${name}` }));
}

describe("ClassAttendancePage: corregir marcas (E5-03)", () => {
  it("abre las marcas guardadas para cambiarlas y guarda solo las que cambiaron", async () => {
    api.getClass.mockResolvedValue(classState());
    api.correctClass.mockResolvedValue(
      classState({
        students: [
          { ...ANA, status: "present" },
          { ...BETO, status: "excused" },
        ],
      }),
    );

    renderAt(PATH);
    await startCorrecting();

    // Cada alumno parte con su marca guardada, y el foco va a la del primero.
    expect(markOf("Ana Pérez").getByRole("radio", { name: "Presente" }).checked).toBe(true);
    expect(markOf("Beto Soto").getByRole("radio", { name: "Ausente" }).checked).toBe(true);
    expect(document.activeElement).toBe(markOf("Ana Pérez").getByRole("radio", { name: "Presente" }));
    expect(screen.getByText("Ninguna marca cambiada.")).toBeTruthy();

    fireEvent.click(markOf("Beto Soto").getByRole("radio", { name: "Justificado" }));
    expect(screen.getByText("1 marca cambiada.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    const notice = await screen.findByText("Se guardaron los cambios en la asistencia del 20-10-2026.");
    expect(api.correctClass).toHaveBeenCalledWith("5", { records: [{ enrollment: 12, status: "excused" }] });
    await waitFor(() => expect(document.activeElement).toBe(notice.closest("[tabindex]")));
    // Vuelve a la consulta, con la marca corregida.
    expect(screen.queryByRole("radio")).toBeNull();
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell").at(-1).textContent)).toEqual(["Presente", "Justificado"]);
  });

  it("a quien no tenía marca se le puede dar una, y no se exige", async () => {
    api.getClass.mockResolvedValue(classState({ students: [{ ...ANA, status: "present" }, { ...CARLA, status: null }] }));
    api.correctClass.mockResolvedValue(classState({ students: [{ ...ANA, status: "absent" }, { ...CARLA, status: null }] }));

    renderAt(PATH);
    await startCorrecting();

    expect(markOf("Carla Díaz").queryAllByRole("radio").some((radio) => radio.checked)).toBe(false);
    fireEvent.click(markOf("Ana Pérez").getByRole("radio", { name: "Ausente" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(api.correctClass).toHaveBeenCalledTimes(1));
    expect(api.correctClass).toHaveBeenLastCalledWith("5", { records: [{ enrollment: 11, status: "absent" }] });

    await startCorrecting();
    fireEvent.click(markOf("Carla Díaz").getByRole("radio", { name: "Presente" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(api.correctClass).toHaveBeenCalledTimes(2));
    expect(api.correctClass).toHaveBeenLastCalledWith("5", { records: [{ enrollment: 13, status: "present" }] });
  });

  it("cancelar deja las marcas como estaban y devuelve el foco al botón", async () => {
    api.getClass.mockResolvedValue(classState());

    renderAt(PATH);
    await startCorrecting();
    fireEvent.click(markOf("Ana Pérez").getByRole("radio", { name: "Ausente" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByRole("radio")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Corregir marcas" }));
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell").at(-1).textContent)).toEqual(["Presente", "Ausente"]);
    expect(api.correctClass).not.toHaveBeenCalled();

    // Al volver a abrir, parte de lo guardado y no de lo que se había elegido.
    await startCorrecting();
    expect(markOf("Ana Pérez").getByRole("radio", { name: "Presente" }).checked).toBe(true);
  });

  it("guardar sin cambiar nada cierra la corrección sin llamar a la API", async () => {
    api.getClass.mockResolvedValue(classState());

    renderAt(PATH);
    await startCorrecting();
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(screen.queryByRole("radio")).toBeNull();
    expect(api.correctClass).not.toHaveBeenCalled();
    expect(screen.queryByText(/Se guardaron/)).toBeNull();
  });

  it("donde la sección no admite cambios dice por qué y no ofrece corregir", async () => {
    api.getClass.mockResolvedValue(classState({ can_record: false, record_blocker: "La sección está desactivada." }));

    renderAt(PATH);

    const notice = (await screen.findByText("La sección está desactivada.")).closest('[role="status"]');
    expect(within(notice).getByText("No se pueden corregir las marcas de esta clase.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Corregir marcas" })).toBeNull();
  });

  it("si la sección dejó de admitir cambios al guardar, vuelve a cargar la clase y dice por qué", async () => {
    const blocker = "El período académico está desactivado.";
    api.getClass
      .mockResolvedValueOnce(classState())
      .mockResolvedValueOnce(classState({ can_record: false, record_blocker: blocker }));
    api.correctClass.mockRejectedValue(apiError(409, { detail: blocker }));

    renderAt(PATH);
    await startCorrecting();
    fireEvent.click(markOf("Ana Pérez").getByRole("radio", { name: "Ausente" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText("No se pueden corregir las marcas de esta clase.")).toBeTruthy();
    expect(api.getClass).toHaveBeenCalledTimes(2);
    // El motivo aparece una sola vez, y la corrección se cierra.
    expect(screen.getAllByText(blocker)).toHaveLength(1);
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("si la API rechaza las marcas, muestra el error y vuelve a cargar a los alumnos", async () => {
    api.getClass.mockResolvedValue(classState());
    api.correctClass.mockRejectedValue(
      apiError(400, { records: ["La inscripción 12 no es de un alumno inscrito en esta sección."] }),
    );

    renderAt(PATH);
    await startCorrecting();
    fireEvent.click(markOf("Beto Soto").getByRole("radio", { name: "Presente" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    const error = await screen.findByText("La inscripción 12 no es de un alumno inscrito en esta sección.");
    await waitFor(() => expect(document.activeElement).toBe(error.closest("[tabindex]")));
    expect(api.getClass).toHaveBeenCalledTimes(2);
    // Sigue corrigiendo, con lo que había elegido.
    expect(markOf("Beto Soto").getByRole("radio", { name: "Presente" }).checked).toBe(true);
  });
});

describe("ClassAttendancePage: casos de borde", () => {
  it("una clase que no existe, sin detalle de la API, lo dice igual", async () => {
    api.getClass.mockRejectedValue(apiError(404));

    renderAt(PATH);

    expect(await screen.findByText("La clase no existe.")).toBeTruthy();
  });

  it("sin marca en el primer alumno, el foco va a su primera opción, y cuenta varias marcas cambiadas", async () => {
    api.getClass.mockResolvedValue(classState({ students: [{ ...CARLA, status: null }, { ...ANA, status: "present" }] }));

    renderAt(PATH);
    await startCorrecting();

    expect(document.activeElement).toBe(markOf("Carla Díaz").getAllByRole("radio")[0]);
    fireEvent.click(markOf("Carla Díaz").getByRole("radio", { name: "Presente" }));
    fireEvent.click(markOf("Ana Pérez").getByRole("radio", { name: "Ausente" }));
    expect(screen.getByText("2 marcas cambiadas.")).toBeTruthy();
  });

  it("si la corrección no llega a la API, lo dice sin volver a cargar la clase", async () => {
    api.getClass.mockResolvedValue(classState());
    api.correctClass.mockRejectedValue(new TypeError("offline"));

    renderAt(PATH);
    await startCorrecting();
    fireEvent.click(markOf("Ana Pérez").getByRole("radio", { name: "Ausente" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));

    expect(await screen.findByText("No se pudieron guardar los cambios.")).toBeTruthy();
    expect(api.getClass).toHaveBeenCalledTimes(1);
    expect(markOf("Ana Pérez").getByRole("radio", { name: "Ausente" }).checked).toBe(true);
  });
});
