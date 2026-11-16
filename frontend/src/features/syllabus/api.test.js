import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import {
  approveStructure,
  approveSyllabus,
  getCurrentStructure,
  getCurrentSyllabus,
  getMyCourses,
  getMySections,
  getReviewableStructures,
  getReviewableSyllabi,
  getStructure,
  getStructureForReview,
  getSyllabus,
  getSyllabusForReview,
  getSyllabusState,
  openStructure,
  openSyllabus,
  rejectStructure,
  rejectSyllabus,
  saveStructure,
  saveSyllabus,
  submitStructure,
  submitSyllabus,
  syllabusFileUrl,
} from "./api";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

afterEach(() => vi.resetAllMocks());

describe("api de la estructura de la sección (E3)", () => {
  it("lee las secciones y las estructuras con GET", async () => {
    await getMySections();
    await getStructure(5);
    await getCurrentStructure(7);
    await getReviewableStructures();

    expect(apiFetch.mock.calls.map(([url]) => url)).toEqual([
      "/api/syllabus/my-sections/",
      "/api/syllabus/structures/5/",
      "/api/syllabus/sections/7/current-structure/",
      "/api/syllabus/structures/",
    ]);
    expect(getStructureForReview).toBe(getStructure);
  });

  it("abre, guarda y envía una estructura", async () => {
    const content = { units: [] };

    await openStructure(7);
    await saveStructure(5, content);
    await submitStructure(5);

    expect(apiFetch.mock.calls).toEqual([
      ["/api/syllabus/sections/7/structures/", { method: "POST" }],
      ["/api/syllabus/structures/5/", { method: "PUT", body: content }],
      ["/api/syllabus/structures/5/submit/", { method: "POST" }],
    ]);
  });

  it("el Admin de Carrera aprueba o rechaza con el motivo", async () => {
    await approveStructure(5);
    await rejectStructure(5, "Falta el cronograma");

    expect(apiFetch.mock.calls).toEqual([
      ["/api/syllabus/structures/5/approve/", { method: "POST" }],
      ["/api/syllabus/structures/5/reject/", { method: "POST", body: { reason: "Falta el cronograma" } }],
    ]);
  });
});

describe("api del syllabus del curso (E3)", () => {
  it("lee los cursos y los syllabus con GET", async () => {
    await getMyCourses();
    await getSyllabus(9);
    await getCurrentSyllabus(2);
    await getReviewableSyllabi();

    expect(apiFetch.mock.calls.map(([url]) => url)).toEqual([
      "/api/syllabus/my-courses/",
      "/api/syllabus/syllabi/9/",
      "/api/syllabus/courses/2/current-syllabus/",
      "/api/syllabus/syllabi/",
    ]);
    expect(getSyllabusForReview).toBe(getSyllabus);
  });

  it("la versión vigente y la propuesta abierta se piden solo si existen", async () => {
    apiFetch.mockImplementation(async (url) => {
      if (url === "/api/syllabus/my-courses/") {
        return [{ id: 2, current_syllabus: { id: 8 }, open_syllabus: { id: 9 } }];
      }
      return { url };
    });

    const state = await getSyllabusState(2);

    expect(state.current.url).toBe("/api/syllabus/courses/2/current-syllabus/");
    expect(state.open.url).toBe("/api/syllabus/syllabi/9/");
  });

  it("sin versión vigente ni propuesta abierta no pide nada más", async () => {
    apiFetch.mockResolvedValueOnce([{ id: 2, current_syllabus: null, open_syllabus: null }]);

    await expect(getSyllabusState(2)).resolves.toEqual({ current: null, open: null });

    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("un curso que el profesor no tiene deja ambos vacíos", async () => {
    apiFetch.mockResolvedValueOnce([]);

    await expect(getSyllabusState(99)).resolves.toEqual({ current: null, open: null });
  });

  it("abre, envía, aprueba y rechaza un syllabus", async () => {
    await openSyllabus(2);
    await submitSyllabus(9);
    await approveSyllabus(9);
    await rejectSyllabus(9, "Sin bibliografía");

    expect(apiFetch.mock.calls).toEqual([
      ["/api/syllabus/courses/2/syllabi/", { method: "POST" }],
      ["/api/syllabus/syllabi/9/submit/", { method: "POST" }],
      ["/api/syllabus/syllabi/9/approve/", { method: "POST" }],
      ["/api/syllabus/syllabi/9/reject/", { method: "POST", body: { reason: "Sin bibliografía" } }],
    ]);
  });

  it("guarda un PDF con el motivo en un formulario multipart", async () => {
    const file = new File(["%PDF-"], "syllabus.pdf");

    await saveSyllabus(9, { file, changeReason: "Nueva bibliografía" });

    const [url, options] = apiFetch.mock.calls[0];
    expect(url).toBe("/api/syllabus/syllabi/9/");
    expect(options.method).toBe("PUT");
    expect(options.body.get("change_reason")).toBe("Nueva bibliografía");
    expect(options.body.get("file")).toBe(file);
    expect(options.body.has("content")).toBe(false);
  });

  it("guarda el texto redactado, sin archivo", async () => {
    await saveSyllabus(9, { content: "# Programa" });

    const { body } = apiFetch.mock.calls[0][1];
    expect(body.get("content")).toBe("# Programa");
    expect(body.get("change_reason")).toBe("");
    expect(body.has("file")).toBe(false);
  });

  it("sin archivo ni texto solo manda el motivo", async () => {
    await saveSyllabus(9, { changeReason: "Solo el motivo" });

    const { body } = apiFetch.mock.calls[0][1];
    expect(body.get("change_reason")).toBe("Solo el motivo");
    expect(body.has("file")).toBe(false);
    expect(body.has("content")).toBe(false);
  });

  it("arma el enlace del PDF con la ruta de la API", () => {
    expect(syllabusFileUrl({ url: "/api/syllabus/syllabi/9/file/" })).toMatch(/\/api\/syllabus\/syllabi\/9\/file\/$/);
  });
});
