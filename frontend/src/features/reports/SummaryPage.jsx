import { useEffect, useState } from "react";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, ErrorBlock, Metric, MetricStrip } from "../../components/ui";
import { formatPercent } from "../grades/format";
import { formatGrade } from "../grades/gradeFormat";
import ReportFilters from "./ReportFilters";
import { useReportFilters } from "./useReportFilters";

const SUMMARY_URL = "/api/reports/summary/";

// Resumen consolidado del Directorio (E10-01), filtrable por universidad (E10-02) y período
// (E10-03): estructura institucional, notas y asistencia, de solo lectura.
export default function SummaryPage() {
  const { universities, periods, university, setUniversity, period, setPeriod, loadError, reportError, retry, attempt } =
    useReportFilters();
  const [summary, setSummary] = useState(null);

  usePageTitle("Resumen", [{ label: "Resumen" }]);

  useEffect(() => {
    setSummary(null);
    const params = new URLSearchParams();
    if (university) params.set("university", university);
    if (period) params.set("period", period);
    const query = params.toString() ? `?${params}` : "";
    apiFetch(`${SUMMARY_URL}${query}`)
      .then(setSummary)
      .catch(reportError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [university, period, attempt]);

  return (
    <div className="sga-page">
      <ReportFilters
        universities={universities}
        periods={periods}
        university={university}
        onUniversityChange={setUniversity}
        period={period}
        onPeriodChange={setPeriod}
      />
      {loadError ? (
        <Card>
          <ErrorBlock message="No se pudo cargar el resumen." onRetry={retry} />
        </Card>
      ) : (
        <>
          <MetricStrip>
            <Metric label="Universidades" value={summary?.universities_count} loading={!summary} />
            <Metric label="Facultades" value={summary?.faculties_count} loading={!summary} />
            <Metric label="Carreras" value={summary?.programs_count} loading={!summary} />
            <Metric label="Secciones" value={summary?.sections_count} caption="con profesor asignado" loading={!summary} />
          </MetricStrip>
          <MetricStrip>
            <Metric label="Profesores" value={summary?.professors_count} loading={!summary} />
            <Metric label="Alumnos" value={summary?.students_count} caption="inscritos" loading={!summary} />
            <Metric
              label="Nota promedio"
              value={summary && summary.average_grade != null ? formatGrade(summary.average_grade) : "—"}
              loading={!summary}
            />
            <Metric
              label="Asistencia"
              value={summary && summary.attendance_percentage != null ? formatPercent(summary.attendance_percentage) : "—"}
              loading={!summary}
            />
          </MetricStrip>
        </>
      )}
    </div>
  );
}
