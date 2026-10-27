// Lo que acepta el backend (backend/materials/files.py). Aquí se revisa la extensión y el tamaño
// antes de subir, para avisar sin esperar a la API; la API revisa además el contenido.
export const MAX_BYTES = 10 * 1024 * 1024;

export const TYPE_NOT_ALLOWED =
  "Ese tipo de archivo no está permitido. Se aceptan PDF, Word (.docx), PowerPoint (.pptx), Excel (.xlsx), CSV, PNG, JPG, WEBP y ZIP.";
export const TOO_LARGE = "El archivo no puede pesar más de 10 MB.";

// Extensiones aceptadas, para el selector de archivos (atributo accept).
const EXTENSIONS = [".pdf", ".docx", ".pptx", ".xlsx", ".csv", ".png", ".jpg", ".jpeg", ".webp", ".zip"];
export const ACCEPT = EXTENSIONS.join(",");

// Tipo que fijó el backend → etiqueta corta de la lista.
const TYPE_LABELS = {
  "application/pdf": "PDF",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PowerPoint",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel",
  "text/csv": "CSV",
  "image/png": "PNG",
  "image/jpeg": "JPG",
  "image/webp": "WEBP",
  "application/zip": "ZIP",
};

// PDF e imágenes se abren en otra pestaña; el resto se descarga, igual que lo entrega la API.
const OPENS_IN_BROWSER = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]);

export function typeLabel(contentType) {
  return TYPE_LABELS[contentType] ?? contentType;
}

export function opensInBrowser(contentType) {
  return OPENS_IN_BROWSER.has(contentType);
}

// Extensión en minúsculas, con el punto. Un nombre que empieza con punto (.pdf) no tiene extensión.
function extensionOf(name) {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot).toLowerCase() : "";
}

// Por qué un archivo no se puede subir, o null si se puede intentar.
export function checkFile(file) {
  if (!EXTENSIONS.includes(extensionOf(file.name))) return TYPE_NOT_ALLOWED;
  if (file.size > MAX_BYTES) return TOO_LARGE;
  return null;
}

const SIZE_FORMAT = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 });

export function formatSize(bytes) {
  return bytes >= 1024 * 1024
    ? `${SIZE_FORMAT.format(bytes / 1024 / 1024)} MB`
    : `${SIZE_FORMAT.format(Math.max(1, Math.round(bytes / 1024)))} KB`;
}

// Fecha y hora de publicación en la zona de las universidades (America/Santiago, como el
// backend), para que dos copias del mismo día se distingan por la hora.
const DATE_TIME_FORMAT = new Intl.DateTimeFormat("es-CL", {
  timeZone: "America/Santiago",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatDateTime(value) {
  return DATE_TIME_FORMAT.format(new Date(value));
}
