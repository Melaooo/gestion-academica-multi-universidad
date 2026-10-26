import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, EmptyState, ErrorBlock, LoadingRows, Notice, PageActions, StatusChip } from "../../components/ui";
import { formatPercent } from "./format";
import { formatAverage, formatGrade } from "./gradeFormat";

import "./grades.css";

// Las notas que no son oficiales llevan su estado escrito, no solo un color, y el motivo para
// lectores de pantalla: ninguna de las dos cuenta en el promedio.
const UNOFFICIAL = {
  pending: { label: "Pendiente", tone: "warning", note: "sin validar, no cuenta en el promedio" },
  rejected: { label: "Rechazada", tone: "danger", note: "no cuenta en el promedio" },
};

function Dash({ label }) {
  return (
    <span className="sga-dash">
      — <span className="sga-sr-only">{label}</span>
    </span>
  );
}

function GradeCell({ grade }) {
  if (!grade) return <Dash label="sin nota" />;
  const status = UNOFFICIAL[grade.status];
  if (!status) return <span className="sga-num">{formatGrade(grade.value)}</span>;
  return (
    <span className={`sga-gradebook__grade sga-gradebook__grade--${grade.status}`}>
      <span className="sga-num sga-gradebook__value">{formatGrade(grade.value)}</span>
      <StatusChip tone={status.tone}>{status.label}</StatusChip>
      <span className="sga-sr-only">({status.note})</span>
    </span>
  );
}

function countByStatus(students) {
  const counts = { pending: 0, rejected: 0 };
  for (const { grades } of students) {
    for (const grade of Object.values(grades)) {
      if (grade.status in counts) counts[grade.status] += 1;
    }
  }
  return counts;
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

// Libro de notas de una sección del Profesor (E6-07): cada alumno inscrito con su nota en cada
// evaluación y su promedio ponderado. Solo las notas oficiales cuentan en el promedio; las
// pendientes de validación y las rechazadas se muestran aparte, con su estado escrito. Si las
// ponderaciones no suman 100 % la API no calcula promedios, y se lleva a corregirlas. Una sección
// desactivada se consulta igual. Si no es suya, la API responde 404 y se avisa que no existe.
export default function GradebookPage() {
  const { sectionId } = useParams();
  const evaluationsUrl = `/mis-secciones/${sectionId}/evaluaciones`;
  const [data, setData] = useState(null);
  // { notFound } si la carga falla: una sección que no existe no se reintenta.
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  usePageTitle("Libro de notas", [
    { label: "Inicio", to: "/inicio" },
    { label: "Mis secciones", to: "/mis-secciones" },
    { label: "Libro de notas" },
  ]);

  useEffect(() => {
    apiFetch(`/api/grades/my-sections/${sectionId}/gradebook/`)
      .then((loaded) => {
        setData(loaded);
        setLoadError(null);
      })
      .catch((err) => setLoadError({ notFound: err.status === 404 }));
  }, [sectionId, attempt]);

  if (loadError) {
    return (
      <div className="sga-page">
        {loadError.notFound ? (
          <Notice tone="danger">La sección no existe.</Notice>
        ) : (
          <ErrorBlock
            message="No se pudo cargar el libro de notas."
            onRetry={() => {
              setLoadError(null);
              setAttempt((n) => n + 1);
            }}
          />
        )}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Libro de notas">
          <LoadingRows rows={4} columns={4} />
        </Card>
      </div>
    );
  }

  const { section, evaluations, weights, students } = data;
  const counts = countByStatus(students);
  const unofficial = [
    counts.pending > 0 && plural(counts.pending, "pendiente de validación", "pendientes de validación"),
    counts.rejected > 0 && plural(counts.rejected, "rechazada", "rechazadas"),
  ].filter(Boolean);
  const filled = students.length > 0 && evaluations.length > 0;

  return (
    <div className="sga-page">
      {!section.is_active && (
        <Notice tone="warning" title="La sección está desactivada.">
          Puedes consultar su libro de notas, pero ya no admite cambios.
        </Notice>
      )}
      {evaluations.length > 0 && !weights.valid && (
        <Notice
          tone="warning"
          title="Las ponderaciones no suman 100 %: los promedios no se calculan"
          action={
            <Button variant="secondary" to={evaluationsUrl}>
              Revisar ponderaciones
            </Button>
          }
        >
          Hoy suman {formatPercent(weights.total)}. Cuando sumen 100 %, cada alumno tendrá su promedio.
        </Notice>
      )}
      {filled && unofficial.length > 0 && (
        <Notice tone="info" title="Solo las notas oficiales cuentan en el promedio">
          En este libro hay {unofficial.join(" y ")}: se muestran con su estado y no entran al promedio.
        </Notice>
      )}
      <Card
        flush={filled}
        title={`${section.course.code} · sección ${section.number}`}
        meta={`${section.course.name} · período ${section.period.code} · ${plural(students.length, "alumno", "alumnos")} · ${plural(
          evaluations.length,
          "evaluación",
          "evaluaciones",
        )}`}
        actions={
          <Button variant="ghost" to={evaluationsUrl}>
            Evaluaciones
          </Button>
        }
      >
        {evaluations.length === 0 ? (
          <EmptyState action={{ label: "Ir a evaluaciones", to: evaluationsUrl }}>
            Esta sección todavía no tiene evaluaciones.
          </EmptyState>
        ) : students.length === 0 ? (
          <EmptyState>Esta sección todavía no tiene alumnos inscritos.</EmptyState>
        ) : (
          // La tabla puede ser más ancha que la pantalla: se desplaza dentro de su marco, que
          // recibe el foco para poder moverla con el teclado.
          <div className="sga-table-wrap sga-gradebook" role="region" aria-label="Libro de notas" tabIndex={0}>
            <table className="sga-table">
              <caption className="sga-sr-only">Notas por alumno y evaluación</caption>
              <thead>
                <tr>
                  <th scope="col">Alumno</th>
                  {evaluations.map((evaluation) => (
                    <th key={evaluation.id} scope="col" className="sga-table__num">
                      {evaluation.name}
                      <span className="sga-table__sub">
                        {evaluation.weight === null ? "Sin ponderación" : formatPercent(evaluation.weight)}
                      </span>
                    </th>
                  ))}
                  <th scope="col" className="sga-table__num">
                    Promedio
                  </th>
                </tr>
              </thead>
              <tbody>
                {students.map((row) => (
                  <tr key={row.enrollment}>
                    <th scope="row">
                      {row.student.full_name}
                      <span className="sga-table__sub">{row.student.email}</span>
                    </th>
                    {evaluations.map((evaluation) => (
                      <td key={evaluation.id} className="sga-table__num">
                        <GradeCell grade={row.grades[String(evaluation.id)]} />
                      </td>
                    ))}
                    <td className="sga-table__num">
                      {row.average === null ? (
                        <Dash label={weights.valid ? "sin notas oficiales con ponderación" : "sin promedio"} />
                      ) : (
                        <span className="sga-num sga-gradebook__average">{formatAverage(row.average)}</span>
                      )}
                      {weights.valid && (
                        <span className="sga-table__sub sga-num">Evaluado: {formatPercent(row.evaluated_weight)}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <PageActions>
        <Button variant="secondary" size="lg" icon="arrow-left" to="/mis-secciones">
          Volver a mis secciones
        </Button>
      </PageActions>
    </div>
  );
}
