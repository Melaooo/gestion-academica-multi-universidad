import { useEffect, useState } from "react";
import { useLocation, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, ErrorBlock, LoadingRows, PageActions } from "../../components/ui";
import SectionOverview from "./SectionOverview";
import StudentGradesTable from "./StudentGradesTable";

// Detalle de una sección en el reporte de notas del Admin de Facultad (E10-04): su resumen y los
// indicadores de sus evaluaciones, y abajo cada alumno por separado con sus notas oficiales. Una
// sección es de un solo período, así que aquí no hay selector; el `?period=` de la URL solo se
// devuelve al curso y a la lista, para que conserven el período elegido.
export default function SectionGradeReportPage() {
  const { courseId, sectionId } = useParams();
  const { search } = useLocation();

  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    apiFetch(`/api/reports/faculty/sections/${sectionId}/grade-report/`)
      .then((loaded) => {
        setData(loaded);
        setError(null);
      })
      .catch(setError);
  }, [sectionId, attempt]);

  const courseLink = `/reportes/notas/cursos/${courseId}${search}`;

  usePageTitle(data ? `Sección ${data.section.number} · ${data.section.course.code}` : "Reporte de sección", [
    { label: "Inicio", to: "/inicio" },
    { label: "Reportes de notas", to: `/reportes/notas${search}` },
    { label: data?.section.course.code ?? "Curso", to: courseLink },
    { label: data ? `Sección ${data.section.number}` : "Sección" },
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
                  ? "La sección no existe o no pertenece a tu facultad."
                  : "No se pudo cargar el reporte de la sección."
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
        <PageActions>
          <Button variant="secondary" size="lg" icon="arrow-left" to={courseLink}>
            Volver al curso
          </Button>
        </PageActions>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Reporte de sección">
          <LoadingRows rows={4} columns={4} label="Cargando reporte de la sección" />
        </Card>
      </div>
    );
  }

  const { section, evaluations, weights, students } = data;
  const header = [section.course.name, `período ${section.period.code}`].join(" · ");
  const studentsMeta =
    `${students.length} ${students.length === 1 ? "alumno" : "alumnos"} · ` +
    "Los promedios se muestran con dos decimales; el resumen redondea cada uno a un decimal (aprueba con 3,95 o más).";

  return (
    <div className="sga-page">
      <Card title={`${section.course.code} · Sección ${section.number}`} meta={header}>
        <SectionOverview overview={data} />
      </Card>

      <Card flush title="Alumnos" meta={studentsMeta}>
        <StudentGradesTable section={section} evaluations={evaluations} weights={weights} students={students} />
      </Card>

      <PageActions>
        <Button variant="secondary" size="lg" icon="arrow-left" to={courseLink}>
          Volver al curso
        </Button>
      </PageActions>
    </div>
  );
}
