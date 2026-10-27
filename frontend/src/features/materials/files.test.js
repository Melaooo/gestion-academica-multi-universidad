import { describe, expect, it } from "vitest";

import { MAX_BYTES, TOO_LARGE, TYPE_NOT_ALLOWED, checkFile, formatDateTime, formatSize, opensInBrowser, typeLabel } from "./files";

function file(name, size = 1000) {
  return { name, size };
}

describe("checkFile", () => {
  it("acepta las extensiones del backend, sin distinguir mayúsculas", () => {
    for (const name of ["a.pdf", "a.docx", "a.pptx", "a.xlsx", "a.csv", "a.png", "a.jpg", "a.jpeg", "a.webp", "a.zip", "GUIA.PDF"]) {
      expect(checkFile(file(name))).toBeNull();
    }
  });

  it("rechaza las demás extensiones y los nombres sin extensión", () => {
    for (const name of ["pagina.html", "dibujo.svg", "notas.txt", "antiguo.doc", "sin-extension", ".pdf"]) {
      expect(checkFile(file(name))).toBe(TYPE_NOT_ALLOWED);
    }
  });

  it("acepta hasta 10 MB justos", () => {
    expect(checkFile(file("grande.pdf", MAX_BYTES))).toBeNull();
    expect(checkFile(file("grande.pdf", MAX_BYTES + 1))).toBe(TOO_LARGE);
  });
});

describe("formato", () => {
  it("muestra el tamaño en KB o MB", () => {
    expect(formatSize(200)).toBe("1 KB");
    expect(formatSize(178 * 1024)).toBe("178 KB");
    expect(formatSize(1.5 * 1024 * 1024)).toBe("1,5 MB");
  });

  it("muestra la fecha y la hora de publicación en la hora de Chile", () => {
    expect(formatDateTime("2026-10-26T18:02:11.123456Z")).toBe("26-10-2026, 15:02");
  });

  it("nombra el tipo y dice cuáles se abren en el navegador", () => {
    expect(typeLabel("application/vnd.openxmlformats-officedocument.presentationml.presentation")).toBe("PowerPoint");
    expect(opensInBrowser("application/pdf")).toBe(true);
    expect(opensInBrowser("image/webp")).toBe(true);
    expect(opensInBrowser("text/csv")).toBe(false);
    expect(opensInBrowser("application/zip")).toBe(false);
  });
});
