import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, EmptyState, ErrorBlock, LoadingRows, Notice, PageActions } from "../../components/ui";
import GradeSummary from "./GradeSummary";
import ScopeFilters from "./ScopeFilters";
import SectionOverview from "./SectionOverview";
import { usePeriodFilter } from "./usePeriodFilter";

// Una tarjeta por sección con los indicadores de sus evaluaciones y un enlace a su detalle, que conserva
// el período elegido (`linkQuery`). El resumen de notas de la sección (promedio, aprobación…) no va
// aquí: está en el detalle.
function SectionCard({ courseId, overview, linkQuery }) {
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
        <Button variant="secondary" to={`/reportes/notas/cursos/${courseId}/secciones/${section.id}${linkQuery}`}>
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
// y abajo una tarjeta por sección del período elegido (punto 17), que viaja en la URL desde la lista
// de cursos y se conserva al entrar a una sección. Cada alumno se ve en el detalle de su sección.
export default function CourseGradeReportPage() {
  const { courseId } = useParams();
  const { periods, period, setPeriod, apiQuery, linkQuery, loadError, retry, attempt } = usePeriodFilter("faculty");

  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    // Sin saber el período (los períodos aún no llegan) no se piden datos: serían los del período equivocado.
    if (period === null) return undefined;

    // Si el usuario cambia el período antes de que llegue la respuesta, la anterior se descarta.
    let current = true;
    apiFetch(`/api/reports/faculty/courses/${courseId}/grade-report/${apiQuery}`)
      .then((loaded) => {
        if (!current) return;
        setData(loaded);
        setError(null);
      })
      .catch((failure) => {
        if (current) setError(failure);
      });
    return () => {
      current = false;
    };
  }, [courseId, period, apiQuery, attempt]);

  const listLink = `/reportes/notas${linkQuery}`;

  usePageTitle(data ? `Reporte · ${data.course.code}` : "Reporte de notas", [
    { label: "Inicio", to: "/inicio" },
    { label: "Reportes de notas", to: listLink },
    { label: data?.course.code ?? "Reporte" },
  ]);

  function reload() {
    setError(null);
    retry();
  }

  const failure = loadError ?? error;

  if (failure) {
    const notAllowed = failure.status === 403;
    const notFound = failure.status === 404;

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
            onRetry={notAllowed || notFound ? undefined : reload}
          />
        </Card>
      </div>
    );
  }

  // Los datos de otro curso (se llegó aquí desde otro, con el componente aún montado) no se muestran.
  if (!data || String(data.course.id) !== courseId) {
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
      <ScopeFilters periods={periods} period={period ?? ""} onPeriodChange={setPeriod} allowAll={false} />
      <Card title={`${course.code} · ${course.name}`} meta={`${course.program.name} · ${course.faculty.name}`}>
        {sections.length === 0 && (
          <EmptyState>
            {period ? "Este curso no tiene secciones en el período elegido." : "Este curso todavía no tiene secciones."}
          </EmptyState>
        )}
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
        <SectionCard key={overview.section.id} courseId={courseId} overview={overview} linkQuery={linkQuery} />
      ))}

      <PageActions>
        <Button variant="secondary" size="lg" icon="arrow-left" to={listLink}>
          Volver a reportes
        </Button>
      </PageActions>
    </div>
  );
}
