import { EmptyState, Notice } from "../../components/ui";
import { formatPercent } from "../grades/format";
import EvaluationIndicators from "./EvaluationIndicators";
import GradeSummary from "./GradeSummary";

// Lo que se ve de una sección en el reporte de notas (E10-04): los avisos, el resumen de notas y los
// indicadores de cada evaluación. La tarjeta del curso lo usa con `showSummary={false}`, porque ahí
// solo van las evaluaciones: el resumen de la sección vive en su detalle.
export default function SectionOverview({ overview, showSummary = true }) {
  const { section, weights, summary, evaluations } = overview;

  return (
    <div className="sga-page__section">
      {!section.is_active && (
        <Notice tone="warning" title="Sección desactivada">
          Esta sección está desactivada.
        </Notice>
      )}

      {evaluations.length === 0 ? (
        <EmptyState>Esta sección todavía no tiene evaluaciones.</EmptyState>
      ) : (
        <>
          {/* Con ponderaciones inválidas no hay ningún promedio que resumir: se avisa en su lugar. */}
          {!weights.valid && (
            <Notice tone="warning" title="Las ponderaciones no son válidas">
              Total actual: {formatPercent(weights.total)}. Los promedios no se calculan hasta que las
              ponderaciones sumen 100 %.
            </Notice>
          )}
          {weights.valid && showSummary && <GradeSummary summary={summary} scope="esta sección" />}
          <EvaluationIndicators evaluations={evaluations} />
        </>
      )}
    </div>
  );
}
