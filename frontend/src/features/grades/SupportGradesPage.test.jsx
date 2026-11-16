import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import SupportGradesPage from "./SupportGradesPage";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

const URL = "/api/grades/my-support-sections/5/grades/";
const PUT_URL = (evaluation) => `/api/grades/my-support-sections/5/evaluations/${evaluation}/grades/`;
const SECTION = {
  id: 5,
  number: 2,
  is_active: true,
  course: { code: "ICC4204", name: "Ingeniería de Software" },
  period: { code: "2026-20" },
};
const YO = { id: 30, email: "ayudante@prueba.cl", full_name: "Antonia Ayudante" };
const EVALUATIONS = [
  { id: 1, name: "Control 1", date: "2026-09-15", weight: "30.00" },
  { id: 2, name: "Examen", date: null, weight: null },
];
const STUDENTS = [
  { enrollment: 11, student: { id: 111, email: "ana@prueba.cl", full_name: "Ana Pérez" } },
  { enrollment: 12, student: { id: 112, email: "bruno@prueba.cl", full_name: "Bruno Soto" } },
  { enrollment: 13, student: { id: 113, email: "carla@prueba.cl", full_name: "Carla Rojas" } },
  { enrollment: 14, student: { id: 114, email: "diego@prueba.cl", full_name: "Diego Lagos" } },
];
const GRADES = [
  { evaluation: 1, enrollment: 11, locked: false, id: 1, value: "5.5", status: "pending", entered_by: YO },
  { evaluation: 1, enrollment: 12, locked: false, id: 2, value: "2.0", status: "rejected", entered_by: YO },
  { evaluation: 1, enrollment: 13, locked: true, status: "official" },
  { evaluation: 2, enrollment: 11, locked: false, id: 3, value: "6.0", status: "pending", entered_by: YO },
];

function sheet({ enabled = true, section = {}, evaluations = EVALUATIONS, students = STUDENTS, grades = GRADES } = {}) {
  return {
    enabled,
    section: { ...SECTION, ...section },
    scale: { min: "1.0", max: "7.0" },
    evaluations,
    students,
    grades,
  };
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

function renderPage() {
  const session = { authenticated: true, user: { email: "ayudante@prueba.cl", roles: ["teaching_assistant"] } };
  const router = createMemoryRouter(
    [
      {
        element: <Outlet context={{ session }} />,
        children: [{ path: "/secciones-de-apoyo/:sectionId/notas", element: <SupportGradesPage /> }],
      },
    ],
    { initialEntries: ["/secciones-de-apoyo/5/notas"] },
  );
  return render(<RouterProvider router={router} />);
}

function gradeInput(name) {
  return screen.getByRole("textbox", { name: `Nota de ${name}` });
}

function rowOf(name) {
  return screen.getByRole("rowheader", { name: new RegExp(name) }).closest("tr");
}

function save() {
  fireEvent.click(screen.getByRole("button", { name: "Guardar notas" }));
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("SupportGradesPage (E6-08)", () => {
  it("muestra la hoja de la primera evaluación con el estado de lo que ya ingresó", async () => {
    apiFetch.mockResolvedValueOnce(sheet());

    renderPage();

    expect(await screen.findByRole("heading", { name: "Control 1" })).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(URL);
    expect(screen.getByText("Las notas quedan pendientes hasta que el profesor las apruebe.")).toBeTruthy();
    expect(screen.getByLabelText("Evaluación").value).toBe("1");
    // Pendiente: su nota sigue en el campo para corregirla.
    expect(gradeInput("Ana Pérez").value).toBe("5,5");
    expect(within(rowOf("Ana Pérez")).getByText("Pendiente de validación")).toBeTruthy();
    // Rechazada: destacada, con lo que había ingresado y el campo libre para reingresarla.
    expect(within(rowOf("Bruno Soto")).getByText("Rechazada por el profesor")).toBeTruthy();
    expect(rowOf("Bruno Soto").textContent).toContain("Ingresaste 2,0");
    expect(gradeInput("Bruno Soto").value).toBe("");
    expect(gradeInput("Bruno Soto").disabled).toBe(false);
    expect(screen.getByText("El profesor rechazó 1 nota tuya de «Control 1».")).toBeTruthy();
    // Validada: bloqueada y sin valor.
    expect(within(rowOf("Carla Rojas")).getByText("Validada")).toBeTruthy();
    expect(gradeInput("Carla Rojas").value).toBe("");
    expect(gradeInput("Carla Rojas").disabled).toBe(true);
    expect(rowOf("Diego Lagos").textContent).toContain("sin nota");
    expect(screen.getByRole("link", { name: "Volver a secciones de apoyo" }).getAttribute("href")).toBe(
      "/secciones-de-apoyo",
    );
  });

  it("bloquea la nota pendiente o rechazada que ingresó otra persona, sin mostrar su valor", async () => {
    apiFetch.mockResolvedValueOnce(
      sheet({
        grades: [
          { evaluation: 1, enrollment: 13, locked: true, status: "pending" },
          { evaluation: 1, enrollment: 14, locked: true, status: "rejected" },
        ],
      }),
    );

    renderPage();

    expect(await screen.findByRole("heading", { name: "Control 1" })).toBeTruthy();
    for (const name of ["Carla Rojas", "Diego Lagos"]) {
      expect(within(rowOf(name)).getByText("Ingresada por otra persona")).toBeTruthy();
      expect(gradeInput(name).value).toBe("");
      expect(gradeInput(name).disabled).toBe(true);
    }
    expect(within(rowOf("Diego Lagos")).queryByText("Rechazada por el profesor")).toBeNull();
  });

  it("cambia de evaluación y muestra la hoja de la elegida", async () => {
    apiFetch.mockResolvedValueOnce(sheet());

    renderPage();

    fireEvent.change(await screen.findByLabelText("Evaluación"), { target: { value: "2" } });

    expect(screen.getByRole("heading", { name: "Examen" })).toBeTruthy();
    expect(gradeInput("Ana Pérez").value).toBe("6,0");
    expect(gradeInput("Bruno Soto").value).toBe("");
    expect(gradeInput("Carla Rojas").disabled).toBe(false);
    expect(screen.queryByText(/El profesor rechazó/)).toBeNull();
  });

  it("guarda las notas nuevas o cambiadas como pendientes y recarga la hoja", async () => {
    const recargada = sheet({
      grades: [
        GRADES[0],
        { evaluation: 1, enrollment: 12, locked: false, id: 2, value: "4.0", status: "pending", entered_by: YO },
        GRADES[2],
        { evaluation: 1, enrollment: 14, locked: false, id: 5, value: "6.5", status: "pending", entered_by: YO },
      ],
    });
    apiFetch.mockResolvedValueOnce(sheet()).mockResolvedValueOnce(null).mockResolvedValueOnce(recargada);

    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Bruno Soto" }), { target: { value: "4" } });
    fireEvent.change(gradeInput("Diego Lagos"), { target: { value: "6,5" } });
    save();

    const message = await screen.findByText("Se enviaron 2 notas de «Control 1» al profesor para su validación.");
    expect(apiFetch).toHaveBeenCalledWith(PUT_URL(1), {
      method: "PUT",
      body: {
        grades: [
          { enrollment: 12, value: 4 },
          { enrollment: 14, value: 6.5 },
        ],
      },
    });
    expect(apiFetch).toHaveBeenLastCalledWith(URL);
    expect(within(rowOf("Bruno Soto")).getByText("Pendiente de validación")).toBeTruthy();
    expect(gradeInput("Diego Lagos").value).toBe("6,5");
    expect(screen.queryByText(/El profesor rechazó/)).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(message.closest('[role="status"]')));
  });

  it("valida la escala antes de enviar", async () => {
    apiFetch.mockResolvedValueOnce(sheet());

    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Diego Lagos" }), { target: { value: "0,5" } });
    save();

    expect(await screen.findByText("Revisa 1 nota: no se guardó ninguna.")).toBeTruthy();
    expect(gradeInput("Diego Lagos").getAttribute("aria-invalid")).toBe("true");
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("muestra el error 400 junto al alumno del índice enviado", async () => {
    apiFetch
      .mockResolvedValueOnce(sheet())
      .mockRejectedValueOnce(apiError(400, { grades: { 0: { value: ["La nota debe estar entre 1,0 y 7,0."] } } }));

    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Bruno Soto" }), { target: { value: "4" } });
    fireEvent.change(gradeInput("Diego Lagos"), { target: { value: "5" } });
    save();

    expect(await screen.findByText("La nota debe estar entre 1,0 y 7,0.")).toBeTruthy();
    expect(gradeInput("Bruno Soto").getAttribute("aria-invalid")).toBe("true");
    expect(gradeInput("Diego Lagos").getAttribute("aria-invalid")).toBeNull();
  });

  it("si una nota ya fue validada, muestra el aviso de la API y recarga la hoja con la celda bloqueada", async () => {
    apiFetch
      .mockResolvedValueOnce(sheet())
      .mockRejectedValueOnce(
        apiError(409, { detail: "La nota de Diego Lagos ya fue validada por el profesor y no se puede cambiar." }),
      )
      .mockResolvedValueOnce(sheet({ grades: [...GRADES, { evaluation: 1, enrollment: 14, locked: true, status: "official" }] }));

    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Diego Lagos" }), { target: { value: "5" } });
    save();

    const message = await screen.findByText("La nota de Diego Lagos ya fue validada por el profesor y no se puede cambiar.");
    expect(message.getAttribute("role")).toBe("alert");
    await waitFor(() => expect(gradeInput("Diego Lagos").disabled).toBe(true));
    expect(within(rowOf("Diego Lagos")).getByText("Validada")).toBeTruthy();
  });

  it("si la universidad no usa roles de apoyo, avisa y no deja ingresar notas", async () => {
    apiFetch.mockResolvedValueOnce(sheet({ enabled: false }));

    renderPage();

    expect(await screen.findByText("Tu universidad no usa ayudantes ni correctores para ingresar notas.")).toBeTruthy();
    expect(gradeInput("Ana Pérez").disabled).toBe(true);
    expect(gradeInput("Diego Lagos").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Guardar notas" })).toBeNull();
  });

  it("en una sección desactivada muestra la hoja sin dejar guardar", async () => {
    apiFetch.mockResolvedValueOnce(sheet({ section: { is_active: false } }));

    renderPage();

    expect(await screen.findByText("La sección está desactivada.")).toBeTruthy();
    expect(gradeInput("Diego Lagos").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Guardar notas" })).toBeNull();
  });

  it("avisa cuando la sección no tiene evaluaciones", async () => {
    apiFetch.mockResolvedValueOnce(sheet({ evaluations: [], grades: [] }));

    renderPage();

    expect(await screen.findByText("La sección todavía no tiene evaluaciones.")).toBeTruthy();
    expect(screen.queryByLabelText("Evaluación")).toBeNull();
  });

  it("avisa cuando la sección no tiene alumnos inscritos", async () => {
    apiFetch.mockResolvedValueOnce(sheet({ students: [], grades: [] }));

    renderPage();

    expect(await screen.findByText("Esta sección todavía no tiene alumnos inscritos.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Guardar notas" })).toBeNull();
  });

  it("avisa que la sección no existe cuando no es de apoyo suya", async () => {
    apiFetch.mockRejectedValueOnce(apiError(404, { detail: "La sección no existe." }));

    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reintentar" })).toBeNull();
  });

  it("muestra un error si falla la carga y deja reintentar", async () => {
    apiFetch.mockRejectedValueOnce(apiError(500, null)).mockResolvedValueOnce(sheet());

    renderPage();

    expect(await screen.findByText("No se pudieron cargar las notas.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByRole("heading", { name: "Control 1" })).toBeTruthy();
  });
});

describe("SupportGradesPage: casos de borde", () => {
  it("al enviar una sola nota lo dice en singular, y avisa si la hoja no se pudo recargar", async () => {
    apiFetch.mockResolvedValueOnce(sheet()).mockResolvedValueOnce(null).mockRejectedValueOnce(apiError(500));
    renderPage();
    fireEvent.change(await screen.findByRole("textbox", { name: "Nota de Diego Lagos" }), { target: { value: "6" } });
    save();

    expect(await screen.findByText("Se envió 1 nota de «Control 1» al profesor para su validación.")).toBeTruthy();
    expect(
      await screen.findByText("Las notas se guardaron, pero no se pudo recargar la hoja. Recarga la página para ver su estado."),
    ).toBeTruthy();
    expect(apiFetch).toHaveBeenCalledWith(PUT_URL(1), { method: "PUT", body: { grades: [{ enrollment: 14, value: 6 }] } });
  });

  it("cuenta en plural las notas rechazadas y en singular a un solo alumno", async () => {
    const rejected = [
      { evaluation: 1, enrollment: 11, locked: false, id: 1, value: "2.0", status: "rejected", entered_by: YO },
      { evaluation: 1, enrollment: 12, locked: false, id: 2, value: "2.0", status: "rejected", entered_by: YO },
    ];
    apiFetch.mockResolvedValueOnce(sheet({ grades: rejected }));
    renderPage();

    expect(await screen.findByText("El profesor rechazó 2 notas tuyas de «Control 1».")).toBeTruthy();
    cleanup();

    apiFetch.mockResolvedValueOnce(sheet({ students: [STUDENTS[0]], grades: [] }));
    renderPage();
    expect(await screen.findByText("1 alumno")).toBeTruthy();
  });
});
