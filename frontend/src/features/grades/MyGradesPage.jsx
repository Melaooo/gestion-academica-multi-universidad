import { useEffect, useState } from "react";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, DataTable, EmptyState, ErrorBlock, LoadingRows } from "../../components/ui";
import { formatDate, formatPercent } from "./format";
import { formatAverage, formatGrade, isPartial } from "./gradeFormat";

import "./grades.css";

function Dash({ label }) {
  return (
    <span className="sga-dash">
      — <span className="sga-sr-only">{label}</span>
    </span>
  );
}

const COLUMNS = [
  { key: "name", label: "Evaluación", render: (evaluation) => <span className="sga-table__cell-main">{evaluation.name}</span> },
  {
    key: "date",
    label: "Fecha",
    render: (evaluation) =>
      evaluation.date ? <span className="sga-num">{formatDate(evaluation.date)}</span> : <Dash label="sin fecha" />,
  },
  {
    key: "weight",
    label: "Ponderación",
    align: "right",
    render: (evaluation) =>
      evaluation.weight === null ? (
        <Dash label="sin ponderación" />
      ) : (
        <span className="sga-num">{formatPercent(evaluation.weight)}</span>
      ),
  },
  {
    key: "grade",
    label: "Nota",
    align: "right",
    render: (evaluation) =>
      evaluation.grade === null ? (
        <span className="sga-dash">Sin nota aún</span>
      ) : (
        <span className="sga-num">{formatGrade(evaluation.grade)}</span>
      ),
  },
];

// El promedio de la sección: parcial mientras falte ponderación por evaluar, y no disponible
// mientras las ponderaciones de la sección no sumen 100 %.
function Average({ entry }) {
  const { weights, average, evaluated_weight: evaluated } = entry;
  let caption = null;
  if (!weights.valid) caption = "El promedio aún no está disponible";
  else if (average === null) caption = "Aún no tienes notas que cuenten en el promedio";
  else if (isPartial(evaluated)) caption = `sobre el ${formatPercent(evaluated)} evaluado`;
  const ready = weights.valid && average !== null;
  return (
    <div className="sga-grades-average">
      <p className="sga-grades-average__label">Promedio</p>
      {ready ? (
        <p className="sga-grades-average__value sga-num">{formatAverage(average)}</p>
      ) : (
        <p className="sga-grades-average__value sga-dash" aria-hidden="true">
          —
        </p>
      )}
      {caption && <p className="sga-grades-average__caption">{caption}</p>}
    </div>
  );
}

// Mis notas (E6-12): cada sección en la que el Alumno está inscrito, con sus evaluaciones, su
// propia nota oficial en cada una y su promedio. La API no entrega notas pendientes de
// validación ni notas de otros alumnos; responde 403 a cualquier otro rol.
export default function MyGradesPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  usePageTitle("Mis notas", [{ label: "Inicio", to: "/inicio" }, { label: "Mis notas" }]);

  useEffect(() => {
    apiFetch("/api/grades/my-grades/")
      .then((loaded) => {
        setData(loaded);
        setError(null);
      })
      .catch(() => setError("No se pudieron cargar tus notas."));
  }, [attempt]);

  if (error) {
    return (
      <div className="sga-page">
        <ErrorBlock
          message={error}
          onRetry={() => {
            setError(null);
            setAttempt((n) => n + 1);
          }}
        />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Mis notas">
          <LoadingRows rows={3} columns={4} />
        </Card>
      </div>
    );
  }

  if (data.sections.length === 0) {
    return (
      <div className="sga-page">
        <EmptyState>No estás inscrito en ninguna sección.</EmptyState>
      </div>
    );
  }

  return (
    <div className="sga-page">
      {data.sections.map((entry) => {
        const { section, evaluations } = entry;
        const name = `${section.course.code} · ${section.course.name}`;
        return (
          <Card
            key={section.id}
            as="article"
            aria-label={name}
            flush={evaluations.length > 0}
            title={name}
            meta={`Sección ${section.number} · período ${section.period.code}`}
            actions={<Average entry={entry} />}
          >
            {evaluations.length === 0 ? (
              <EmptyState>Esta sección todavía no tiene evaluaciones.</EmptyState>
            ) : (
              <DataTable columns={COLUMNS} rows={evaluations} caption={`Notas de ${name}`} />
            )}
          </Card>
        );
      })}
    </div>
  );
}
