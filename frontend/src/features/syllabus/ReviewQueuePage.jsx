import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";
import {
  approveStructure,
  approveSyllabus,
  getReviewableStructures,
  getReviewableSyllabi,
  getStructureForReview,
  getSyllabusForReview,
  rejectStructure,
  rejectSyllabus,
  syllabusFileUrl,
} from "./api";
import ReviewActions, { useReview } from "./ReviewActions";
import { StatusBadge, formatDate } from "./statuses";
import "./syllabus.css";

const KIND_LABEL = { syllabus: "Syllabus", structure: "Cronograma" };

// "1 unidad", "2 unidades".
function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

// Las propuestas pendientes de los dos tipos como filas de una sola tabla, con una etiqueta
// por tipo (E3-07), ordenadas por fecha de envío.
function toItems(syllabi, structures) {
  return [
    ...syllabi.map((s) => ({
      key: `syllabus-${s.id}`,
      kind: "syllabus",
      id: s.id,
      course: s.course,
      where: "Todo el curso",
      submitted_at: s.submitted_at,
      submitted_by: s.submitted_by,
      status: s.status,
    })),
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

// Chequeos que el sistema sí puede hacer (Figma: "Revisión automática"). El contenido del PDF
// lo revisa el Admin de Carrera a mano.
function checksFor(item, detail) {
  if (!detail) return [];
  if (item.kind === "syllabus") return [{ label: "PDF adjunto", ok: Boolean(detail.file) }];
  const { start_date, end_date } = detail.section.period;
  return [
    { label: "Tiene unidades", ok: detail.units.length > 0 },
    { label: "Tiene actividades", ok: detail.schedule.length > 0 },
    { label: "Fechas dentro del período", ok: detail.schedule.every((e) => e.date >= start_date && e.date <= end_date) },
  ];
}

// Syllabus por aprobar (Figma J2 · 03), del Admin de Carrera (E3-07, E3-08 y E3-09): los
// contadores por estado, las propuestas de syllabus y de cronograma pendientes de su carrera
// y la revisión de la elegida.
export default function ReviewQueuePage() {
  const [items, setItems] = useState(null);
  // Cuántas propuestas de su carrera hay en cada estado, por tipo: { in_review, approved, rejected },
  // cada uno { syllabus, structure }. Las aprobadas son las vigentes: un cambio aprobado reemplaza
  // a la versión anterior, así que no suma otra.
  const [counts, setCounts] = useState(null);
  const [error, setError] = useState(null);
  const [selectedKey, setSelectedKey] = useState(null);
  // Detalle de la propuesta elegida: la lista no trae el contenido, el PDF ni los motivos.
  const [detail, setDetail] = useState(null);

  const load = useCallback(async () => {
    const [syllabi, structures] = await Promise.allSettled([getReviewableSyllabi(), getReviewableStructures()]);
    if (syllabi.status === "rejected" && structures.status === "rejected") {
      setError("No se pudieron cargar las propuestas pendientes.");
      return;
    }
    // Si falla solo una lista, se muestra la otra, pero se avisa: si no, parecería que no hay nada.
    setError(
      syllabi.status === "rejected"
        ? "No se pudieron cargar los syllabus. La tabla y los contadores muestran solo los cronogramas."
        : structures.status === "rejected"
          ? "No se pudieron cargar los cronogramas. La tabla y los contadores muestran solo los syllabus."
          : null,
    );
    const pending = (list) => (list.value ?? []).filter((p) => p.status === "in_review");
    // null para el tipo cuya lista no se pudo cargar: el contador lo muestra como "—".
    const countIn = (list, status) =>
      list.status === "fulfilled" ? list.value.filter((p) => p.status === status).length : null;
    const count = (status) => ({ syllabus: countIn(syllabi, status), structure: countIn(structures, status) });
    setItems(toItems(pending(syllabi), pending(structures)));
    setCounts({ in_review: count("in_review"), approved: count("approved"), rejected: count("rejected") });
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
    setDetail(null);
    if (!selected) return;
    const request = selected.kind === "syllabus" ? getSyllabusForReview : getStructureForReview;
    request(selected.id).then(setDetail, () => {});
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
              <Counter label="Pendientes" what="por revisar" count={counts.in_review} tone="syl-stat-pending" />
              <Counter label="Aprobados" what="vigentes" count={counts.approved} />
              <Counter label="Rechazados" what="por corregir" count={counts.rejected} tone="syl-stat-rejected" />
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
            {selected && <ReviewCard item={selected} detail={detail} review={review} />}
          </>
        )}
      </div>
    </section>
  );
}

// Contador de un estado (Figma: Pendientes, Aprobados, Rechazados), con cuántos son de cada tipo:
// un curso tiene un syllabus y cada sección su cronograma, así que el total puede pasar del
// número de cursos.
function Counter({ label, what, count, tone }) {
  const syllabi = count.syllabus === null ? "— syllabus" : `${count.syllabus} syllabus`;
  const structures = count.structure === null ? "— cronogramas" : plural(count.structure, "cronograma", "cronogramas");
  return (
    <div className="org-stat">
      <p className="org-stat-label">{label}</p>
      <p className={`org-stat-value${tone ? ` ${tone}` : ""}`}>{(count.syllabus ?? 0) + (count.structure ?? 0)}</p>
      <p className="org-stat-caption">
        {what}: {syllabi} · {structures}
      </p>
    </div>
  );
}

// Tarjeta de revisión de la propuesta elegida (Figma: debajo de la tabla).
function ReviewCard({ item, detail, review }) {
  const isSyllabus = item.kind === "syllabus";
  const checks = checksFor(item, detail);

  return (
    <div className="syl-review-card">
      <h3 className="org-section-title">
        {item.course.code} · {item.course.name}
      </h3>
      <p className="syl-cell-sub">
        {KIND_LABEL[item.kind]} · {item.where} · enviado el {formatDate(item.submitted_at)} por {item.submitted_by}
      </p>
      {review.errors.detail && <p className="org-error">{review.errors.detail}</p>}
      {detail?.rejection_reason && (
        <div className="syl-rejection">
          <strong>Motivo del rechazo anterior</strong>
          {detail.rejection_reason}
        </div>
      )}
      {/* E3-12: un cambio sobre el syllabus vigente trae su motivo, para revisarlo junto al PDF. */}
      {detail?.change_reason && (
        <div className="syl-notice">
          <strong>Motivo del cambio:</strong> {detail.change_reason}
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
        {isSyllabus ? (
          detail?.file && (
            <a className="org-link" href={syllabusFileUrl(detail.file)} target="_blank" rel="noreferrer">
              Abrir PDF: {detail.file.name}
            </a>
          )
        ) : (
          <Link className="org-link" to={`/coordinacion/cronogramas/${item.id}`}>
            Ver cronograma completo
            {detail &&
              ` (${plural(detail.units.length, "unidad", "unidades")}, ${plural(detail.schedule.length, "actividad", "actividades")})`}
          </Link>
        )}
      </p>
      <ReviewActions
        review={review}
        approveText={
          isSyllabus
            ? "¿Aprobar el syllabus? Pasará a ser la versión vigente del curso y la verán sus alumnos."
            : "¿Aprobar el cronograma? Pasará a ser la versión vigente y lo verán los alumnos de la sección."
        }
        onApprove={() =>
          review.run(
            () => (isSyllabus ? approveSyllabus(item.id) : approveStructure(item.id)),
            `${KIND_LABEL[item.kind]} de ${item.course.code} aprobado.`,
          )
        }
        onReject={() =>
          review.reject(
            (reason) => (isSyllabus ? rejectSyllabus(item.id, reason) : rejectStructure(item.id, reason)),
            `${KIND_LABEL[item.kind]} de ${item.course.code} rechazado. El profesor verá el motivo.`,
          )
        }
      />
    </div>
  );
}
