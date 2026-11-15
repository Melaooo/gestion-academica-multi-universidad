import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import {
  Button,
  Card,
  DataTable,
  ErrorBlock,
  Icon,
  LoadingRows,
  Metric,
  MetricStrip,
  Notice,
  StatusChip,
} from "../../components/ui";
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
import ExternalLink from "./ExternalLink";
import ReviewActions, { useReview } from "./ReviewActions";
import WrittenSyllabus from "./WrittenSyllabus";
import { ProposalStatus, formatDate } from "./statuses";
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

// Chequeos que el sistema sí puede hacer (Figma: "Revisión automática"). Lo que dice el PDF o el
// texto redactado lo revisa el Admin de Carrera a mano.
function checksFor(item, detail) {
  if (!detail) return [];
  if (item.kind === "syllabus") return [{ label: "PDF adjunto o texto redactado", ok: Boolean(detail.file || detail.content) }];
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
  // null mientras carga; false si no se pudo cargar.
  const [detail, setDetail] = useState(null);
  // Títulos de las tarjetas, para mover el foco: al elegir una propuesta va a su revisión y, cuando
  // la revisión desaparece (resuelta o en conflicto), vuelve a la lista. `focusTarget` dice adónde
  // ir después del próximo cambio de selección.
  const queueTitle = useRef(null);
  const reviewTitle = useRef(null);
  const focusTarget = useRef(null);

  usePageTitle("Syllabus por aprobar", [{ label: "Inicio", to: "/inicio" }, { label: "Syllabus por aprobar" }]);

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
      focusTarget.current = queueTitle;
      setSelectedKey(null);
      load();
    },
    onConflict: () => {
      focusTarget.current = queueTitle;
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
    request(selected.id).then(setDetail, () => setDetail(false));
  }, [selected?.kind, selected?.id]);

  // Mueve el foco una vez montada (o cambiada) la tarjeta de revisión, o al volver a la lista.
  useEffect(() => {
    const target = focusTarget.current;
    focusTarget.current = null;
    target?.current?.focus();
  }, [selectedKey]);

  function select(item) {
    if (item.key === selectedKey) {
      reviewTitle.current?.focus();
      return;
    }
    review.reset();
    review.setMessage(null);
    focusTarget.current = reviewTitle;
    setSelectedKey(item.key);
  }

  // Sin ninguna lista cargada no hay nada que contar ni revisar.
  const failed = items === null && error;

  const columns = [
    {
      key: "course",
      label: "Curso",
      render: (item) => (
        <>
          <span className="sga-table__cell-main">
            {item.course.code} · {item.course.name}
          </span>
          <span className="sga-table__sub">{item.where}</span>
        </>
      ),
    },
    { key: "kind", label: "Tipo", render: (item) => KIND_LABEL[item.kind] },
    { key: "submitted_by", label: "Profesor" },
    { key: "submitted_at", label: "Enviado", render: (item) => <span className="sga-num">{formatDate(item.submitted_at)}</span> },
    { key: "status", label: "Estado", render: (item) => <ProposalStatus status={item.status} /> },
    {
      key: "actions",
      label: "",
      render: (item) => (
        <div className="sga-table__actions">
          <Button
            variant="ghost"
            aria-label={`Revisar ${KIND_LABEL[item.kind].toLowerCase()} de ${item.course.code}`}
            aria-pressed={item.key === selectedKey}
            onClick={(event) => {
              event.stopPropagation();
              select(item);
            }}
          >
            Revisar
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="sga-page">
      {failed ? (
        <ErrorBlock message={error} onRetry={load} />
      ) : (
        <>
          {error && <Notice tone="warning">{error}</Notice>}
          {review.message && <Notice tone="success">{review.message}</Notice>}
          <MetricStrip>
            <Counter label="Pendientes" what="por revisar" count={counts?.in_review} tone="warning" />
            <Counter label="Aprobados" what="vigentes" count={counts?.approved} />
            <Counter label="Rechazados" what="por corregir" count={counts?.rejected} tone="danger" />
          </MetricStrip>
          <FocusCard title="Propuestas pendientes" titleRef={queueTitle} flush>
            {items === null ? (
              <LoadingRows rows={3} columns={5} />
            ) : (
              <DataTable
                caption="Propuestas pendientes de revisión"
                columns={columns}
                rows={items}
                rowKey="key"
                empty="No hay propuestas pendientes de revisión."
                onRowClick={select}
                selectedKey={selectedKey}
              />
            )}
          </FocusCard>
          {selected && <ReviewCard item={selected} detail={detail} review={review} titleRef={reviewTitle} />}
        </>
      )}
    </div>
  );
}

// Contador de un estado (Figma: Pendientes, Aprobados, Rechazados), con cuántos son de cada tipo:
// un curso tiene un syllabus y cada sección su cronograma, así que el total puede pasar del
// número de cursos. `tone` colorea el valor solo cuando no es cero.
function Counter({ label, what, count, tone }) {
  if (!count) return <Metric label={label} loading />;
  const syllabi = count.syllabus === null ? "— syllabus" : `${count.syllabus} syllabus`;
  const structures = count.structure === null ? "— cronogramas" : plural(count.structure, "cronograma", "cronogramas");
  const total = (count.syllabus ?? 0) + (count.structure ?? 0);
  return <Metric label={label} value={total} tone={total > 0 ? tone : undefined} caption={`${what}: ${syllabi} · ${structures}`} />;
}

// Tarjeta con la misma cabecera que Card, pero con el título enfocable (tabIndex -1): la página
// mueve el foco ahí al elegir una propuesta o al resolverla.
function FocusCard({ title, meta, titleRef, flush, children }) {
  return (
    <Card flush={flush}>
      <header className="sga-card__header">
        <div>
          <h2 className="sga-card__title" ref={titleRef} tabIndex={-1}>
            {title}
          </h2>
          {meta && <p className="sga-card__meta">{meta}</p>}
        </div>
      </header>
      {children}
    </Card>
  );
}

// Tarjeta de revisión de la propuesta elegida (Figma: debajo de la tabla).
function ReviewCard({ item, detail, review, titleRef }) {
  const isSyllabus = item.kind === "syllabus";
  const checks = checksFor(item, detail);

  return (
    <FocusCard
      title={`${item.course.code} · ${item.course.name}`}
      meta={`${KIND_LABEL[item.kind]} · ${item.where} · enviado el ${formatDate(item.submitted_at)} por ${item.submitted_by}`}
      titleRef={titleRef}
    >
      <div className="sga-syllabus-stack">
        {review.errors.detail && <Notice tone="danger">{review.errors.detail}</Notice>}
        {detail?.rejection_reason && (
          <Notice tone="warning" title="Motivo del rechazo anterior">
            {detail.rejection_reason}
          </Notice>
        )}
        {/* E3-12: un cambio sobre el syllabus vigente trae su motivo, para revisarlo junto al contenido. */}
        {detail?.change_reason && (
          <Notice tone="info" title="Motivo del cambio">
            {detail.change_reason}
          </Notice>
        )}
        {detail === null ? (
          <LoadingRows rows={1} columns={3} />
        ) : detail === false ? (
          <Notice tone="warning">No se pudo cargar el detalle de la propuesta.</Notice>
        ) : (
          <>
            <div className="sga-syllabus-stack">
              <p className="sga-syllabus-label">Revisión automática</p>
              <ul className="sga-syllabus-checks">
                {checks.map((check) => (
                  <li key={check.label}>
                    <StatusChip tone={check.ok ? "success" : "danger"}>
                      <Icon name={check.ok ? "check" : "close"} size={12} />
                      {check.label}
                      <span className="sga-sr-only">{check.ok ? " (cumple)" : " (no cumple)"}</span>
                    </StatusChip>
                  </li>
                ))}
              </ul>
            </div>
            {isSyllabus ? (
              // E3-14: un syllabus redactado se revisa aquí mismo; uno en PDF se abre aparte.
              detail.content ? (
                <WrittenSyllabus course={item.course} content={detail.content} detail={`propuesta enviada el ${formatDate(item.submitted_at)}`} />
              ) : (
                detail.file && (
                  <p>
                    <ExternalLink href={syllabusFileUrl(detail.file)}>Abrir PDF: {detail.file.name}</ExternalLink>
                  </p>
                )
              )
            ) : (
              <p>
                <Link className="sga-link" to={`/coordinacion/cronogramas/${item.id}`}>
                  Ver cronograma completo (
                  {plural(detail.units.length, "unidad", "unidades")}, {plural(detail.schedule.length, "actividad", "actividades")})
                </Link>
              </p>
            )}
          </>
        )}
        <ReviewActions
          review={review}
          approveLabel={isSyllabus ? "Aprobar syllabus" : "Aprobar cronograma"}
          approveTitle={`¿Aprobar el ${KIND_LABEL[item.kind].toLowerCase()} de ${item.course.code}?`}
          approveText={
            isSyllabus
              ? "Pasará a ser la versión vigente del curso y la verán sus alumnos."
              : "Pasará a ser la versión vigente y lo verán los alumnos de la sección."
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
    </FocusCard>
  );
}
