import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, EmptyState, ErrorBlock, LoadingRows, Notice, PageActions } from "../../components/ui";
import GradeSummary from "./GradeSummary";
import SectionOverview from "./SectionOverview";

// Una tarjeta por sección con los indicadores de sus evaluaciones y un enlace a su detalle. El resumen
// de notas de la sección (promedio, aprobación…) no va aquí: está en el detalle.
function SectionCard({ courseId, overview }) {
  const { section, summary, evaluations } = overview;
  const meta = [
    `período ${section.period.code}`,
    `${summary.enrollments.total} ${summary.enrollments.total === 1 ? "inscripción" : "inscripciones"}`,
    `${evaluations.length} ${evaluations.length === 1 ? "evaluación" : "evaluaciones"}`,
  ].join(" · ");

  return (
    <Card
      title={`Sección ${section.number}`}
      meta={meta}
      actions={
        <Button variant="secondary" to={`/reportes/notas/cursos/${courseId}/secciones/${section.id}`}>
          Ver detalle
        </Button>
      }
    >
      <SectionOverview overview={overview} showSummary={false} />
    </Card>
  );
}

// «Hay 1 nota pendiente…» / «Hay 3 notas pendientes…»: las pendientes no cuentan en ningún promedio.
function PendingNotice({ count }) {
  return (
    <Notice tone="warning" title="Notas pendientes de validación">
      Hay {count} {count === 1 ? "nota pendiente" : "notas pendientes"} de validación en este curso. No cuentan en
      ningún promedio hasta que se aprueben.
    </Notice>
  );
}

// Reporte de notas de un curso para el Admin de Facultad (E10-04): arriba el resumen de todo el curso
// y abajo una tarjeta por sección. Cada alumno se ve en el detalle de su sección.
export default function CourseGradeReportPage() {
  const { courseId } = useParams();

  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    apiFetch(`/api/reports/faculty/courses/${courseId}/grade-report/`)
      .then((loaded) => {
        setData(loaded);
        setError(null);
      })
      .catch(setError);
  }, [courseId, attempt]);

  usePageTitle(data ? `Reporte · ${data.course.code}` : "Reporte de notas", [
    { label: "Inicio", to: "/inicio" },
    { label: "Reportes de notas", to: "/reportes/notas" },
    { label: data?.course.code ?? "Reporte" },
  ]);

  if (error) {
    const notAllowed = error.status === 403;
    const notFound = error.status === 404;

    return (
      <div className="sga-page">
        <Card>
          <ErrorBlock
            message={
              notAllowed
                ? "No tienes autorización para consultar este reporte."
                : notFound
                  ? "El curso no existe o no pertenece a tu facultad."
                  : "No se pudo cargar el reporte de notas."
            }
            onRetry={
              notAllowed || notFound
                ? undefined
                : () => {
                    setError(null);
                    setAttempt((current) => current + 1);
                  }
            }
          />
        </Card>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Reporte de notas">
          <LoadingRows rows={4} columns={4} label="Cargando reporte de notas" />
        </Card>
      </div>
    );
  }

  const { course, summary, pending_grades: pendingGrades, sections } = data;

  return (
    <div className="sga-page">
      <Card title={`${course.code} · ${course.name}`} meta={`${course.program.name} · ${course.faculty.name}`}>
        {sections.length === 0 && <EmptyState>Este curso todavía no tiene secciones.</EmptyState>}
      </Card>

      {sections.length > 0 && (
        <Card
          title="Resumen del curso"
          meta={`Junta las inscripciones de ${sections.length} ${sections.length === 1 ? "sección" : "secciones"}. Las evaluaciones se ven dentro de cada sección.`}
        >
          <div className="sga-page__section">
            {pendingGrades > 0 && <PendingNotice count={pendingGrades} />}
            <GradeSummary summary={summary} scope="este curso" />
          </div>
        </Card>
      )}

      {sections.map((overview) => (
        <SectionCard key={overview.section.id} courseId={courseId} overview={overview} />
      ))}

      <PageActions>
        <Button variant="secondary" size="lg" icon="arrow-left" to="/reportes/notas">
          Volver a reportes
        </Button>
      </PageActions>
    </div>
  );
}
