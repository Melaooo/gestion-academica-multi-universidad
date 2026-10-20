import { StatusChip } from "../../components/ui";

// Estados de una propuesta, como los manda la API (campo `status`), con la etiqueta que
// se muestra y el tono de su chip (StatusChip). Igual que ROLE_NAMES con los roles.
export const STATUS = {
  draft: { label: "Borrador", tone: "neutral" },
  in_review: { label: "En revisión", tone: "warning" },
  approved: { label: "Aprobada", tone: "success" },
  rejected: { label: "Rechazada", tone: "danger" },
  superseded: { label: "Reemplazada", tone: "neutral" },
};

// Solo se edita y se envía una propuesta en borrador o rechazada (contrato de E3).
export const EDITABLE_STATUSES = ["draft", "rejected"];

// Chip del estado de una propuesta. Un estado desconocido se muestra como guion.
export function ProposalStatus({ status }) {
  const info = STATUS[status];
  if (info) return <StatusChip tone={info.tone}>{info.label}</StatusChip>;
  return (
    <span className="sga-dash">
      —<span className="sga-sr-only"> sin estado</span>
    </span>
  );
}

const DATE_FORMAT = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" });

// Fecha de la API (AAAA-MM-DD, o el inicio de una fecha con hora ISO 8601) en formato chileno
// (DD-MM-AAAA). Se toma solo el día que manda la API y se formatea en UTC, para no correrlo
// de día por la zona horaria del navegador.
export function formatDate(value) {
  return DATE_FORMAT.format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
}
