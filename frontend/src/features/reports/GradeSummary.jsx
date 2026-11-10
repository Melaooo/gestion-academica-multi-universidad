import { EmptyState, Metric, MetricStrip } from "../../components/ui";
import { formatPercent } from "../grades/format";
import { formatGrade } from "../grades/gradeFormat";
import { formatIndicator, reasonText } from "./reportFormat";

// Una métrica a partir de un indicador {value, reason}. Si falta, muestra un guion y, de subtítulo,
// por qué falta (acuerdo común de indicadores, punto 20).
function IndicatorMetric({ label, indicator, format, caption }) {
  const missing = indicator.value === null;
  return (
    <Metric
      label={label}
      value={formatIndicator(indicator, format)}
      caption={missing ? reasonText(indicator.reason) : caption}
    />
  );
}

// Cuántas inscripciones no tienen promedio, y por qué: «1 sin notas · 2 con ponderaciones inválidas».
function withoutAverageCaption({ no_grades: noGrades, invalid_weights: invalidWeights }) {
  const parts = [];
  if (noGrades > 0) parts.push(`${noGrades} sin notas`);
  if (invalidWeights > 0) parts.push(`${invalidWeights} con ponderaciones inválidas`);
  return parts.length > 0 ? parts.join(" · ") : "todas con promedio";
}

const INDICATORS = ["average", "passing_rate", "min", "max", "average_progress"];

// El resumen de notas de un grupo de inscripciones (un curso o una sección): promedio, aprobación,
// avance, mínimo, máximo y cuántas inscripciones no tienen promedio. `scope` completa el mensaje de
// «sin métricas»: «este curso», «esta sección».
export default function GradeSummary({ summary, scope }) {
  const { enrollments } = summary;

  // Si no hay ninguna métrica, un solo mensaje con la razón (punto 19), no cinco recuadros vacíos.
  if (INDICATORS.every((name) => summary[name].value === null)) {
    const reason = summary.average.reason;
    return (
      <EmptyState title={`Sin métricas para mostrar en ${scope}.`}>
        {reason === "invalid_weights"
          ? `${reasonText(reason)} Los promedios no se calculan hasta que sumen 100 %.`
          : "Para empezar a verlas deben haber notas oficiales registradas."}
      </EmptyState>
    );
  }

  return (
    <>
      <MetricStrip>
        <IndicatorMetric
          label="Promedio"
          indicator={summary.average}
          format={formatGrade}
          caption={`${enrollments.with_average} de ${enrollments.total} inscripciones`}
        />
        <IndicatorMetric
          label="Aprobación"
          indicator={summary.passing_rate}
          format={formatPercent}
          caption="a la fecha"
        />
        <IndicatorMetric
          label="Avance medio"
          indicator={summary.average_progress}
          format={formatPercent}
          caption="de la nota ya evaluada"
        />
      </MetricStrip>
      <MetricStrip>
        <IndicatorMetric label="Nota mínima" indicator={summary.min} format={formatGrade} />
        <IndicatorMetric label="Nota máxima" indicator={summary.max} format={formatGrade} />
        <Metric
          label="Sin promedio"
          value={String(enrollments.total - enrollments.with_average)}
          caption={withoutAverageCaption(enrollments.without_average)}
        />
      </MetricStrip>
    </>
  );
}
