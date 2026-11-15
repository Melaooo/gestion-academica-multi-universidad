import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as api from "./api";
import CourseSyllabusPage from "./CourseSyllabusPage";
import { apiError, renderE3, section, session } from "./testUtils";

vi.mock("./api", () => ({
  getSyllabusState: vi.fn(),
  getCurrentSyllabus: vi.fn(),
  openSyllabus: vi.fn(),
  saveSyllabus: vi.fn(),
  submitSyllabus: vi.fn(),
  syllabusFileUrl: (file) => `http://api${file.url}`,
}));

const COURSE = { ...section().course, is_active: true };

function syllabus(fields) {
  return {
    id: 3,
    course: COURSE,
    status: "draft",
    rejection_reason: null,
    file: null,
    change_reason: "",
    updated_at: "2026-10-16T10:05:00-03:00",
    submitted_at: null,
    submitted_by: null,
    reviewed_at: null,
    reviewed_by: null,
    ...fields,
  };
}

const FILE = { name: "Syllabus_ICC4204.pdf", size: 420 * 1024, url: "/api/syllabus/syllabi/3/file/" };
const CURRENT = syllabus({
  id: 1,
  status: "approved",
  file: { name: "Vigente.pdf", size: 2048, url: "/api/syllabus/syllabi/1/file/" },
  reviewed_at: "2026-08-02T09:00:00-03:00",
  reviewed_by: "jefe@prueba.cl",
});

function pdf(name = "Nuevo.pdf", type = "application/pdf", size = 1000) {
  const file = new File(["%PDF-1.4"], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

// El selector de PDF: «Subir PDF del syllabus» o «Reemplazar el PDF del syllabus».
const PICKER = /PDF del syllabus$/;
const NEW_TAB = " (abre en otra pestaña)";

function renderPage() {
  return renderE3([{ path: "/mis-cursos/:sectionId/syllabus", element: <CourseSyllabusPage /> }], "/mis-cursos/7/syllabus");
}

function pick(file) {
  fireEvent.change(screen.getByLabelText(PICKER), { target: { files: [file] } });
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("CourseSyllabusPage: sin propuesta abierta (E3-01, E3-02, E3-12)", () => {
  it("muestra los datos del curso y crea el syllabus como borrador", async () => {
    api.getSyllabusState.mockResolvedValueOnce({ current: null, open: null });
    api.openSyllabus.mockResolvedValue(syllabus());
    api.getSyllabusState.mockResolvedValueOnce({ current: null, open: syllabus() });

    renderPage();

    expect(await screen.findByText("Este curso todavía no tiene syllabus.")).toBeTruthy();
    expect(api.getSyllabusState).toHaveBeenCalledWith(2);
    expect(screen.getByLabelText("Sigla").value).toBe("ICC4204");
    expect(screen.getByLabelText("Curso").value).toBe("Introducción a la Ingeniería de Software");
    expect(screen.getByRole("link", { name: "Ver cronograma" }).getAttribute("href")).toBe("/mis-cursos/7/cronograma");
    fireEvent.click(screen.getByRole("button", { name: "Crear syllabus" }));

    expect(await screen.findByText("Todavía no subes el syllabus. Sube el PDF.")).toBeTruthy();
    expect(api.openSyllabus).toHaveBeenCalledWith(2);
    expect(screen.getByText("Borrador")).toBeTruthy();
    expect(screen.queryByLabelText("Motivo del cambio")).toBeNull();
  });

  it("muestra la versión vigente con su PDF y ofrece proponer un cambio", async () => {
    api.getSyllabusState.mockResolvedValue({ current: CURRENT, open: null });

    renderPage();

    const link = await screen.findByRole("link", { name: `Vigente.pdf${NEW_TAB}` });
    expect(link.getAttribute("href")).toBe("http://api/api/syllabus/syllabi/1/file/");
    // Abre en otra pestaña, y lo avisa en su nombre.
    expect(link.getAttribute("target")).toBe("_blank");
    expect(screen.getByText(/2 KB/)).toBeTruthy();
    expect(screen.getByText(/vigente, aprobado el 02-08-2026/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Proponer cambio" })).toBeTruthy();
  });

  it("muestra el detail si no puede abrir la propuesta (por ejemplo, no dicta el curso)", async () => {
    const detail = "Solo puede cambiar el syllabus quien dicta el curso: hace falta una sección activa en un período activo.";
    api.getSyllabusState.mockResolvedValue({ current: null, open: null });
    api.openSyllabus.mockRejectedValue(apiError(403, { detail }));

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Crear syllabus" }));

    expect(await screen.findByText(detail)).toBeTruthy();
  });
});

describe("CourseSyllabusPage: propuesta abierta (E3-03, E3-06, E3-10, E3-11, E3-12)", () => {
  it("sube el PDF elegido como borrador", async () => {
    api.getSyllabusState.mockResolvedValue({ current: null, open: syllabus() });
    api.saveSyllabus.mockResolvedValue(syllabus({ file: FILE }));

    renderPage();
    await screen.findByText("Todavía no subes el syllabus. Sube el PDF.");
    expect(screen.getByRole("button", { name: "Guardar borrador" }).disabled).toBe(true);
    // El campo se oculta a la vista, no con hidden: así recibe el foco y se usa con el teclado.
    const input = screen.getByLabelText(PICKER);
    expect(input.hidden).toBe(false);
    // Su nombre accesible empieza por el texto visible del botón.
    expect(input.getAttribute("aria-label")).toBe("Subir PDF del syllabus");
    input.focus();
    expect(document.activeElement).toBe(input);
    const file = pdf("Nuevo.pdf", "application/pdf", 1.5 * 1024 * 1024);
    pick(file);
    expect(screen.getByText(/sin guardar/)).toBeTruthy();
    expect(screen.getByText("1,5 MB")).toBeTruthy();
    // El selector pasa a la fila del archivo («Reemplazar») y el foco lo sigue.
    expect(document.activeElement.getAttribute("aria-label")).toBe("Reemplazar el PDF del syllabus");
    fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));

    expect(await screen.findByText("Borrador guardado.")).toBeTruthy();
    expect(api.saveSyllabus).toHaveBeenCalledWith(3, { file, changeReason: "" });
    expect(screen.getByRole("link", { name: `Syllabus_ICC4204.pdf${NEW_TAB}` }).getAttribute("href")).toBe(
      "http://api/api/syllabus/syllabi/3/file/",
    );
  });

  it("no sube archivos que no son PDF o que pesan más de 10 MB", async () => {
    api.getSyllabusState.mockResolvedValue({ current: null, open: syllabus() });

    renderPage();
    await screen.findByText("Todavía no subes el syllabus. Sube el PDF.");
    pick(pdf("notas.docx", "application/msword"));
    expect(screen.getByText("El archivo debe ser un PDF.")).toBeTruthy();
    pick(pdf("grande.pdf", "application/pdf", 11 * 1024 * 1024));
    expect(screen.getByText("El archivo no puede pesar más de 10 MB.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Guardar borrador" }).disabled).toBe(true);
  });

  it("muestra el error del archivo que devuelve la API", async () => {
    api.getSyllabusState.mockResolvedValue({ current: null, open: syllabus() });
    api.saveSyllabus.mockRejectedValue(apiError(400, { file: ["El archivo debe ser un PDF."] }));

    renderPage();
    await screen.findByText("Todavía no subes el syllabus. Sube el PDF.");
    pick(pdf("disfrazado.pdf"));
    fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));

    const message = await screen.findByText("El archivo debe ser un PDF.");
    // El error queda enlazado al selector del archivo.
    const input = screen.getByLabelText(PICKER);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(message.id);
  });

  it("guarda y envía a aprobación tras confirmar", async () => {
    api.getSyllabusState.mockResolvedValue({ current: null, open: syllabus({ file: FILE }) });
    api.saveSyllabus.mockResolvedValue(syllabus({ file: { ...FILE, name: "Nuevo.pdf" } }));
    api.submitSyllabus.mockResolvedValue(
      syllabus({ status: "in_review", file: FILE, submitted_at: "2026-10-17T09:00:00-03:00", submitted_by: "profesor@prueba.cl" }),
    );

    renderPage();
    await screen.findByRole("link", { name: `Syllabus_ICC4204.pdf${NEW_TAB}` });
    pick(pdf());
    fireEvent.click(screen.getByRole("button", { name: "Enviar a aprobación" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, enviar" }));

    expect(await screen.findByText("Syllabus enviado a aprobación.")).toBeTruthy();
    expect(api.saveSyllabus).toHaveBeenCalled();
    expect(api.submitSyllabus).toHaveBeenCalledWith(3);
    expect(screen.getByText("En revisión")).toBeTruthy();
    expect(screen.getByText("Enviado el 17-10-2026 por profesor@prueba.cl")).toBeTruthy();
    expect(screen.queryByLabelText(PICKER)).toBeNull();
  });

  it("envía sin volver a guardar si no cambió nada, y muestra el detail si falta el PDF", async () => {
    api.getSyllabusState.mockResolvedValue({ current: null, open: syllabus() });
    api.submitSyllabus.mockRejectedValue(apiError(409, { detail: "Para enviarla, falta adjuntar el PDF del syllabus." }));

    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Enviar a aprobación" }));
    fireEvent.click(screen.getByRole("button", { name: "Sí, enviar" }));

    expect(await screen.findByText("Para enviarla, falta adjuntar el PDF del syllabus.")).toBeTruthy();
    expect(api.saveSyllabus).not.toHaveBeenCalled();
    await waitFor(() => expect(api.getSyllabusState).toHaveBeenCalledTimes(2));
  });

  it("en un cambio sobre el vigente pide el motivo y lo guarda junto al PDF", async () => {
    api.getSyllabusState.mockResolvedValue({ current: CURRENT, open: syllabus({ file: CURRENT.file }) });
    api.saveSyllabus.mockResolvedValue(syllabus({ file: CURRENT.file, change_reason: "Se agrega una evaluación." }));

    renderPage();
    const reason = await screen.findByLabelText("Motivo del cambio");
    expect(screen.getByText(/Los alumnos la siguen viendo hasta que se apruebe la nueva/)).toBeTruthy();
    // Que es obligatorio para enviarlo se dice en una ayuda visible, no en el placeholder.
    expect(reason.getAttribute("placeholder")).toBeNull();
    expect(document.getElementById(reason.getAttribute("aria-describedby")).textContent).toMatch(/Es obligatorio para enviarlo/);
    fireEvent.change(reason, { target: { value: "Se agrega una evaluación." } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));

    await screen.findByText("Borrador guardado.");
    expect(api.saveSyllabus).toHaveBeenCalledWith(3, { file: null, changeReason: "Se agrega una evaluación." });
  });

  it("destaca el motivo de un syllabus rechazado y deja reemplazarlo", async () => {
    api.getSyllabusState.mockResolvedValue({
      current: null,
      open: syllabus({
        status: "rejected",
        file: FILE,
        rejection_reason: "Falta la bibliografía.",
        reviewed_at: "2026-10-17T09:00:00-03:00",
        reviewed_by: "jefe@prueba.cl",
      }),
    });

    renderPage();

    expect(await screen.findByText("Motivo del rechazo")).toBeTruthy();
    expect(screen.getByText("Falta la bibliografía.")).toBeTruthy();
    expect(screen.getByText("Reemplazar")).toBeTruthy();
  });

  it("en revisión, o con el curso desactivado, queda en solo lectura", async () => {
    api.getSyllabusState.mockResolvedValueOnce({ current: null, open: syllabus({ status: "in_review", file: FILE }) });
    renderPage();
    expect(await screen.findByText(/No se puede cambiar hasta que lo resuelva/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Enviar a aprobación" })).toBeNull();
    cleanup();

    api.getSyllabusState.mockResolvedValueOnce({
      current: null,
      open: syllabus({ file: FILE, course: { ...COURSE, is_active: false } }),
    });
    renderPage();
    expect(await screen.findByText(/El curso está desactivado/)).toBeTruthy();
    expect(screen.queryByLabelText(PICKER)).toBeNull();
  });
});

describe("CourseSyllabusPage: alumno (E3-13)", () => {
  const student = { session: session(["student"], "alumno@prueba.cl") };

  it("muestra solo el syllabus vigente, para verlo o descargarlo, sin quién lo aprobó", async () => {
    api.getCurrentSyllabus.mockResolvedValue({ id: 1, course: COURSE, status: "approved", file: CURRENT.file, reviewed_at: CURRENT.reviewed_at });

    renderE3([{ path: "/mis-cursos/:sectionId/syllabus", element: <CourseSyllabusPage /> }], "/mis-cursos/7/syllabus", student, {
      shell: true,
    });

    const link = await screen.findByRole("link", { name: `Ver PDF${NEW_TAB}` });
    expect(link.getAttribute("href")).toBe("http://api/api/syllabus/syllabi/1/file/");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(api.getCurrentSyllabus).toHaveBeenCalledWith(2);
    expect(screen.getByText(/aprobado el 02-08-2026/)).toBeTruthy();
    // El título lo pone el marco (usePageTitle): «Syllabus» para el alumno, no «Proponer syllabus».
    expect(screen.getByRole("heading", { level: 1, name: "Syllabus" })).toBeTruthy();
    expect(screen.queryByLabelText(PICKER)).toBeNull();
    expect(api.getSyllabusState).not.toHaveBeenCalled();
  });

  it("avisa si el curso todavía no tiene syllabus aprobado", async () => {
    api.getCurrentSyllabus.mockRejectedValue(apiError(404, { detail: "El curso todavía no tiene un syllabus aprobado." }));

    renderE3([{ path: "/mis-cursos/:sectionId/syllabus", element: <CourseSyllabusPage /> }], "/mis-cursos/7/syllabus", student);

    expect(await screen.findByText("El curso todavía no tiene un syllabus aprobado.")).toBeTruthy();
  });

  it("si falla la carga, deja reintentarla", async () => {
    api.getCurrentSyllabus
      .mockRejectedValueOnce(apiError(500, { detail: "Error del servidor." }))
      .mockResolvedValueOnce({ id: 1, course: COURSE, status: "approved", file: CURRENT.file, reviewed_at: CURRENT.reviewed_at });

    renderE3([{ path: "/mis-cursos/:sectionId/syllabus", element: <CourseSyllabusPage /> }], "/mis-cursos/7/syllabus", student);
    expect(await screen.findByText("Error del servidor.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByRole("link", { name: `Ver PDF${NEW_TAB}` })).toBeTruthy();
    expect(api.getCurrentSyllabus).toHaveBeenCalledTimes(2);
  });
});

describe("CourseSyllabusPage: cambios sin guardar", () => {
  function renderWithSchedule() {
    return renderE3(
      [
        { path: "/mis-cursos/:sectionId/syllabus", element: <CourseSyllabusPage /> },
        { path: "/mis-cursos/:sectionId/cronograma", element: <p>Pantalla del cronograma</p> },
      ],
      "/mis-cursos/7/syllabus",
    );
  }

  it("pide confirmación antes de salir con un PDF sin guardar", async () => {
    api.getSyllabusState.mockResolvedValue({ current: null, open: syllabus() });

    renderWithSchedule();
    await screen.findByText("Todavía no subes el syllabus. Sube el PDF.");
    pick(pdf());

    // Cerrar o recargar la pestaña también avisa.
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole("link", { name: "Ver cronograma" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("¿Salir sin guardar?")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Seguir editando" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText(/sin guardar/)).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: "Ver cronograma" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Salir sin guardar" }));
    expect(await screen.findByText("Pantalla del cronograma")).toBeTruthy();
  });

  it("sin cambios sale sin preguntar", async () => {
    api.getSyllabusState.mockResolvedValue({ current: null, open: syllabus({ file: FILE }) });

    renderWithSchedule();
    await screen.findByRole("link", { name: `Syllabus_ICC4204.pdf${NEW_TAB}` });
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
    fireEvent.click(screen.getByRole("link", { name: "Ver cronograma" }));

    expect(await screen.findByText("Pantalla del cronograma")).toBeTruthy();
  });
});

describe("CourseSyllabusPage: syllabus redactado (E3-14)", () => {
  const TEXT = "## Objetivos\n\n- Comprender el proceso de desarrollo.";
  const FORMAT = (name) => screen.getByRole("button", { name });

  it("redacta el syllabus sin subir un archivo y lo guarda como borrador", async () => {
    api.getSyllabusState.mockResolvedValue({ current: null, open: syllabus() });
    api.saveSyllabus.mockResolvedValue(syllabus({ content: TEXT }));

    renderPage();
    await screen.findByText("Todavía no subes el syllabus. Sube el PDF.");
    expect(FORMAT("Subir PDF").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(FORMAT("Redactar en la plataforma"));
    expect(screen.queryByLabelText(PICKER)).toBeNull();
    fireEvent.change(screen.getByLabelText("Contenido del syllabus"), { target: { value: TEXT } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));

    expect(await screen.findByText("Borrador guardado.")).toBeTruthy();
    expect(api.saveSyllabus).toHaveBeenCalledWith(3, { content: TEXT, changeReason: "" });
    expect(screen.getByLabelText("Contenido del syllabus").value).toBe(TEXT);
    expect(screen.getByRole("button", { name: "Guardar borrador" }).disabled).toBe(true);
  });

  it("al volver, el borrador redactado está disponible y se puede seguir editando", async () => {
    api.getSyllabusState.mockResolvedValue({ current: null, open: syllabus({ content: TEXT }) });
    api.saveSyllabus.mockResolvedValue(syllabus({ content: `${TEXT}\n- Trabajar en equipo.` }));

    renderPage();

    const editor = await screen.findByLabelText("Contenido del syllabus");
    expect(FORMAT("Redactar en la plataforma").getAttribute("aria-pressed")).toBe("true");
    expect(editor.value).toBe(TEXT);
    fireEvent.click(screen.getByRole("tab", { name: "Vista previa" }));
    expect(screen.getByRole("heading", { level: 2, name: "Objetivos" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Escribir" }));
    fireEvent.change(screen.getByLabelText("Contenido del syllabus"), { target: { value: `${TEXT}\n- Trabajar en equipo.` } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));

    await screen.findByText("Borrador guardado.");
    expect(api.saveSyllabus).toHaveBeenCalledWith(3, { content: `${TEXT}\n- Trabajar en equipo.`, changeReason: "" });
  });

  it("avisa antes de guardar que el texto reemplazará al PDF de la propuesta", async () => {
    api.getSyllabusState.mockResolvedValue({ current: null, open: syllabus({ file: FILE }) });

    renderPage();
    await screen.findByRole("link", { name: `Syllabus_ICC4204.pdf${NEW_TAB}` });
    fireEvent.click(FORMAT("Redactar en la plataforma"));
    expect(screen.queryByText(/reemplazará al PDF/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Contenido del syllabus"), { target: { value: TEXT } });

    expect(screen.getByText(/el texto redactado reemplazará al PDF de la propuesta \(Syllabus_ICC4204\.pdf\)/)).toBeTruthy();
  });

  it("avisa antes de guardar que el PDF reemplazará al texto redactado", async () => {
    api.getSyllabusState.mockResolvedValue({ current: null, open: syllabus({ content: TEXT }) });
    const file = pdf();
    api.saveSyllabus.mockResolvedValue(syllabus({ file: FILE }));

    renderPage();
    await screen.findByLabelText("Contenido del syllabus");
    fireEvent.click(FORMAT("Subir PDF"));
    pick(file);

    expect(screen.getByText(/el PDF reemplazará al texto redactado de la propuesta/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));
    await screen.findByText("Borrador guardado.");
    expect(api.saveSyllabus).toHaveBeenCalledWith(3, { file, changeReason: "" });
  });

  it("muestra el error de la API junto al texto", async () => {
    api.getSyllabusState.mockResolvedValue({ current: null, open: syllabus({ content: TEXT }) });
    api.saveSyllabus.mockRejectedValue(
      apiError(400, { content: ["El syllabus redactado no puede tener más de 50.000 caracteres."] }),
    );

    renderPage();
    fireEvent.change(await screen.findByLabelText("Contenido del syllabus"), { target: { value: `${TEXT} más` } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));

    expect((await screen.findByRole("alert")).textContent).toBe("El syllabus redactado no puede tener más de 50.000 caracteres.");
  });

  it("envía a aprobación un syllabus redactado", async () => {
    api.getSyllabusState.mockResolvedValue({ current: null, open: syllabus({ content: TEXT }) });
    api.submitSyllabus.mockResolvedValue(syllabus({ content: TEXT, status: "in_review", submitted_at: "2026-10-17T09:00:00-03:00", submitted_by: "profesor@prueba.cl" }));

    renderPage();
    await screen.findByLabelText("Contenido del syllabus");
    fireEvent.click(screen.getByRole("button", { name: "Enviar a aprobación" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sí, enviar" }));

    expect(await screen.findByText("Syllabus enviado a aprobación.")).toBeTruthy();
    expect(api.saveSyllabus).not.toHaveBeenCalled();
    expect(api.submitSyllabus).toHaveBeenCalledWith(3);
    // En revisión ya no se edita: se ve el texto con «Descargar PDF».
    expect(screen.queryByLabelText("Contenido del syllabus")).toBeNull();
    expect(screen.queryByRole("button", { name: "Redactar en la plataforma" })).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Objetivos" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Descargar PDF" })).toBeTruthy();
  });

  it("un cambio sobre un syllabus vigente redactado parte con su texto y lo muestra como vigente", async () => {
    const current = { ...CURRENT, file: null, content: TEXT };
    api.getSyllabusState.mockResolvedValue({ current, open: syllabus({ content: TEXT }) });

    renderPage();

    expect((await screen.findByLabelText("Contenido del syllabus")).value).toBe(TEXT);
    expect(screen.getByText(/Versión vigente: texto redactado, aprobado el 02-08-2026/)).toBeTruthy();
  });

  it("sin propuesta abierta, muestra el texto vigente con «Descargar PDF»", async () => {
    api.getSyllabusState.mockResolvedValue({ current: { ...CURRENT, file: null, content: TEXT }, open: null });

    renderPage();

    expect(await screen.findByText("Texto redactado · vigente, aprobado el 02-08-2026")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Objetivos" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Descargar PDF" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Proponer cambio" })).toBeTruthy();
  });

  it("el alumno ve el texto vigente y lo descarga como PDF", async () => {
    api.getCurrentSyllabus.mockResolvedValue({ id: 1, course: COURSE, status: "approved", file: null, content: TEXT, reviewed_at: CURRENT.reviewed_at });
    const print = vi.spyOn(window, "print").mockImplementation(() => {});

    renderE3([{ path: "/mis-cursos/:sectionId/syllabus", element: <CourseSyllabusPage /> }], "/mis-cursos/7/syllabus", {
      session: session(["student"], "alumno@prueba.cl"),
    });

    expect(await screen.findByText("Texto redactado · aprobado el 02-08-2026")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Objetivos" })).toBeTruthy();
    expect(screen.queryByLabelText("Contenido del syllabus")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }));
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });
});
