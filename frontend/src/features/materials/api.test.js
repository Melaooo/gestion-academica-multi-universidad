import { afterEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "../../api/client";
import { deleteMaterial, getSectionMaterials, materialFileUrl, replaceMaterial, uploadMaterial } from "./api";

vi.mock("../../api/client", () => ({ apiFetch: vi.fn() }));

afterEach(() => vi.resetAllMocks());

describe("api del material (E4)", () => {
  it("pide el material de la sección", async () => {
    apiFetch.mockResolvedValueOnce({ materials: [] });

    await expect(getSectionMaterials(7)).resolves.toEqual({ materials: [] });

    expect(apiFetch).toHaveBeenCalledWith("/api/materials/sections/7/");
  });

  it("sube un archivo como multipart en el campo `file`", async () => {
    const file = new File(["contenido"], "guia.pdf");

    await uploadMaterial(7, file);

    const [url, options] = apiFetch.mock.calls[0];
    expect(url).toBe("/api/materials/sections/7/");
    expect(options.method).toBe("POST");
    expect(options.body.get("file")).toBe(file);
  });

  it("reemplaza el archivo de un material con PUT", async () => {
    const file = new File(["nuevo"], "datos.csv");

    await replaceMaterial(3, file);

    const [url, options] = apiFetch.mock.calls[0];
    expect(url).toBe("/api/materials/3/");
    expect(options.method).toBe("PUT");
    expect(options.body.get("file")).toBe(file);
  });

  it("elimina un material con DELETE", async () => {
    await deleteMaterial(3);

    expect(apiFetch).toHaveBeenCalledWith("/api/materials/3/", { method: "DELETE" });
  });

  it("arma el enlace del archivo con la ruta de la API", () => {
    expect(materialFileUrl({ url: "/api/materials/3/file/" })).toMatch(/\/api\/materials\/3\/file\/$/);
  });
});
