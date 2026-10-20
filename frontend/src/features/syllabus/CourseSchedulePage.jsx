import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, EmptyState, ErrorBlock, LoadingRows, Notice, PageActions, StatusChip } from "../../components/ui";
import { getCurrentStructure, openStructure } from "./api";
import CourseFields from "./CourseFields";
import StructureProposal from "./StructureProposal";
import StructureView from "./StructureView";
import { formatDate } from "./statuses";
import "./syllabus.css";
import { useCourse } from "./useCourse";

// Cronograma de la sección: unidades y actividades con fecha (estructura de la sección del
// contrato de E3). El profesor sigue su propuesta abierta o crea una; el alumno ve la vigente.
// Diseño del Figma J2 · 02: datos del curso arriba, la tarjeta «Cronograma del curso» y las acciones.
export default function CourseSchedulePage() {
  const { sectionId } = useParams();
  const { section, found, isProfessor } = useCourse();

  usePageTitle("Cronograma de la sección", [
    { label: "Inicio", to: "/inicio" },
    { label: "Mis cursos", to: "/mis-cursos" },
    { label: section ? section.course.code : "Curso", to: `/mis-cursos/${sectionId}` },
    { label: "Cronograma" },
  ]);

  // El syllabus del curso tiene su propia pantalla; se llega desde la tarjeta del cronograma.
  const syllabusLink = (
    <Button variant="ghost" icon="file" to={`/mis-cursos/${sectionId}/syllabus`}>
      Ver syllabus del curso
    </Button>
  );

  return (
    <div className="sga-page">
      {found === null && (
        <Card title="Cronograma del curso">
          <LoadingRows rows={4} columns={3} />
        </Card>
      )}
      {found === false && <Notice tone="danger">El curso no existe.</Notice>}
      {section && (
        <>
          <CourseFields
            fields={[
              ["Sigla", section.course.code],
              ["Sección", section.number],
              ["Período", section.period.code],
            ]}
          />
          {isProfessor ? (
            <ProfessorSchedule section={section} actions={syllabusLink} />
          ) : (
            <StudentSchedule section={section} actions={syllabusLink} />
          )}
        </>
      )}
    </div>
  );
}

// Versión vigente: cuándo y quién la aprobó, y su contenido. Al alumno la API no le manda
// quién la aprobó, así que para él solo sale la fecha.
function CurrentVersion({ structure }) {
  return (
    <div className="sga-syllabus-stack">
      <div className="sga-syllabus-summary">
        <StatusChip tone="success">Vigente</StatusChip>
        <span>
          Aprobada el {formatDate(structure.reviewed_at)}
          {structure.reviewed_by && ` por ${structure.reviewed_by}`}
        </span>
      </div>
      <StructureView structure={structure} />
    </div>
  );
}

function ProfessorSchedule({ section, actions }) {
  const { reloadSections } = useCourse();
  const [current, setCurrent] = useState(null);
  const [error, setError] = useState(null);
  const [opening, setOpening] = useState(false);
  const open = section.open_structure;

  useEffect(() => {
    if (open || !section.current_structure) return;
    getCurrentStructure(section.id)
      .then(setCurrent)
      .catch((err) => setError(err.data?.detail ?? "No se pudo cargar la versión vigente."));
  }, [open, section.id, section.current_structure]);

  async function handleOpen() {
    setError(null);
    setOpening(true);
    try {
      await openStructure(section.id);
      await reloadSections();
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo crear la propuesta.");
    }
    setOpening(false);
  }

  if (open) {
    return (
      <>
        {section.current_structure && (
          <Notice tone="info">Los alumnos siguen viendo la versión vigente hasta que se apruebe esta propuesta.</Notice>
        )}
        <StructureProposal key={open.id} id={open.id} onSubmitted={reloadSections} actions={actions} />
      </>
    );
  }

  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      {!section.is_active && <Notice tone="warning">La sección está desactivada: no se pueden crear propuestas.</Notice>}
      <Card title="Cronograma del curso" actions={actions}>
        {!section.current_structure ? (
          <EmptyState>Esta sección todavía no tiene cronograma. Crea una propuesta con sus unidades y fechas.</EmptyState>
        ) : current ? (
          <CurrentVersion structure={current} />
        ) : (
          !error && <LoadingRows rows={4} columns={3} />
        )}
      </Card>
      <PageActions>
        <Button size="lg" pending={opening} disabled={!section.is_active} onClick={handleOpen}>
          {section.current_structure ? "Proponer cambio" : "Crear cronograma"}
        </Button>
      </PageActions>
    </>
  );
}

function StudentSchedule({ section, actions }) {
  const [structure, setStructure] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    setError(null);
    getCurrentStructure(section.id)
      .then(setStructure)
      .catch((err) => setError(err));
  }, [section.id]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <Card title="Cronograma del curso" actions={actions}>
      {error ? (
        // 404: todavía no hay cronograma aprobado; cualquier otro error se puede reintentar más tarde.
        error.status === 404 ? (
          <EmptyState>{error.data?.detail ?? "La sección todavía no tiene cronograma aprobado."}</EmptyState>
        ) : (
          <ErrorBlock message={error.data?.detail ?? "No se pudo cargar el cronograma."} onRetry={load} />
        )
      ) : structure ? (
        <CurrentVersion structure={structure} />
      ) : (
        <LoadingRows rows={4} columns={3} />
      )}
    </Card>
  );
}
