import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { renderMarkdown } from "./markdown";
import SyllabusEditor from "./SyllabusEditor";
import WrittenSyllabus from "./WrittenSyllabus";

// E3-14 · Redactar syllabus manualmente: el Markdown, su editor y «Descargar PDF».
const COURSE = { code: "ICC4204", name: "Introducción a la Ingeniería de Software" };
const TEXT = "## Objetivos\n\n- Comprender el proceso\n- Trabajar en equipo\n\n**Evaluación:** dos pruebas.";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.classList.remove("sga-printing");
});

describe("renderMarkdown", () => {
  it("convierte títulos, listas, negritas y tablas", () => {
    const html = renderMarkdown(`${TEXT}\n\n| Evaluación | Peso |\n|---|---|\n| Prueba 1 | 40% |`);

    expect(html).toContain("<h2>Objetivos</h2>");
    expect(html).toContain("<li>Comprender el proceso</li>");
    expect(html).toContain("<strong>Evaluación:</strong>");
    expect(html).toContain("<td>Prueba 1</td>");
  });

  it("quita lo que podría ejecutar código", () => {
    const html = renderMarkdown(
      '<script>alert(1)</script>\n\n<img src="x" onerror="alert(2)">\n\n[enlace](javascript:alert(3))',
    );

    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
  });

  it("quita los formularios", () => {
    const html = renderMarkdown(
      'Texto\n\n<form action="https://otro.example/datos" method="post"><input name="clave" type="password"><select><option>a</option></select><textarea></textarea><button>Enviar</button></form>',
    );

    expect(html).toContain("Texto");
    for (const tag of ["<form", "<input", "<select", "<textarea", "<button"]) expect(html).not.toContain(tag);
    expect(html).not.toContain("otro.example");
  });

  it("quita los estilos que podrían ocultar o tapar la página", () => {
    const html = renderMarkdown(
      'Texto\n\n<style>body { display: none }</style>\n\n<div style="position: fixed; inset: 0; z-index: 9999">Inicia sesión otra vez</div>',
    );

    expect(html).toContain("Inicia sesión otra vez");
    expect(html).not.toContain("<style");
    expect(html).not.toContain("style=");
    expect(html).not.toContain("position");
  });

  it("quita las clases y los id, para que no use los de la plataforma", () => {
    const html = renderMarkdown('<div class="sga-nav" id="sga-content">Menú falso</div>\n\n```js\nlet a = 1;\n```');

    expect(html).toContain("Menú falso");
    expect(html).toContain("let a = 1;");
    expect(html).not.toContain("class=");
    expect(html).not.toContain("id=");
  });

  it("no carga imágenes, video ni audio de otro sitio", () => {
    const html = renderMarkdown(
      [
        "Texto",
        "![Diagrama](https://otro.example/diagrama.png)",
        '<picture><source srcset="https://otro.example/1.png"></picture>',
        '<svg><image href="https://otro.example/2.png"></image></svg>',
        '<table background="https://otro.example/3.png"><tr><td>Celda</td></tr></table>',
        '<video src="https://otro.example/4.mp4" poster="https://otro.example/5.png"></video>',
        '<audio src="https://otro.example/6.mp3"></audio>',
      ].join("\n\n"),
    );

    expect(html).toContain("Texto");
    expect(html).toContain("Celda");
    expect(html).not.toContain("otro.example");
  });

  it("abre los enlaces en otra pestaña", () => {
    const html = renderMarkdown("[Biblioteca](https://biblioteca.example.com)");

    expect(html).toContain('href="https://biblioteca.example.com"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noreferrer"');
  });
});

describe("SyllabusEditor", () => {
  function Editor({ value = "", onChange = vi.fn(), error }) {
    return <SyllabusEditor value={value} onChange={onChange} error={error} />;
  }

  it("escribe en «Escribir» y muestra el resultado en «Vista previa»", () => {
    const onChange = vi.fn();
    const { rerender } = render(<Editor onChange={onChange} />);

    fireEvent.change(screen.getByLabelText("Contenido del syllabus"), { target: { value: TEXT } });
    expect(onChange).toHaveBeenCalledWith(TEXT);

    rerender(<Editor value={TEXT} onChange={onChange} />);
    fireEvent.click(screen.getByRole("tab", { name: "Vista previa" }));

    expect(screen.getByRole("tab", { name: "Vista previa" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("heading", { level: 2, name: "Objetivos" })).toBeTruthy();
    expect(screen.queryByLabelText("Contenido del syllabus")).toBeNull();
  });

  it("cambia de pestaña con las flechas", () => {
    render(<Editor value={TEXT} />);

    fireEvent.keyDown(screen.getByRole("tab", { name: "Escribir" }), { key: "ArrowRight" });

    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Vista previa" }));
    expect(screen.getByRole("tabpanel").textContent).toContain("Objetivos");
  });

  it("cuenta los caracteres con el máximo de 50.000", () => {
    render(<Editor value={"a".repeat(1234)} />);

    expect(screen.getByText("1.234 de 50.000 caracteres")).toBeTruthy();
    expect(screen.getByLabelText("Contenido del syllabus").getAttribute("maxlength")).toBe("50000");
  });

  it("avisa cuando no hay nada que previsualizar y muestra el error de la API", () => {
    render(<Editor value="   " error="El syllabus redactado no puede tener más de 50.000 caracteres." />);

    expect(screen.getByRole("alert").textContent).toBe("El syllabus redactado no puede tener más de 50.000 caracteres.");
    fireEvent.click(screen.getByRole("tab", { name: "Vista previa" }));
    expect(screen.getByText("Todavía no hay texto para mostrar.")).toBeTruthy();
  });
});

describe("WrittenSyllabus y «Descargar PDF»", () => {
  it("muestra el texto ya convertido", () => {
    render(<WrittenSyllabus course={COURSE} content={TEXT} detail="vigente, aprobado el 02-08-2026" />);

    expect(screen.getByText("Texto redactado · vigente, aprobado el 02-08-2026")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Objetivos" })).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("imprime solo el syllabus, con el nombre del curso como nombre del archivo, y después lo deshace", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      // Mientras el cuadro de impresión está abierto, la hoja está en <body> y el resto se oculta.
      const sheet = document.body.querySelector(":scope > .sga-syllabus-print");
      expect(sheet).not.toBeNull();
      expect(sheet.textContent).toContain("Syllabus · ICC4204 Introducción a la Ingeniería de Software");
      expect(sheet.textContent).toContain("vigente, aprobado el 02-08-2026");
      expect(sheet.querySelector("h2").textContent).toBe("Objetivos");
      expect(document.body.classList.contains("sga-printing")).toBe(true);
      expect(document.title).toBe("Syllabus ICC4204 Introducción a la Ingeniería de Software");
    });
    document.title = "Syllabus del curso";
    render(<WrittenSyllabus course={COURSE} content={TEXT} detail="vigente, aprobado el 02-08-2026" />);

    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }));
    expect(print).toHaveBeenCalledTimes(1);
    act(() => {
      window.dispatchEvent(new Event("afterprint"));
    });

    expect(document.body.querySelector(":scope > .sga-syllabus-print")).toBeNull();
    expect(document.body.classList.contains("sga-printing")).toBe(false);
    expect(document.title).toBe("Syllabus del curso");
  });

  it("si el navegador no avisa que terminó, el botón vuelve a abrir la impresión", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<WrittenSyllabus course={COURSE} content={TEXT} />);

    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }));
    fireEvent.click(screen.getByRole("button", { name: "Descargar PDF" }));

    expect(print).toHaveBeenCalledTimes(2);
  });
});
