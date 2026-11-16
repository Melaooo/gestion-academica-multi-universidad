import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import AppShell from "../../components/AppShell";
import { installDialogMock } from "../academics/testUtils";
import * as api from "./api";
import { TYPE_NOT_ALLOWED } from "./files";
import MaterialPage from "./MaterialPage";

vi.mock("./api", () => ({
  getSectionMaterials: vi.fn(),
  uploadMaterial: vi.fn(),
  replaceMaterial: vi.fn(),
  deleteMaterial: vi.fn(),
  materialFileUrl: (material) => `http://api${material.url}`,
}));

installDialogMock();

const SECTION = {
  id: 7,
  number: 2,
  course: { id: 2, code: "ICC4204", name: "Introducción a la Ingeniería de Software" },
  period: { id: 3, code: "2026-20" },
};

const PROFESSOR = { id: 9, email: "profesor@prueba.cl", full_name: "Ana Rojas" };

function material(fields) {
  return {
    id: 1,
    name: "guia.pdf",
    content_type: "application/pdf",
    size: 178 * 1024,
    uploaded_by: PROFESSOR,
    created_at: "2026-10-26T15:02:11.123456-03:00",
    replaced_by: null,
    replaced_at: null,
    url: "/api/materials/1/file/",
    ...fields,
  };
}

function state(fields) {
  return { section: SECTION, viewer: "staff", can_upload: true, materials: [], ...fields };
}

// Un material como lo ve el alumno: la API no le manda quién lo subió ni quién lo reemplazó.
function studentMaterial(fields) {
  const { uploaded_by: _uploadedBy, replaced_by: _replacedBy, ...rest } = material(fields);
  return rest;
}

function apiError(status, data) {
  return Object.assign(new Error(String(status)), { status, data });
}

function upload(name, size = 1000) {
  const file = new File(["contenido"], name);
  Object.defineProperty(file, "size", { value: size });
  return file;
}

// Una promesa que se resuelve desde la prueba, para ver la cola mientras un archivo se sube.
function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

// La pantalla con el contexto que le da App (la sesión). Con `shell` va dentro del marco real,
// para probar el breadcrumb. `university` es la de la sesión, con `uses_support_roles`.
function renderPage({ from, shell = false, university } = {}) {
  const path = { support: "/secciones-de-apoyo/7/material", history: "/mi-historial/7/material" }[from] ?? "/mis-cursos/7/material";
  const roles = from === "history" ? ["student"] : ["professor"];
  const email = from === "history" ? "alumno@prueba.cl" : "profesor@prueba.cl";
  const session = { authenticated: true, user: { email, roles, university } };
  const outlet = <Outlet context={{ session }} />;
  const router = createMemoryRouter(
    [
      {
        element: shell ? <AppShell session={session}>{outlet}</AppShell> : outlet,
        children: [
          { path: "/mis-cursos/:sectionId/material", element: <MaterialPage /> },
          { path: "/secciones-de-apoyo/:sectionId/material", element: <MaterialPage from="support" /> },
          { path: "/mi-historial/:sectionId/material", element: <MaterialPage from="history" /> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return render(<RouterProvider router={router} />);
}

function pick(...files) {
  fireEvent.change(screen.getByLabelText("Subir archivos de material"), { target: { files } });
}

function queueItem(name) {
  const list = screen.getByRole("list", { name: "Archivos elegidos" });
  return within(list).getByText(name).closest("li");
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("MaterialPage: consultar el material publicado (E4-02)", () => {
  it("muestra los datos de la sección y su material con la información de publicación", async () => {
    api.getSectionMaterials.mockResolvedValue(state({ materials: [material()] }));

    renderPage();

    const link = await screen.findByRole("link", { name: "guia.pdf (abre en otra pestaña)" });
    expect(api.getSectionMaterials).toHaveBeenCalledWith("7");
    expect(link.getAttribute("href")).toBe("http://api/api/materials/1/file/");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(screen.getByLabelText("Sigla").value).toBe("ICC4204");
    expect(screen.getByLabelText("Curso").value).toBe("Introducción a la Ingeniería de Software");
    expect(screen.getByLabelText("Período").value).toBe("2026-20");
    expect(screen.getByLabelText("Sección").value).toBe("2");
    const row = link.closest("tr");
    expect(within(row).getByText("PDF")).toBeTruthy();
    expect(within(row).getByText("178 KB")).toBeTruthy();
    expect(within(row).getByText("Ana Rojas")).toBeTruthy();
    expect(within(row).getByText("26-10-2026, 15:02")).toBeTruthy();
    expect(screen.getByText("1 archivo")).toBeTruthy();
  });

  it("descarga sin abrir otra pestaña lo que no es PDF ni imagen", async () => {
    api.getSectionMaterials.mockResolvedValue(
      state({
        materials: [
          material({ id: 2, name: "clase.pptx", content_type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", url: "/api/materials/2/file/" }),
        ],
      }),
    );

    renderPage();

    const link = await screen.findByRole("link", { name: "clase.pptx (descarga el archivo)" });
    expect(link.getAttribute("target")).toBeNull();
    expect(within(link.closest("tr")).getByText("PowerPoint")).toBeTruthy();
  });

  it("avisa cuando la sección no tiene material", async () => {
    api.getSectionMaterials.mockResolvedValue(state());

    renderPage();

    expect(await screen.findByText("Todavía no hay material publicado en esta sección.")).toBeTruthy();
    expect(screen.getByText("0 archivos")).toBeTruthy();
  });

  it("en una sección que ya no recibe material solo deja consultar", async () => {
    api.getSectionMaterials.mockResolvedValue(state({ can_upload: false, materials: [material()] }));

    renderPage();

    expect(await screen.findByText(/Esta sección ya no recibe material nuevo/)).toBeTruthy();
    expect(screen.queryByLabelText("Subir archivos de material")).toBeNull();
    expect(screen.getByRole("link", { name: /guia\.pdf/ })).toBeTruthy();
  });

  it("dice que la sección no existe si la API responde 404", async () => {
    api.getSectionMaterials.mockRejectedValue(apiError(404, { detail: "La sección no existe." }));

    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
  });

  it("muestra el error y reintenta", async () => {
    api.getSectionMaterials.mockRejectedValueOnce(apiError(500, null)).mockResolvedValueOnce(state());

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Todavía no hay material publicado en esta sección.")).toBeTruthy();
    expect(api.getSectionMaterials).toHaveBeenCalledTimes(2);
  });

  it("el profesor vuelve al curso desde el breadcrumb", async () => {
    api.getSectionMaterials.mockResolvedValue(state());

    renderPage({ shell: true });

    // El código del curso llega con la sección, después del primer render.
    const breadcrumb = await screen.findByRole("navigation", { name: "Ubicación" });
    expect((await within(breadcrumb).findByRole("link", { name: "ICC4204" })).getAttribute("href")).toBe("/mis-cursos/7");
    expect(screen.getByRole("heading", { level: 1, name: "Material" })).toBeTruthy();
  });

  it("el ayudante vuelve a sus secciones de apoyo desde el breadcrumb", async () => {
    api.getSectionMaterials.mockResolvedValue(state());

    renderPage({ from: "support", shell: true });

    const breadcrumb = await screen.findByRole("navigation", { name: "Ubicación" });
    expect((await within(breadcrumb).findByRole("link", { name: "Secciones de apoyo" })).getAttribute("href")).toBe("/secciones-de-apoyo");
    expect(within(breadcrumb).queryByRole("link", { name: "Mis cursos" })).toBeNull();
  });

  it("el alumno abre el material de una sección anterior desde el historial y vuelve a él desde el breadcrumb (E9-04)", async () => {
    api.getSectionMaterials.mockResolvedValue(
      state({ viewer: "student", can_upload: false, materials: [studentMaterial()] }),
    );

    renderPage({ from: "history", shell: true });

    expect(api.getSectionMaterials).toHaveBeenCalledWith("7");
    const breadcrumb = await screen.findByRole("navigation", { name: "Ubicación" });
    expect((await within(breadcrumb).findByRole("link", { name: "Historial académico" })).getAttribute("href")).toBe("/mi-historial");
    expect(within(breadcrumb).queryByRole("link", { name: "Mis cursos" })).toBeNull();
    // Solo lectura: se descarga (E9-05), no se sube ni se reemplaza.
    expect((await screen.findByRole("link", { name: /guia\.pdf/ })).getAttribute("href")).toMatch(/\/api\/materials\/1\/file\/$/);
    expect(screen.queryByLabelText("Subir archivos de material")).toBeNull();
  });

  it("si la sección anterior no tiene material, el alumno lo ve como un mensaje (E9-04)", async () => {
    api.getSectionMaterials.mockResolvedValue(state({ viewer: "student", can_upload: false, materials: [] }));

    renderPage({ from: "history" });

    expect(await screen.findByText("Todavía no hay material publicado en esta sección.")).toBeTruthy();
  });

  it("si el alumno ya no está inscrito en la sección, la API responde 404 y no hay material (E9-04)", async () => {
    api.getSectionMaterials.mockRejectedValue(apiError(404, { detail: "La sección no existe." }));

    renderPage({ from: "history" });

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
  });
});

describe("MaterialPage: subir material (E4-01)", () => {
  it("sube los archivos de a uno, en orden, y al terminar vuelve a pedir la lista", async () => {
    const first = deferred();
    api.getSectionMaterials
      .mockResolvedValueOnce(state())
      .mockResolvedValueOnce(
        state({ materials: [material({ id: 2, name: "datos.csv", content_type: "text/csv" }), material()] }),
      );
    api.uploadMaterial.mockReturnValueOnce(first.promise).mockResolvedValueOnce(material({ id: 2, name: "datos.csv" }));
    renderPage();
    await screen.findByText("Todavía no hay material publicado en esta sección.");

    const guia = upload("guia.pdf");
    const datos = upload("datos.csv");
    pick(guia, datos);

    // Mientras sube el primero, el segundo espera y no se puede elegir otra vez.
    expect(within(queueItem("guia.pdf")).getByText("Subiendo")).toBeTruthy();
    expect(within(queueItem("datos.csv")).getByText("En espera")).toBeTruthy();
    expect(screen.getByLabelText("Subir archivos de material").disabled).toBe(true);
    expect(api.uploadMaterial).toHaveBeenCalledTimes(1);
    expect(api.uploadMaterial).toHaveBeenCalledWith("7", guia);

    first.resolve(material());

    expect(await screen.findByText("Se subieron los 2 archivos.")).toBeTruthy();
    expect(api.uploadMaterial).toHaveBeenLastCalledWith("7", datos);
    expect(within(queueItem("guia.pdf")).getByText("Subido")).toBeTruthy();
    expect(within(queueItem("datos.csv")).getByText("Subido")).toBeTruthy();
    expect(api.getSectionMaterials).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("link", { name: /datos\.csv/ })).toBeTruthy();
    expect(screen.getByLabelText("Subir archivos de material").disabled).toBe(false);
  });

  it("avisa con qué nombre quedó un archivo repetido", async () => {
    api.getSectionMaterials.mockResolvedValue(state({ materials: [material()] }));
    api.uploadMaterial.mockResolvedValue(material({ id: 2, name: "guia-1.pdf" }));
    renderPage();
    await screen.findByRole("link", { name: /guia\.pdf/ });

    pick(upload("guia.pdf"));

    expect(await screen.findByText("Se subió el archivo.")).toBeTruthy();
    expect(within(queueItem("guia.pdf")).getByText("quedó como guia-1.pdf")).toBeTruthy();
  });

  it("no envía lo que tiene otra extensión o pesa más de 10 MB, y sigue con el resto", async () => {
    api.getSectionMaterials.mockResolvedValue(state());
    api.uploadMaterial.mockResolvedValue(material());
    renderPage();
    await screen.findByText("Todavía no hay material publicado en esta sección.");

    const guia = upload("guia.pdf");
    pick(upload("notas.txt"), upload("grande.pdf", 10 * 1024 * 1024 + 1), guia);

    expect(await screen.findByText("Se subió 1 de 3 archivos. Los que no se subieron hay que volver a elegirlos.")).toBeTruthy();
    expect(api.uploadMaterial).toHaveBeenCalledTimes(1);
    expect(api.uploadMaterial).toHaveBeenCalledWith("7", guia);
    expect(within(queueItem("notas.txt")).getByText(TYPE_NOT_ALLOWED)).toBeTruthy();
    expect(within(queueItem("grande.pdf")).getByText("El archivo no puede pesar más de 10 MB.")).toBeTruthy();
  });

  it("muestra por qué la API no guardó cada archivo", async () => {
    api.getSectionMaterials.mockResolvedValue(state());
    api.uploadMaterial
      .mockRejectedValueOnce(apiError(400, { file: ["El contenido no corresponde a un archivo .pdf."] }))
      .mockRejectedValueOnce(apiError(409, { detail: "La sección está desactivada." }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    renderPage();
    await screen.findByText("Todavía no hay material publicado en esta sección.");

    pick(upload("falso.pdf"), upload("guia.pdf"), upload("datos.csv"));

    expect(await screen.findByText("Se subieron 0 de 3 archivos. Los que no se subieron hay que volver a elegirlos.")).toBeTruthy();
    expect(within(queueItem("falso.pdf")).getByText("El contenido no corresponde a un archivo .pdf.")).toBeTruthy();
    expect(within(queueItem("guia.pdf")).getByText("La sección está desactivada.")).toBeTruthy();
    expect(within(queueItem("datos.csv")).getByText("No se pudo subir el archivo.")).toBeTruthy();
    for (const name of ["falso.pdf", "guia.pdf", "datos.csv"]) {
      expect(within(queueItem(name)).getByText("No subido")).toBeTruthy();
    }
  });

  it("si la lista no se puede actualizar, lo avisa sin perder la que había", async () => {
    api.getSectionMaterials.mockResolvedValueOnce(state({ materials: [material()] })).mockRejectedValueOnce(apiError(500, null));
    api.uploadMaterial.mockResolvedValue(material({ id: 2, name: "datos.csv" }));
    renderPage();
    await screen.findByRole("link", { name: /guia\.pdf/ });

    pick(upload("datos.csv"));

    expect(await screen.findByText("No se pudo actualizar la lista de material.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /guia\.pdf/ })).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText("Subir archivos de material").disabled).toBe(false));
  });

  it("acepta en el selector solo las extensiones del backend", async () => {
    api.getSectionMaterials.mockResolvedValue(state());

    renderPage();

    const input = await screen.findByLabelText("Subir archivos de material");
    expect(input.multiple).toBe(true);
    expect(input.getAttribute("accept")).toBe(".pdf,.docx,.pptx,.xlsx,.csv,.png,.jpg,.jpeg,.webp,.zip");
  });
});

describe("MaterialPage: reemplazar material (E4-03)", () => {
  const ASSISTANT = { id: 11, email: "ayudante@prueba.cl", full_name: "Camila Fuentes" };

  function pickReplacement(name, file) {
    fireEvent.change(screen.getByLabelText(`Reemplazar ${name}`), { target: { files: [file] } });
  }

  it("muestra quién reemplazó el archivo y cuándo, bajo la fecha de publicación", async () => {
    api.getSectionMaterials.mockResolvedValue(
      state({ materials: [material({ replaced_by: ASSISTANT, replaced_at: "2026-10-27T09:30:00-03:00" })] }),
    );

    renderPage();

    const link = await screen.findByRole("link", { name: /guia\.pdf/ });
    const row = link.closest("tr");
    expect(within(row).getByText("Ana Rojas")).toBeTruthy();
    expect(within(row).getByText("Reemplazado el 27-10-2026, 09:30 por Camila Fuentes")).toBeTruthy();
  });

  it("reemplaza el archivo, avisa el nombre nuevo y vuelve a pedir la lista", async () => {
    api.getSectionMaterials
      .mockResolvedValueOnce(state({ materials: [material()] }))
      .mockResolvedValueOnce(state({ materials: [material({ name: "guia-v2.pdf", replaced_by: PROFESSOR, replaced_at: "2026-10-27T09:30:00-03:00" })] }));
    api.replaceMaterial.mockResolvedValue(material({ name: "guia-v2.pdf" }));
    renderPage();
    await screen.findByRole("link", { name: /guia\.pdf/ });

    const file = upload("guia-v2.pdf");
    pickReplacement("guia.pdf", file);

    expect(await screen.findByText("Se reemplazó guia.pdf; ahora se llama guia-v2.pdf.")).toBeTruthy();
    expect(api.replaceMaterial).toHaveBeenCalledWith(1, file);
    expect(api.getSectionMaterials).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("link", { name: /guia-v2\.pdf/ })).toBeTruthy();
  });

  it("con el mismo nombre avisa solo que se reemplazó", async () => {
    api.getSectionMaterials.mockResolvedValue(state({ materials: [material()] }));
    api.replaceMaterial.mockResolvedValue(material());
    renderPage();
    await screen.findByRole("link", { name: /guia\.pdf/ });

    pickReplacement("guia.pdf", upload("guia.pdf"));

    expect(await screen.findByText("Se reemplazó guia.pdf.")).toBeTruthy();
  });

  it("no envía un archivo de otro tipo o de más de 10 MB", async () => {
    api.getSectionMaterials.mockResolvedValue(state({ materials: [material()] }));
    renderPage();
    await screen.findByRole("link", { name: /guia\.pdf/ });

    pickReplacement("guia.pdf", upload("notas.txt"));

    expect(screen.getByText(`No se reemplazó guia.pdf: ${TYPE_NOT_ALLOWED}`)).toBeTruthy();
    expect(api.replaceMaterial).not.toHaveBeenCalled();
  });

  it("muestra por qué la API no lo reemplazó", async () => {
    api.getSectionMaterials.mockResolvedValue(state({ materials: [material()] }));
    api.replaceMaterial.mockRejectedValue(apiError(400, { file: ["El contenido no corresponde a un archivo .pdf."] }));
    renderPage();
    await screen.findByRole("link", { name: /guia\.pdf/ });

    pickReplacement("guia.pdf", upload("falso.pdf"));

    expect(await screen.findByText("No se reemplazó guia.pdf: El contenido no corresponde a un archivo .pdf.")).toBeTruthy();
  });
});

describe("MaterialPage: eliminar material (E4-04)", () => {
  async function renderWithMaterials() {
    api.getSectionMaterials.mockResolvedValueOnce(
      state({ materials: [material(), material({ id: 2, name: "clase.pdf", url: "/api/materials/2/file/" })] }),
    );
    renderPage();
    await screen.findByRole("link", { name: /guia\.pdf/ });
  }

  it("pide confirmación nombrando el archivo, lo elimina y vuelve a pedir la lista", async () => {
    await renderWithMaterials();
    api.deleteMaterial.mockResolvedValue(null);
    api.getSectionMaterials.mockResolvedValueOnce(
      state({ materials: [material({ id: 2, name: "clase.pdf", url: "/api/materials/2/file/" })] }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Eliminar guia.pdf" }));
    const dialog = screen.getByRole("dialog", { name: "¿Eliminar guia.pdf?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Sí, eliminar" }));

    expect(await screen.findByText("Se eliminó guia.pdf.")).toBeTruthy();
    expect(api.deleteMaterial).toHaveBeenCalledWith(1);
    expect(screen.queryByRole("link", { name: /guia\.pdf/ })).toBeNull();
    expect(screen.getByRole("link", { name: /clase\.pdf/ })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("cancelar no elimina nada", async () => {
    await renderWithMaterials();

    fireEvent.click(screen.getByRole("button", { name: "Eliminar guia.pdf" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancelar" }));

    expect(api.deleteMaterial).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("después de eliminar, el foco pasa al aviso y no se pierde con la fila", async () => {
    await renderWithMaterials();
    api.deleteMaterial.mockResolvedValue(null);
    api.getSectionMaterials.mockResolvedValueOnce(
      state({ materials: [material({ id: 2, name: "clase.pdf", url: "/api/materials/2/file/" })] }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Eliminar guia.pdf" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sí, eliminar" }));

    const notice = (await screen.findByText("Se eliminó guia.pdf.")).closest(".sga-notice");
    await waitFor(() => expect(document.activeElement).toBe(notice));
  });

  it("mientras elimina y recarga la lista, no deja empezar otra operación", async () => {
    await renderWithMaterials();
    let finishDelete;
    api.deleteMaterial.mockReturnValue(new Promise((resolve) => (finishDelete = resolve)));

    fireEvent.click(screen.getByRole("button", { name: "Eliminar guia.pdf" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sí, eliminar" }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Eliminar clase.pdf", hidden: true }).disabled).toBe(true));
    expect(screen.getByLabelText("Reemplazar clase.pdf").disabled).toBe(true);
    expect(screen.getByLabelText("Subir archivos de material").disabled).toBe(true);
    api.getSectionMaterials.mockResolvedValueOnce(
      state({ materials: [material({ id: 2, name: "clase.pdf", url: "/api/materials/2/file/" })] }),
    );
    finishDelete(null);
    await screen.findByText("Se eliminó guia.pdf.");
  });

  it("si ya no existe o la sección dejó de recibir cambios, cierra el diálogo, avisa y actualiza la lista", async () => {
    for (const [status, detail] of [
      [404, "El material no existe."],
      [409, "La sección está desactivada."],
    ]) {
      await renderWithMaterials();
      api.deleteMaterial.mockRejectedValueOnce(apiError(status, { detail }));
      api.getSectionMaterials.mockResolvedValueOnce(state({ can_upload: false, materials: [] }));

      fireEvent.click(screen.getByRole("button", { name: "Eliminar guia.pdf" }));
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sí, eliminar" }));

      expect(await screen.findByText(`No se eliminó guia.pdf: ${detail}`)).toBeTruthy();
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(api.getSectionMaterials).toHaveBeenCalledTimes(2);
      cleanup();
      vi.resetAllMocks();
    }
  });

  it("ante otro error deja el diálogo abierto con el motivo, para reintentar", async () => {
    await renderWithMaterials();
    api.deleteMaterial.mockRejectedValue(new TypeError("Failed to fetch"));

    fireEvent.click(screen.getByRole("button", { name: "Eliminar guia.pdf" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sí, eliminar" }));

    expect(await within(screen.getByRole("dialog")).findByText("No se pudo eliminar el material.")).toBeTruthy();
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Sí, eliminar" })).toBeTruthy();
  });

  it("al ayudante de una universidad sin roles de apoyo le explica por qué solo puede consultar", async () => {
    api.getSectionMaterials.mockResolvedValue(state({ can_upload: false, materials: [material()] }));

    renderPage({ from: "support", university: { id: 1, name: "Universidad de Prueba", uses_support_roles: false } });

    expect(await screen.findByText(/Esta universidad no usa ayudantes ni correctores/)).toBeTruthy();
    expect(screen.queryByLabelText("Subir archivos de material")).toBeNull();
    expect(screen.queryByRole("button", { name: "Eliminar guia.pdf" })).toBeNull();
  });

  it("en una sección que ya no recibe cambios no ofrece reemplazar ni eliminar", async () => {
    api.getSectionMaterials.mockResolvedValue(state({ can_upload: false, materials: [material()] }));

    renderPage();

    await screen.findByRole("link", { name: /guia\.pdf/ });
    expect(screen.queryByRole("button", { name: "Eliminar guia.pdf" })).toBeNull();
    expect(screen.queryByLabelText("Reemplazar guia.pdf")).toBeNull();
  });
});

describe("MaterialPage: el alumno ve y descarga el material (E4-05 y E4-06)", () => {
  function studentState(fields) {
    return state({ viewer: "student", can_upload: false, ...fields });
  }

  it("ve el material de su sección para abrirlo o descargarlo, sin quién lo subió", async () => {
    api.getSectionMaterials.mockResolvedValue(
      studentState({
        materials: [
          studentMaterial(),
          studentMaterial({ id: 2, name: "clase.pptx", content_type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", url: "/api/materials/2/file/" }),
        ],
      }),
    );

    renderPage();

    const pdf = await screen.findByRole("link", { name: "guia.pdf (abre en otra pestaña)" });
    expect(pdf.getAttribute("href")).toBe("http://api/api/materials/1/file/");
    expect(screen.getByRole("link", { name: "clase.pptx (descarga el archivo)" }).getAttribute("target")).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Subido por" })).toBeNull();
    expect(screen.queryByText("Ana Rojas")).toBeNull();
  });

  it("no tiene acciones ni el aviso de que la sección ya no recibe material", async () => {
    api.getSectionMaterials.mockResolvedValue(studentState({ materials: [studentMaterial()] }));

    renderPage();

    await screen.findByRole("link", { name: /guia\.pdf/ });
    expect(screen.queryByLabelText("Subir archivos de material")).toBeNull();
    expect(screen.queryByLabelText("Reemplazar guia.pdf")).toBeNull();
    expect(screen.queryByRole("button", { name: "Eliminar guia.pdf" })).toBeNull();
    expect(screen.queryByText(/ya no recibe material nuevo/)).toBeNull();
  });

  it("ve cuándo se actualizó un archivo reemplazado, sin quién lo hizo", async () => {
    api.getSectionMaterials.mockResolvedValue(
      studentState({ materials: [studentMaterial({ name: "guia-v2.pdf", replaced_at: "2026-10-27T09:30:00-03:00" })] }),
    );

    renderPage();

    const row = (await screen.findByRole("link", { name: /guia-v2\.pdf/ })).closest("tr");
    expect(within(row).getByText("Actualizado el 27-10-2026, 09:30")).toBeTruthy();
    expect(within(row).queryByText(/Reemplazado el/)).toBeNull();
  });

  it("avisa cuando la sección no tiene material", async () => {
    api.getSectionMaterials.mockResolvedValue(studentState());

    renderPage();

    expect(await screen.findByText("Todavía no hay material publicado en esta sección.")).toBeTruthy();
  });
});

describe("MaterialPage: casos de borde", () => {
  it("quien subió un archivo sin tener nombre aparece con su correo, y un tipo sin nombre conocido, tal cual", async () => {
    const sinNombre = { id: 12, email: "sin.nombre@prueba.cl", full_name: "" };
    api.getSectionMaterials.mockResolvedValue(state({ materials: [material({ uploaded_by: sinNombre, content_type: "application/x-desconocido" })] }));

    renderPage();

    expect(await screen.findByText("sin.nombre@prueba.cl")).toBeTruthy();
    expect(screen.getByText("application/x-desconocido")).toBeTruthy();
  });

  it("cerrar el selector sin elegir archivos no sube ni reemplaza nada", async () => {
    api.getSectionMaterials.mockResolvedValue(state({ materials: [material()] }));
    renderPage();
    await screen.findByRole("link", { name: /guia\.pdf/ });

    pick();
    fireEvent.change(screen.getByLabelText("Reemplazar guia.pdf"), { target: { files: [] } });

    expect(screen.queryByRole("list", { name: "Archivos elegidos" })).toBeNull();
    expect(api.uploadMaterial).not.toHaveBeenCalled();
    expect(api.replaceMaterial).not.toHaveBeenCalled();
  });

  it("si el material ya no se puede eliminar y la API no dice por qué, lo avisa igual", async () => {
    api.getSectionMaterials.mockResolvedValue(state({ materials: [material()] }));
    api.deleteMaterial.mockRejectedValue(apiError(409));
    renderPage();
    await screen.findByRole("link", { name: /guia\.pdf/ });

    fireEvent.click(screen.getByRole("button", { name: "Eliminar guia.pdf" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sí, eliminar" }));

    expect(await screen.findByText("No se eliminó guia.pdf: ya no se puede eliminar.")).toBeTruthy();
  });

  it("una sección que no existe, sin detalle de la API, lo dice igual", async () => {
    api.getSectionMaterials.mockRejectedValue(apiError(404));

    renderPage();

    expect(await screen.findByText("La sección no existe.")).toBeTruthy();
  });
});
