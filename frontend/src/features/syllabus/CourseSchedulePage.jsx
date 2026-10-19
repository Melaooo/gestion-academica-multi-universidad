import { useEffect, useState } from "react";

import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";
import { getCurrentStructure, openStructure } from "./api";
import StructureProposal from "./StructureProposal";
import StructureView from "./StructureView";
import { formatDate } from "./statuses";
import "./syllabus.css";
import { useCourse } from "./useCourse";

// Cronograma de la sección: unidades y actividades con fecha (estructura de la sección del
// contrato de E3). El profesor sigue su propuesta abierta o crea una; el alumno ve la vigente.
export default function CourseSchedulePage() {
  const { section, found, isProfessor } = useCourse();

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[
          { label: "Inicio", to: "/inicio" },
          { label: "Mis cursos", to: "/mis-cursos" },
          { label: section ? section.course.code : "Curso" },
          { label: "Cronograma" },
        ]}
        title="Cronograma de la sección"
      />
      <div className="org-content">
        {found === null && <p className="org-empty">Cargando…</p>}
        {found === false && <p className="org-error">El curso no existe.</p>}
        {section && (isProfessor ? <ProfessorSchedule section={section} /> : <StudentSchedule section={section} />)}
      </div>
    </section>
  );
}

// Versión vigente: cuándo y quién la aprobó, y su contenido. Al alumno la API no le manda
// quién la aprobó, así que para él solo sale la fecha.
function CurrentVersion({ structure }) {
  return (
    <>
      <div className="syl-summary">
        <span className="org-badge syl-badge-approved">Vigente</span>
        <span>
          Aprobada el {formatDate(structure.reviewed_at)}
          {structure.reviewed_by && ` por ${structure.reviewed_by}`}
        </span>
      </div>
      <StructureView structure={structure} />
    </>
  );
}

function ProfessorSchedule({ section }) {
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
          <p className="syl-notice">Los alumnos siguen viendo la versión vigente hasta que se apruebe esta propuesta.</p>
        )}
        <StructureProposal key={open.id} id={open.id} onSubmitted={reloadSections} />
      </>
    );
  }

  const action = (
    <div className="org-actions">
      <button className="org-btn-primary" type="button" disabled={!section.is_active || opening} onClick={handleOpen}>
        {section.current_structure ? "Proponer cambio" : "Crear cronograma"}
      </button>
    </div>
  );

  return (
    <>
      {error && <p className="org-error">{error}</p>}
      {!section.is_active && <p className="syl-notice">La sección está desactivada: no se pueden crear propuestas.</p>}
      {section.current_structure ? (
        <>
          {current ? <CurrentVersion structure={current} /> : !error && <p className="org-empty">Cargando…</p>}
          {action}
        </>
      ) : (
        <>
          <p className="org-empty">Esta sección todavía no tiene cronograma. Crea una propuesta con sus unidades y fechas.</p>
          {action}
        </>
      )}
    </>
  );
}

function StudentSchedule({ section }) {
  const [structure, setStructure] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    getCurrentStructure(section.id)
      .then(setStructure)
      .catch((err) => setError(err.data?.detail ?? "No se pudo cargar el cronograma."));
  }, [section.id]);

  if (error) return <p className="syl-notice">{error}</p>;
  return structure ? <CurrentVersion structure={structure} /> : <p className="org-empty">Cargando…</p>;
}
