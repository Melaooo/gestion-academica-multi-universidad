import { ProposalStatus, formatDate } from "./statuses";

const REVIEW_LABEL = { approved: "Aprobada", superseded: "Aprobada", rejected: "Rechazada" };

// Estado, período y fechas de la propuesta (E3-10), en una línea. Lo usan el profesor y el Admin de Carrera.
export default function StructureSummary({ structure }) {
  const { section, status, updated_at, submitted_at, submitted_by, reviewed_at, reviewed_by } = structure;
  return (
    <div className="sga-syllabus-summary">
      <ProposalStatus status={status} />
      <span>
        {section.course.name} · Período {section.period.code}
      </span>
      <span>Última edición: {formatDate(updated_at)}</span>
      {submitted_at && (
        <span>
          Enviada el {formatDate(submitted_at)} por {submitted_by}
        </span>
      )}
      {/* Tras reenviar una rechazada, reviewed_* siguen siendo los del rechazo; solo se muestran resuelta. */}
      {reviewed_at && REVIEW_LABEL[status] && (
        <span>
          {REVIEW_LABEL[status]} el {formatDate(reviewed_at)} por {reviewed_by}
        </span>
      )}
    </div>
  );
}
