import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import {
  Button,
  Card,
  DataTable,
  ErrorBlock,
  LoadingRows,
  Metric,
  MetricStrip,
  Notice,
  PageActions,
  SearchBar,
  StatusChip,
} from "../../components/ui";
import { formatDate, formatPercent } from "./format";
import { formatGrade } from "./gradeEntry";

import "./grades.css";

const DATE_TIME = new Intl.DateTimeFormat("es-CL", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function formatDateTime(value) {
  return DATE_TIME.format(new Date(value));
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

// El alumno, con «Retirado» si se desinscribió después: su registro se conserva, marcado.
function StudentCell({ student, enrolled, sub }) {
  return (
    <>
      <span className="sga-table__cell-main">
        {student.full_name}
        {!enrolled && (
          <>
            {" "}
            <StatusChip tone="neutral">Retirado</StatusChip>
          </>
        )}
      </span>
      {sub && <span className="sga-table__sub">{sub}</span>}
    </>
  );
}

const CHANGE_COLUMNS = [
  { key: "changed_at", label: "Fecha", render: (change) => <span className="sga-num">{formatDateTime(change.changed_at)}</span> },
  {
    key: "student",
    label: "Alumno",
    render: (change) => <StudentCell student={change.student} enrolled={change.enrolled} sub={change.evaluation.name} />,
  },
  {
    key: "values",
    label: "Cambio",
    render: (change) => (
      <span className="sga-num">
        {formatGrade(change.previous_value)} → {formatGrade(change.new_value)}
      </span>
    ),
  },
  { key: "changed_by", label: "Modificada por", render: (change) => change.changed_by.full_name },
  { key: "reason", label: "Motivo", render: (change) => change.reason },
];

const CORRECTION_COLUMNS = [
  { key: "changed_at", label: "Fecha", render: (event) => <span className="sga-num">{formatDateTime(event.changed_at)}</span> },
  {
    key: "student",
    label: "Alumno",
    render: (event) => <StudentCell student={event.student} enrolled={event.enrolled} sub={`Clase del ${formatDate(event.date)}`} />,
  },
  { key: "values", label: "Cambio", render: (event) => `${event.previous_status} → ${event.new_status}` },
  { key: "changed_by", label: "Corregida por", render: (event) => event.changed_by.full_name },
];

const BELOW_COLUMNS = [
  { key: "student", label: "Alumno", render: (row) => <span className="sga-table__cell-main">{row.student.full_name}</span> },
  { key: "percentage", label: "Asistencia", align: "right", render: (row) => <span className="sga-num">{row.percentage} %</span> },
];

const INCOMPLETE_COLUMNS = [
  { key: "student", label: "Alumno", render: (row) => <span className="sga-table__cell-main">{row.student.full_name}</span> },
  { key: "missing", label: "Sin nota oficial en", render: (row) => row.missing.join(", ") },
];

// Lo que la revisión puede comprobar sola (como la «Revisión automática» de E3): cada problema
// pendiente de la sección antes del cierre del acta.
export function auditChecks({ students, grades, attendance }) {
  const hasEvaluations = grades.evaluations.length > 0;
  return [
    { label: "Tiene evaluaciones", ok: hasEvaluations },
    { label: "Las ponderaciones suman 100 %", ok: hasEvaluations && grades.weights.valid },
    { label: "Sin notas pendientes de validación", ok: grades.counts.pending === 0 },
    { label: "Cada alumno tiene nota oficial en cada evaluación", ok: hasEvaluations && grades.incomplete.length === 0 },
    { label: "Tiene clases de asistencia registradas", ok: students === 0 || attendance.classes > 0 },
    { label: `Ningún alumno bajo la asistencia mínima (${attendance.minimum} %)`, ok: attendance.below.length === 0 },
  ];
}

// Revisión de una sección de la facultad antes del cierre de su acta (E7-03): el estado del acta,
// de las notas y de la asistencia, los problemas pendientes, y los historiales de cambios de notas
// (E7-02) y de correcciones de asistencia. Solo para el Admin de Facultad; una sección de otra
// facultad responde 404.
export default function SectionAuditPage() {
  const { sectionId } = useParams();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");

  usePageTitle("Revisión de la sección", [
    { label: "Inicio", to: "/inicio" },
    { label: "Auditoría", to: "/auditoria" },
    { label: "Revisión" },
  ]);

  useEffect(() => {
    Promise.all([
      apiFetch(`/api/grades/records/${sectionId}/audit/`),
      apiFetch(`/api/grades/records/${sectionId}/changes/`),
    ])
      .then(([audit, history]) => {
        setData({ ...audit, changes: history.changes });
        setLoadError(null);
      })
      .catch((err) =>
        setLoadError({ notFound: err.status === 404, message: err.data?.detail ?? "La sección no existe." }),
      );
  }, [sectionId, attempt]);

  const visibleChanges = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    if (!q) return data.changes;
    return data.changes.filter((change) =>
      [change.student.full_name, change.student.email, change.evaluation.name].some((text) => text.toLowerCase().includes(q)),
    );
  }, [data, query]);

  const back = (
    <PageActions>
      <Button variant="secondary" size="lg" icon="arrow-left" to="/auditoria">
        Volver a auditoría
      </Button>
    </PageActions>
  );

  if (loadError) {
    return (
      <div className="sga-page">
        {loadError.notFound ? (
          <Notice tone="danger">{loadError.message}</Notice>
        ) : (
          <Card>
            <ErrorBlock
              message="No se pudo cargar la revisión de la sección."
              onRetry={() => {
                setLoadError(null);
                setAttempt((n) => n + 1);
              }}
            />
          </Card>
        )}
        {back}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Revisión de la sección">
          <LoadingRows rows={4} columns={4} />
        </Card>
      </div>
    );
  }

  const { section, students, grades, attendance, changes } = data;
  const checks = auditChecks(data);
  const problems = checks.filter((check) => !check.ok).length;
  const reportPath = `/reportes/notas/cursos/${section.course_id}/secciones/${section.id}`;

  return (
    <div className="sga-page">
      {section.record_closed ? (
        <Notice tone="warning" title={`El acta se cerró al terminar el ${formatDate(section.grades_deadline)}.`} />
      ) : (
        <Notice tone="info" title={`El acta está abierta: se cierra al terminar el ${formatDate(section.grades_deadline)}.`} />
      )}

      <Card
        title={`${section.course.code} · sección ${section.number}`}
        meta={`${section.course.name} · ${section.program} · período ${section.period.code} · ${
          section.professor?.full_name ?? "sin profesor"
        } · ${plural(students, "alumno inscrito", "alumnos inscritos")}`}
      >
        <h3 className="sga-card__title">
          {problems === 0 ? "Sin problemas pendientes" : `${plural(problems, "problema pendiente", "problemas pendientes")}`}
        </h3>
        <ul className="sga-audit-checks" aria-label="Revisión automática">
          {checks.map((check) => (
            <li key={check.label}>
              <StatusChip tone={check.ok ? "success" : "danger"}>
                {check.ok ? "Sí" : "No"}
                <span className="sga-sr-only">:</span>
              </StatusChip>{" "}
              {check.label}
            </li>
          ))}
        </ul>
      </Card>

      <Card
        title="Notas"
        actions={
          <Button variant="ghost" to={reportPath}>
            Ver reporte de notas
          </Button>
        }
      >
        <MetricStrip>
          <Metric label="Evaluaciones" value={grades.evaluations.length} />
          <Metric
            label="Ponderaciones"
            value={formatPercent(grades.weights.total)}
            tone={grades.weights.valid ? undefined : "danger"}
          />
          <Metric label="Notas oficiales" value={grades.counts.official} />
          <Metric
            label="Pendientes"
            value={grades.counts.pending}
            caption={`${plural(grades.counts.rejected, "rechazada", "rechazadas")}`}
            tone={grades.counts.pending > 0 ? "warning" : undefined}
          />
        </MetricStrip>
        {grades.incomplete.length > 0 && grades.evaluations.length > 0 && (
          <DataTable
            columns={INCOMPLETE_COLUMNS}
            rows={grades.incomplete}
            rowKey={(row) => row.student.id}
            caption="Alumnos sin nota oficial en alguna evaluación"
          />
        )}
      </Card>

      <Card title="Asistencia">
        <MetricStrip>
          <Metric label="Clases registradas" value={attendance.classes} tone={attendance.classes === 0 && students > 0 ? "danger" : undefined} />
          <Metric
            label="Asistencia de la sección"
            value={attendance.average === null ? "—" : `${attendance.average} %`}
            caption={`Mínimo de la universidad: ${attendance.minimum} %`}
          />
          <Metric
            label="Bajo el mínimo"
            value={attendance.below.length}
            tone={attendance.below.length > 0 ? "warning" : undefined}
          />
          <Metric label="Correcciones" value={attendance.corrections.length} />
        </MetricStrip>
        {attendance.below.length > 0 && (
          <DataTable
            columns={BELOW_COLUMNS}
            rows={attendance.below}
            rowKey={(row) => row.student.id}
            caption={`Alumnos bajo la asistencia mínima (${attendance.minimum} %)`}
          />
        )}
      </Card>

      <Card title="Cambios de notas" meta={plural(changes.length, "cambio", "cambios")}>
        {changes.length > 0 && (
          <SearchBar label="Buscar cambios" placeholder="Buscar por alumno o evaluación…" value={query} onChange={setQuery} />
        )}
        <DataTable
          columns={CHANGE_COLUMNS}
          rows={visibleChanges}
          caption="Cambios de notas en orden cronológico"
          empty={changes.length === 0 ? "Ninguna nota oficial de esta sección se ha modificado." : "Ningún cambio coincide con la búsqueda."}
        />
      </Card>

      <Card title="Correcciones de asistencia" meta={plural(attendance.corrections.length, "corrección", "correcciones")}>
        <DataTable
          columns={CORRECTION_COLUMNS}
          rows={attendance.corrections}
          caption="Correcciones de asistencia en orden cronológico"
          empty="Ninguna marca de asistencia de esta sección se ha corregido."
        />
      </Card>
      {back}
    </div>
  );
}
