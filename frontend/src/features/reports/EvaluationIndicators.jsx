import { DataTable, EmptyState } from "../../components/ui";
import { formatDate, formatPercent } from "../grades/format";
import { formatGrade } from "../grades/gradeFormat";
import Dash from "./Dash";
import { reasonText } from "./reportFormat";

// Un indicador dentro de una celda: su valor, o un guion que dice por qué falta.
function IndicatorCell({ indicator, format }) {
  if (indicator.value === null) return <Dash label={reasonText(indicator.reason)} />;
  return <span className="sga-num">{format(indicator.value)}</span>;
}

// Cuántas inscripciones rindieron: «75 %» y debajo «3 de 4».
function RateCell({ indicator, count, total }) {
  return (
    <>
      <IndicatorCell indicator={indicator} format={formatPercent} />
      <span className="sga-table__sub">
        {count} de {total}
      </span>
    </>
  );
}

// El nombre de la evaluación, con su fecha (si la tiene) y su ponderación debajo.
function EvaluationName({ item }) {
  const { evaluation } = item;
  const weight = evaluation.weight === null ? "Sin ponderación" : formatPercent(evaluation.weight);
  const detail = evaluation.date ? `${formatDate(evaluation.date)} · ${weight}` : weight;
  return (
    <>
      {evaluation.name}
      <span className="sga-table__sub">{detail}</span>
    </>
  );
}

const COLUMNS = [
  { key: "evaluation", label: "Evaluación", render: (item) => <EvaluationName item={item} /> },
  {
    key: "average",
    label: "Promedio",
    align: "right",
    render: (item) => <IndicatorCell indicator={item.average} format={formatGrade} />,
  },
  {
    key: "min",
    label: "Mínima",
    align: "right",
    render: (item) => <IndicatorCell indicator={item.min} format={formatGrade} />,
  },
  {
    key: "max",
    label: "Máxima",
    align: "right",
    render: (item) => <IndicatorCell indicator={item.max} format={formatGrade} />,
  },
  {
    key: "official",
    label: "Rendidas",
    align: "right",
    render: (item) => (
      <RateCell indicator={item.official_rate} count={item.counts.official} total={item.counts.enrollments} />
    ),
  },
  {
    key: "pending",
    label: "Pendientes",
    align: "right",
    render: (item) => (
      <RateCell indicator={item.pending_rate} count={item.counts.pending} total={item.counts.enrollments} />
    ),
  },
];

// Los indicadores de cada evaluación de una sección (E10-04): promedio, mínima y máxima de las notas
// oficiales, y qué porcentaje de las inscripciones rindió (con nota oficial) o está pendiente de
// validación. Las pendientes se cuentan aparte y no entran a ningún promedio.
export default function EvaluationIndicators({ evaluations }) {
  if (evaluations.length === 0) {
    return <EmptyState>Esta sección todavía no tiene evaluaciones.</EmptyState>;
  }

  return (
    <DataTable
      columns={COLUMNS}
      rows={evaluations}
      rowKey={(item) => item.evaluation.id}
      caption="Indicadores por evaluación"
    />
  );
}
