import { useEffect, useState } from "react";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, EmptyState, ErrorBlock, LoadingRows, StatusChip } from "../../components/ui";

import "./academics.css";

const MY_SECTIONS_URL = "/api/academics/my-sections/";

// «SIGLA · sección N»: los enlaces se repiten en cada tarjeta, así su nombre accesible dice de cuál son.
function sectionLabel(section) {
  return `${section.course.code} · sección ${section.number}`;
}

// Mis secciones (E2-20): las secciones que el Profesor tiene asignadas, como las tarjetas de
// curso del Figma (J2-01 «Mis cursos»): chip de estado, «SIGLA · Nombre», la sección con sus
// inscritos y su período, la carrera y la universidad, y los accesos a su gestión académica.
// Las desactivadas llevan la barra gris, porque siguen siendo suyas pero ya no admiten cambios.
export default function MySectionsPage() {
  const [sections, setSections] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  usePageTitle("Mis secciones", [{ label: "Inicio", to: "/inicio" }, { label: "Mis secciones" }]);

  useEffect(() => {
    apiFetch(MY_SECTIONS_URL)
      .then((data) => {
        setSections(data);
        setError(null);
      })
      .catch(() => setError("No se pudieron cargar tus secciones."));
  }, [attempt]);

  return (
    <div className="sga-page">
      {error && (
        <ErrorBlock
          message={error}
          onRetry={() => {
            setError(null);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {sections === null && !error && (
        <Card>
          <LoadingRows rows={3} columns={3} />
        </Card>
      )}
      {sections?.length === 0 && <EmptyState>No tienes secciones asignadas.</EmptyState>}
      {sections?.length > 0 && (
        <div className="sga-academics-grid">
          {sections.map((section) => (
            <Card
              key={section.id}
              as="article"
              className={`sga-academics-course${section.is_active ? "" : " sga-academics-course--inactive"}`}
            >
              <StatusChip tone={section.is_active ? "success" : "neutral"} className="sga-academics-course__chip">
                {section.is_active ? "Activa" : "Desactivada"}
              </StatusChip>
              <h2 className="sga-academics-course__title">
                {section.course.code} · {section.course.name}
              </h2>
              <p className="sga-academics-course__meta">
                Sección {section.number} · {section.student_count}{" "}
                {section.student_count === 1 ? "inscrito" : "inscritos"} · {section.period.code}
              </p>
              <p className="sga-academics-course__meta">
                {section.program.name} · {section.university.name}
              </p>
              <div className="sga-academics-course__links">
                <Button
                  variant="ghost"
                  to={`/mis-cursos/${section.id}/cronograma`}
                  aria-label={`Cronograma de ${sectionLabel(section)}`}
                >
                  Cronograma
                </Button>
                <Button
                  variant="ghost"
                  to={`/mis-secciones/${section.id}/alumnos`}
                  aria-label={`Alumnos de ${sectionLabel(section)}`}
                >
                  Alumnos
                </Button>
                <Button
                  variant="ghost"
                  to={`/mis-secciones/${section.id}/apoyo`}
                  aria-label={`Ayudantes y correctores de ${sectionLabel(section)}`}
                >
                  Ayudantes y correctores
                </Button>
                <Button
                  variant="ghost"
                  to={`/mis-secciones/${section.id}/evaluaciones`}
                  aria-label={`Evaluaciones de ${sectionLabel(section)}`}
                >
                  Evaluaciones
                </Button>
                <Button
                  variant="ghost"
                  to={`/mis-secciones/${section.id}/libro-de-notas`}
                  aria-label={`Libro de notas de ${sectionLabel(section)}`}
                >
                  Libro de notas
                </Button>
                <Button
                  variant="ghost"
                  to={`/mis-secciones/${section.id}/excepciones`}
                  aria-label={`Excepciones de ${sectionLabel(section)}`}
                >
                  Excepciones
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
