import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";
import { approveStructure, getReviewableStructures, getStructureForReview, rejectStructure } from "./api";
import ReviewActions, { useReview } from "./ReviewActions";
import { StatusBadge, formatDate } from "./statuses";
import "./syllabus.css";

const KIND_LABEL = { structure: "Cronograma" };

// "1 unidad", "2 unidades".
function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

// Las propuestas pendientes como filas de la tabla, ordenadas por fecha de envío.
function toItems(structures) {
  return [
    ...structures.map((s) => ({
      key: `structure-${s.id}`,
      kind: "structure",
      id: s.id,
      course: s.section.course,
      where: `Sección ${s.section.number} · ${s.section.period.code}`,
      submitted_at: s.submitted_at,
      submitted_by: s.submitted_by,
      status: s.status,
    })),
  ].sort((a, b) => a.submitted_at.localeCompare(b.submitted_at));
}

// Chequeos que el sistema sí puede hacer (Figma: "Revisión automática").
function checksFor(item, structure) {
  if (!structure) return [];
  const { start_date, end_date } = structure.section.period;
  return [
    { label: "Tiene unidades", ok: structure.units.length > 0 },
    { label: "Tiene actividades", ok: structure.schedule.length > 0 },
    { label: "Fechas dentro del período", ok: structure.schedule.every((e) => e.date >= start_date && e.date <= end_date) },
  ];
}

// Syllabus por aprobar (Figma J2 · 03), del Admin de Carrera (E3-07, E3-08 y E3-09): los
// contadores por estado, las propuestas de cronograma pendientes de su carrera y la revisión
// de la elegida.
export default function ReviewQueuePage() {
  const [items, setItems] = useState(null);
  // Cuántas propuestas de su carrera hay aprobadas (vigentes) y rechazadas (por corregir).
  const [counts, setCounts] = useState({ approved: 0, rejected: 0 });
  const [error, setError] = useState(null);
  const [selectedKey, setSelectedKey] = useState(null);
  // Detalle del cronograma elegido, para sus chequeos (el resumen de la lista no trae el contenido).
  const [structure, setStructure] = useState(null);

  const load = useCallback(async () => {
    try {
      const structures = await getReviewableStructures();
      const count = (status) => structures.filter((s) => s.status === status).length;
      setItems(toItems(structures.filter((s) => s.status === "in_review")));
      setCounts({ approved: count("approved"), rejected: count("rejected") });
    } catch {
      setError("No se pudieron cargar las propuestas pendientes.");
    }
  }, []);

  const review = useReview({
    onResolved: () => {
      setSelectedKey(null);
      load();
    },
    onConflict: () => {
      setSelectedKey(null);
      load();
    },
  });

  useEffect(() => {
    load();
  }, [load]);

  const selected = items?.find((item) => item.key === selectedKey) ?? null;

  useEffect(() => {
    setStructure(null);
    if (selected?.kind !== "structure") return;
    getStructureForReview(selected.id).then(setStructure, () => {});
  }, [selected?.kind, selected?.id]);

  function select(item) {
    review.reset();
    review.setMessage(null);
    setSelectedKey(item.key);
  }


  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Cursos", to: "/cursos" }, { label: "Syllabus" }]}
        title="Syllabus por aprobar"
      />
      <div className="org-content">
        {error && <p className="org-error">{error}</p>}
        {review.message && <p className="syl-notice">{review.message}</p>}
        {items === null && !error && <p className="org-empty">Cargando…</p>}
        {items && (
          <>
            <div className="org-stats syl-stats">
              <div className="org-stat">
                <p className="org-stat-label">Pendientes</p>
                <p className="org-stat-value syl-stat-pending">{items.length}</p>
                <p className="org-stat-caption">por revisar</p>
              </div>
              <div className="org-stat">
                <p className="org-stat-label">Aprobados</p>
                <p className="org-stat-value">{counts.approved}</p>
                <p className="org-stat-caption">versiones vigentes</p>
              </div>
              <div className="org-stat">
                <p className="org-stat-label">Rechazados</p>
                <p className="org-stat-value syl-stat-rejected">{counts.rejected}</p>
                <p className="org-stat-caption">con observaciones</p>
              </div>
            </div>
            {items.length === 0 ? (
              <p className="org-empty">No hay propuestas pendientes de revisión.</p>
            ) : (
              <div className="syl-scroll">
                <table className="org-table syl-queue">
                  <thead>
                    <tr>
                      <th>Curso</th>
                      <th>Tipo</th>
                      <th>Profesor</th>
                      <th>Enviado</th>
                      <th>Estado</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.key} className={item.key === selectedKey ? "is-selected" : undefined}>
                        <td>
                          <strong>{item.course.code}</strong> · {item.course.name}
                          <span className="syl-cell-sub">{item.where}</span>
                        </td>
                        <td>{KIND_LABEL[item.kind]}</td>
                        <td>{item.submitted_by}</td>
                        <td>{formatDate(item.submitted_at)}</td>
                        <td>
                          <StatusBadge status={item.status} />
                        </td>
                        <td>
                          <button
                            className="org-btn-small"
                            type="button"
                            aria-label={`Revisar ${KIND_LABEL[item.kind].toLowerCase()} de ${item.course.code}`}
                            onClick={() => select(item)}
                          >
                            Revisar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {selected && <ReviewCard item={selected} structure={structure} review={review} />}
          </>
        )}
      </div>
    </section>
  );
}

// Tarjeta de revisión de la propuesta elegida (Figma: debajo de la tabla).
function ReviewCard({ item, structure, review }) {
  const checks = checksFor(item, structure);

  return (
    <div className="syl-review-card">
      <h3 className="org-section-title">
        {item.course.code} · {item.course.name}
      </h3>
      <p className="syl-cell-sub">
        {KIND_LABEL[item.kind]} · {item.where} · enviado el {formatDate(item.submitted_at)} por {item.submitted_by}
      </p>
      {review.errors.detail && <p className="org-error">{review.errors.detail}</p>}
      {item.rejection_reason && (
        <div className="syl-rejection">
          <strong>Motivo del rechazo anterior</strong>
          {item.rejection_reason}
        </div>
      )}
      {checks.length > 0 && (
        <>
          <p className="syl-field-label">Revisión automática</p>
          <ul className="syl-checks">
            {checks.map((check) => (
              <li key={check.label} className={check.ok ? "is-ok" : "is-fail"}>
                {check.label} {check.ok ? "✓" : "✗"}
              </li>
            ))}
          </ul>
        </>
      )}
      <p>
        <Link className="org-link" to={`/coordinacion/cronogramas/${item.id}`}>
          Ver cronograma completo
          {structure && ` (${plural(structure.units.length, "unidad", "unidades")}, ${plural(structure.schedule.length, "actividad", "actividades")})`}
        </Link>
      </p>
      <ReviewActions
        review={review}
        approveText="¿Aprobar el cronograma? Pasará a ser la versión vigente y lo verán los alumnos de la sección."
        onApprove={() =>
          review.run(
            () => approveStructure(item.id),
            `${KIND_LABEL[item.kind]} de ${item.course.code} aprobado.`,
          )
        }
        onReject={() =>
          review.reject(
            (reason) => rejectStructure(item.id, reason),
            `${KIND_LABEL[item.kind]} de ${item.course.code} rechazado. El profesor verá el motivo.`,
          )
        }
      />
    </div>
  );
}
