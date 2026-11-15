import DOMPurify from "dompurify";
import { marked } from "marked";

// El syllabus redactado en la plataforma (E3-14) es Markdown. Lo escribe un profesor y lo leen
// otras personas, así que marked lo convierte a HTML y DOMPurify le quita todo lo que podría
// ejecutar código: scripts, atributos on*, enlaces javascript:, etc.

// Debe coincidir con CONTENT_MAX_LENGTH de backend/syllabus/models.py.
export const CONTENT_MAX_LENGTH = 50_000;

// Los enlaces del syllabus abren en otra pestaña, para no salir de la plataforma. Se agrega una
// sola vez, al cargar el módulo.
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A" && node.hasAttribute("href")) {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noreferrer");
  }
});

// Además, aunque no ejecuten código, se quitan:
// - Los formularios: un syllabus podría pedir datos y mandarlos a otro sitio.
// - `<style>` y el atributo `style`: con ellos, el texto podría ocultar la página o taparla
//   entera con una imitación de la plataforma.
// - Las imágenes, el video y el audio, porque se cargan desde otro sitio y cada lectura le
//   avisaría a ese servidor quién lo abrió y cuándo. Un syllabus con imágenes se sube como PDF.
//   Por eso solo se acepta HTML: el SVG también trae imágenes, y el Markdown no lo genera.
// - `class` e `id`: con las clases de la plataforma, el texto podría imitar su navegación o
//   quedar fijo en la pantalla (como sga-nav en móvil), y un id podría repetir uno de la página.
//   marked solo pone class en los bloques de código (language-js), y nada lo usa.
const SANITIZE_OPTIONS = {
  USE_PROFILES: { html: true },
  FORBID_TAGS: ["form", "input", "button", "select", "textarea", "style", "img", "picture", "source", "video", "audio", "track"],
  FORBID_ATTR: ["style", "class", "id", "background", "poster", "srcset"],
};

// HTML seguro para mostrar el Markdown `text`. Un salto de línea simple también corta la línea,
// como lo escribe quien no conoce Markdown.
export function renderMarkdown(text) {
  return DOMPurify.sanitize(marked.parse(text ?? "", { async: false, gfm: true, breaks: true }), SANITIZE_OPTIONS);
}
