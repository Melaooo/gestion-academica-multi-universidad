import { useEffect, useState } from "react";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, DataTable, ErrorBlock } from "../../components/ui";
import { formatPercent } from "../grades/format";
import { formatGrade } from "../grades/gradeFormat";
import ReportFilters from "./ReportFilters";
import { useReportFilters } from "./useReportFilters";

const PROFESSORS_URL = "/api/reports/professors/";

// Indicadores académicos por profesor (E10-07): secciones a cargo, nota oficial promedio y
// porcentaje de asistencia, de las universidades a las que el Directorio tiene acceso.
export default function ProfessorReportPage() {
  const { universities, periods, university, setUniversity, period, setPeriod, loadError, reportError, retry, attempt } =
    useReportFilters();
  const [professors, setProfessors] = useState(null);

  usePageTitle("Desempeño docente", [{ label: "Desempeño docente" }]);

  useEffect(() => {
    setProfessors(null);
    const params = new URLSearchParams();
    if (university) params.set("university", university);
    if (period) params.set("period", period);
    const query = params.toString() ? `?${params}` : "";
    apiFetch(`${PROFESSORS_URL}${query}`)
      .then(setProfessors)
      .catch(reportError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [university, period, attempt]);

  const showUniversityColumn = !university && universities && universities.length > 1;

  const columns = [
    { key: "professor", label: "Profesor", render: (row) => row.professor.full_name },
    ...(showUniversityColumn ? [{ key: "university", label: "Universidad", render: (row) => row.university.name }] : []),
    { key: "sections_count", label: "Secciones", align: "right" },
    {
      key: "average_grade",
      label: "Nota promedio",
      align: "right",
      render: (row) => (row.average_grade != null ? formatGrade(row.average_grade) : "—"),
    },
    {
      key: "attendance_percentage",
      label: "Asistencia",
      align: "right",
      render: (row) => (row.attendance_percentage != null ? formatPercent(row.attendance_percentage) : "—"),
    },
  ];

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
          <ErrorBlock message="No se pudo cargar el reporte." onRetry={retry} />
        </Card>
      ) : (
        <Card flush>
          <DataTable
            columns={columns}
            rows={professors ?? []}
            rowKey={(row) => row.professor.id}
            loading={professors === null}
            caption="Desempeño docente"
            empty="No hay profesores con secciones en el alcance seleccionado."
          />
        </Card>
      )}
    </div>
  );
}
