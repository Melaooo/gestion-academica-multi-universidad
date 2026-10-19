// Estados de una propuesta, como los manda la API (campo `status`), con la etiqueta que
// se muestra y la clase de su badge (syllabus.css). Igual que ROLE_NAMES con los roles.
export const STATUS = {
  draft: { label: "Borrador", className: "syl-badge-draft" },
  in_review: { label: "En revisión", className: "syl-badge-review" },
  approved: { label: "Aprobada", className: "syl-badge-approved" },
  rejected: { label: "Rechazada", className: "syl-badge-rejected" },
  superseded: { label: "Reemplazada", className: "syl-badge-draft" },
};

// Solo se edita y se envía una propuesta en borrador o rechazada (contrato de E3).
export const EDITABLE_STATUSES = ["draft", "rejected"];

export function StatusBadge({ status }) {
  const info = STATUS[status];
  return info ? <span className={`org-badge ${info.className}`}>{info.label}</span> : "—";
}

// Fecha de la API (AAAA-MM-DD, o el inicio de una fecha con hora ISO 8601) como DD-MM-AAAA,
// sin pasar por Date para no correrla de día por la zona horaria.
export function formatDate(value) {
  return value.slice(0, 10).split("-").reverse().join("-");
}
