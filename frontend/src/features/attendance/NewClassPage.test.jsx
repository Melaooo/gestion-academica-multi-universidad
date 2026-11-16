import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as api from "./api";
import { apiError, blockedState, classState, renderAt, sectionState } from "./testUtils";

vi.mock("./api", () => ({
  getSectionAttendance: vi.fn(),
  recordClass: vi.fn(),
  getClass: vi.fn(),
  correctClass: vi.fn(),
  getSectionSummary: vi.fn(),
}));

const PATH = "/mis-cursos/7/asistencia/nueva";

beforeEach(() => {
  // Hoy es el 27 de octubre de 2026 en Chile. Solo se falsea la fecha, no los temporizadores.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-27T15:00:00Z"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

function mark(name, label) {
  const group = screen.getByRole("group", { name: `Marca de ${name}` });
  fireEvent.click(within(group).getByRole("radio", { name: label }));
}

describe("NewClassPage: registrar la asistencia de una clase (E5-01)", () => {
  it("parte con la fecha de hoy y con todos los alumnos sin marca", async () => {
    api.getSectionAttendance.mockResolvedValue(sectionState());

    renderAt(PATH);

    const date = await screen.findByLabelText("Fecha de la clase");
    expect(date.value).toBe("2026-10-27");
    expect(date.getAttribute("min")).toBe("2026-08-03");
    expect(date.getAttribute("max")).toBe("2026-10-27");
    for (const name of ["Ana Pérez", "Beto Soto"]) {
      const group = screen.getByRole("group", { name: `Marca de ${name}` });
      expect(within(group).getAllByRole("radio").map((radio) => [radio.labels[0].textContent, radio.checked])).toEqual([
        ["Presente", false],
        ["Ausente", false],
        ["Justificado", false],
      ]);
    }
    expect(screen.getByText("Faltan 2 de 2 alumnos por marcar.")).toBeTruthy();
  });

  it("no envía mientras falte la marca de un alumno y dice de quién", async () => {
    api.getSectionAttendance.mockResolvedValue(sectionState());
    renderAt(PATH);
    await screen.findByLabelText("Fecha de la clase");

    mark("Ana Pérez", "Presente");
    expect(screen.getByText("Falta 1 de 2 alumnos por marcar.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Guardar asistencia" }));

    expect(await screen.findByText("Falta la marca de: Beto Soto.")).toBeTruthy();
    expect(api.recordClass).not.toHaveBeenCalled();
  });

  it("envía la fecha y la marca de cada alumno, y lleva al detalle de la clase", async () => {
    api.getSectionAttendance.mockResolvedValue(sectionState());
    api.recordClass.mockResolvedValue(classState());
    api.getClass.mockResolvedValue(classState());
    const router = renderAt(PATH);
    const date = await screen.findByLabelText("Fecha de la clase");

    fireEvent.change(date, { target: { value: "2026-10-20" } });
    mark("Ana Pérez", "Presente");
    mark("Beto Soto", "Justificado");
    mark("Beto Soto", "Ausente");
    expect(screen.getByText("Todos los alumnos tienen marca.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Guardar asistencia" }));

    expect(await screen.findByText("Se registró la asistencia del 20-10-2026.")).toBeTruthy();
    expect(api.recordClass).toHaveBeenCalledWith("7", {
      date: "2026-10-20",
      records: [
        { enrollment: 11, status: "present" },
        { enrollment: 12, status: "absent" },
      ],
    });
    expect(router.state.location.pathname).toBe("/mis-cursos/7/asistencia/5");
  });

  it("muestra junto al campo el error de la fecha", async () => {
    api.getSectionAttendance.mockResolvedValue(sectionState());
    api.recordClass.mockRejectedValue(apiError(400, { date: ["Ya hay una clase registrada en esa fecha."] }));
    renderAt(PATH);
    const date = await screen.findByLabelText("Fecha de la clase");

    mark("Ana Pérez", "Presente");
    mark("Beto Soto", "Presente");
    fireEvent.click(screen.getByRole("button", { name: "Guardar asistencia" }));

    expect(await screen.findByText("Ya hay una clase registrada en esa fecha.")).toBeTruthy();
    expect(date.getAttribute("aria-invalid")).toBe("true");
  });

  it("si se inscribió alguien mientras tanto, actualiza la lista y conserva las marcas", async () => {
    const carla = { enrollment: 13, student: { id: 23, email: "carla@prueba.cl", full_name: "Carla Díaz" } };
    api.getSectionAttendance
      .mockResolvedValueOnce(sectionState())
      .mockResolvedValueOnce(sectionState({ students: [...sectionState().students, carla] }));
    api.recordClass.mockRejectedValue(apiError(400, { records: ["Falta la marca de: Carla Díaz."] }));
    renderAt(PATH);
    await screen.findByLabelText("Fecha de la clase");

    mark("Ana Pérez", "Presente");
    mark("Beto Soto", "Ausente");
    fireEvent.click(screen.getByRole("button", { name: "Guardar asistencia" }));

    expect(await screen.findByRole("group", { name: "Marca de Carla Díaz" })).toBeTruthy();
    expect(screen.getByText("Falta la marca de: Carla Díaz.")).toBeTruthy();
    const ana = screen.getByRole("group", { name: "Marca de Ana Pérez" });
    expect(within(ana).getByRole("radio", { name: "Presente" }).checked).toBe(true);
  });

  it("si la sección deja de recibir clases, lo explica y no ofrece guardar", async () => {
    api.getSectionAttendance
      .mockResolvedValueOnce(sectionState())
      .mockResolvedValueOnce(blockedState("La sección está desactivada."));
    api.recordClass.mockRejectedValue(apiError(409, { detail: "La sección está desactivada." }));
    renderAt(PATH);
    await screen.findByLabelText("Fecha de la clase");

    mark("Ana Pérez", "Presente");
    mark("Beto Soto", "Presente");
    fireEvent.click(screen.getByRole("button", { name: "Guardar asistencia" }));

    // El motivo aparece una sola vez, en el aviso, aunque el 409 diga lo mismo.
    expect(await screen.findAllByText("La sección está desactivada.")).toHaveLength(1);
    expect(screen.getByText("No se pueden registrar clases en esta sección.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Guardar asistencia" })).toBeNull();
  });

  it("sin alumnos inscritos, o en una sección que no recibe clases, no muestra el formulario", async () => {
    for (const [state, message] of [
      [sectionState({ students: [] }), /La sección no tiene alumnos inscritos/],
      [blockedState("La sección está desactivada."), "La sección está desactivada."],
      [blockedState("El período 2027-10 comienza el 01/03/2027."), "El período 2027-10 comienza el 01/03/2027."],
    ]) {
      api.getSectionAttendance.mockResolvedValue(state);

      renderAt(PATH);

      expect(await screen.findByText(message)).toBeTruthy();
      expect(screen.queryByLabelText("Fecha de la clase")).toBeNull();
      expect(screen.getByRole("link", { name: "Volver a la asistencia" }).getAttribute("href")).toBe(
        "/mis-cursos/7/asistencia",
      );
      cleanup();
    }
  });

  it("una sección que no es del profesor muestra el error de la API", async () => {
    api.getSectionAttendance.mockRejectedValue(apiError(404, { detail: "La sección no existe." }));

    renderAt(PATH);

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
  });
});

describe("NewClassPage: casos de borde", () => {
  it("si la carga falla por otra causa, lo dice y se puede reintentar", async () => {
    api.getSectionAttendance.mockRejectedValueOnce(apiError(500)).mockResolvedValueOnce(sectionState());

    renderAt(PATH);

    expect(await screen.findByText("No se pudo cargar la sección.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByLabelText("Fecha de la clase")).toBeTruthy();
  });

  it("una sección que no existe, sin detalle de la API, lo dice igual", async () => {
    api.getSectionAttendance.mockRejectedValue(apiError(404));

    renderAt(PATH);

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
  });

  it("con un solo alumno lo cuenta en singular", async () => {
    api.getSectionAttendance.mockResolvedValue(sectionState({ students: [sectionState().students[0]] }));

    renderAt(PATH);

    expect(await screen.findByText("1 alumno inscrito")).toBeTruthy();
  });

  it("si la sección dejó de recibir clases por otro motivo que el de la API, muestra los dos", async () => {
    api.getSectionAttendance
      .mockResolvedValueOnce(sectionState())
      .mockResolvedValueOnce(blockedState("El período académico está desactivado."));
    api.recordClass.mockRejectedValue(apiError(409, { detail: "La sección ya no recibe clases." }));

    renderAt(PATH);
    await screen.findByLabelText("Fecha de la clase");
    mark("Ana Pérez", "Presente");
    mark("Beto Soto", "Ausente");
    fireEvent.click(screen.getByRole("button", { name: "Guardar asistencia" }));

    expect(await screen.findByText("El período académico está desactivado.")).toBeTruthy();
    expect(screen.getByText("La sección ya no recibe clases.")).toBeTruthy();
  });

  it("si el registro no llega a la API, lo dice sin volver a cargar la sección", async () => {
    api.getSectionAttendance.mockResolvedValue(sectionState());
    api.recordClass.mockRejectedValue(new TypeError("offline"));

    renderAt(PATH);
    await screen.findByLabelText("Fecha de la clase");
    mark("Ana Pérez", "Presente");
    mark("Beto Soto", "Ausente");
    fireEvent.click(screen.getByRole("button", { name: "Guardar asistencia" }));

    expect(await screen.findByText("No se pudo registrar la asistencia.")).toBeTruthy();
    expect(api.getSectionAttendance).toHaveBeenCalledTimes(1);
  });
});
