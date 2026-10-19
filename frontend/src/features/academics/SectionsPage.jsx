import { useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "../organization/OrgTopbar";
import SectionProfessorCell from "./SectionProfessorCell";
import useTeachingStaff from "./useTeachingStaff";
import "../organization/organization.css";

import "./academics.css";

const SECTIONS_URL = "/api/academics/sections/";
const PERIODS_URL = "/api/academics/periods/";

// Período en que parte la lista (E2-12): el vigente; si no hay, el próximo en comenzar y, si
// tampoco, el último que terminó. Devuelve el código y no el id, porque para el SuperAdmin un
// mismo código existe una vez por universidad. Sin ninguno parte en "Todos" (null). Los
// desactivados quedan fuera solos: la API les pone status "inactive".
function defaultPeriodCode(periods) {
  const current = periods.find((p) => p.status === "current");
  if (current) return current.code;
  const upcoming = periods.filter((p) => p.status === "upcoming");
  if (upcoming.length > 0) return upcoming.reduce((a, b) => (b.start_date < a.start_date ? b : a)).code;
  const finished = periods.filter((p) => p.status === "finished");
  if (finished.length > 0) return finished.reduce((a, b) => (b.end_date > a.end_date ? b : a)).code;
  return null;
}

// Chips de período: uno por cada código con secciones, más el de partida aunque no tenga,
// del más reciente al más antiguo. Se marca "vigente" si ese período lo está.
function periodChips(sections, periods) {
  const codes = new Set(sections.map((s) => s.academic_period.code));
  const startCode = defaultPeriodCode(periods);
  if (startCode) codes.add(startCode);
  const currentCodes = new Set(periods.filter((p) => p.status === "current").map((p) => p.code));
  return [...codes]
    .sort()
    .reverse()
    .map((code) => {
      const count = sections.filter((s) => s.academic_period.code === code).length;
      return { code, label: `${code}${currentCodes.has(code) ? " · vigente" : ""} (${count})` };
    });
}

function chipClass(selected) {
  return selected ? "academics-chip academics-chip-selected" : "academics-chip";
}

// Mensaje cuando no queda ninguna sección que mostrar, según en qué filtro se vaciaron.
function emptyMessage(sections, inPeriod) {
  if (sections.length === 0) return "No hay secciones registradas.";
  if (inPeriod.length === 0) return "No hay secciones en este período.";
  return "Ninguna sección coincide con la búsqueda.";
}

// Secciones de la carrera (E2-12), adaptado de "01 Directorio de profesores" (J1), como
// CoursesPage. Se cargan una vez y se filtran en el navegador: primero por período (parte en
// el vigente) y después por la búsqueda. El SuperAdmin ve las de todas las carreras, con la
// carrera y la universidad. Las desactivadas van aparte, al final.
export default function SectionsPage() {
  const { session } = useOutletContext();
  const isSuperadmin = session.user.roles.includes("superadmin");
  const program = session.user.program;
  const [sections, setSections] = useState(null);
  const [periods, setPeriods] = useState(null);
  const [error, setError] = useState(null);
  const [periodCode, setPeriodCode] = useState(null);
  const [query, setQuery] = useState("");
  // La planta docente para asignar profesores (E2-15) es solo del Admin de Carrera.
  const { staff, error: staffError } = useTeachingStaff(!isSuperadmin);

  useEffect(() => {
    Promise.all([apiFetch(SECTIONS_URL), apiFetch(PERIODS_URL)])
      .then(([loadedSections, loadedPeriods]) => {
        setSections(loadedSections);
        setPeriods(loadedPeriods);
        setPeriodCode(defaultPeriodCode(loadedPeriods));
      })
      .catch(() => setError("No se pudieron cargar las secciones."));
  }, []);

  // Después de asignar, la fila muestra al profesor nuevo sin volver a pedir la lista.
  function handleAssigned(sectionId, professor) {
    setSections((current) => current.map((s) => (s.id === sectionId ? { ...s, professor } : s)));
  }

  const chips = useMemo(() => (sections && periods ? periodChips(sections, periods) : []), [sections, periods]);

  // Primero el período elegido; las tarjetas cuentan sobre esto, sin la búsqueda.
  const inPeriod = useMemo(() => {
    if (!sections || periodCode === null) return sections;
    return sections.filter((s) => s.academic_period.code === periodCode);
  }, [sections, periodCode]);

  // Después la búsqueda por sigla o nombre del curso; el orden ya viene de la API.
  const visible = useMemo(() => {
    if (!inPeriod) return inPeriod;
    const q = query.trim().toLowerCase();
    if (!q) return inPeriod;
    return inPeriod.filter((s) => {
      return s.course.code.toLowerCase().includes(q) || s.course.name.toLowerCase().includes(q);
    });
  }, [inPeriod, query]);

  const active = visible?.filter((s) => s.is_active) ?? [];
  const inactive = visible?.filter((s) => !s.is_active) ?? [];
  const activeInPeriod = inPeriod?.filter((s) => s.is_active) ?? [];
  const withoutProfessor = activeInPeriod.filter((s) => !s.professor).length;
  const inactiveCount = (inPeriod?.length ?? 0) - activeInPeriod.length;
  // Con "Todos" se mezclan períodos, así que la tabla muestra de cuál es cada sección.
  const showPeriod = periodCode === null;

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Secciones" }]}
        title={!isSuperadmin && program ? `Secciones · ${program.name}` : "Secciones"}
      />
      <div className="org-content">
        {inPeriod && (
          <div className="org-stats">
            <div className="org-stat">
              <p className="org-stat-label">SECCIONES</p>
              <p className="org-stat-value">{activeInPeriod.length}</p>
              <p className="org-stat-caption">activas</p>
            </div>
            <div className="org-stat">
              <p className="org-stat-label">SIN PROFESOR</p>
              <p className="org-stat-value">{withoutProfessor}</p>
              <p className="org-stat-caption">por asignar</p>
            </div>
            <div className="org-stat">
              <p className="org-stat-label">DESACTIVADAS</p>
              <p className="org-stat-value">{inactiveCount}</p>
              <p className="org-stat-caption">fuera de la oferta</p>
            </div>
          </div>
        )}
        <div className="org-toolbar">
          <input
            className="org-search"
            type="search"
            placeholder="Buscar por sigla o nombre del curso…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {sections && (
          <div className="academics-chips" role="group" aria-label="Período">
            <button
              type="button"
              className={chipClass(periodCode === null)}
              aria-pressed={periodCode === null}
              onClick={() => setPeriodCode(null)}
            >
              {`Todos (${sections.length})`}
            </button>
            {chips.map((chip) => (
              <button
                key={chip.code}
                type="button"
                className={chipClass(periodCode === chip.code)}
                aria-pressed={periodCode === chip.code}
                onClick={() => setPeriodCode(chip.code)}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
        {error && <p className="org-error">{error}</p>}
        {staffError && <p className="org-error">{staffError}</p>}
        {visible === null && !error && <p className="org-empty">Cargando…</p>}
        {visible?.length === 0 && <p className="org-empty">{emptyMessage(sections, inPeriod)}</p>}
        {visible?.length > 0 && active.length === 0 && <p className="org-empty">No hay secciones activas que mostrar.</p>}
        {active.length > 0 && (
          <SectionsTable
            sections={active}
            isSuperadmin={isSuperadmin}
            showPeriod={showPeriod}
            staff={staff}
            onAssigned={handleAssigned}
          />
        )}
        {inactive.length > 0 && (
          <>
            <h3 className="org-section-title">Desactivadas</h3>
            <SectionsTable
              sections={inactive}
              isSuperadmin={isSuperadmin}
              showPeriod={showPeriod}
              staff={staff}
              onAssigned={handleAssigned}
            />
          </>
        )}
      </div>
    </section>
  );
}

// Una tabla de secciones; las filas de las desactivadas van atenuadas. Cada sección es un
// único <tr>, para poder agregarle columnas al final sin reestructurar la tabla.
// El Admin de Carrera tiene al final la columna Acciones, con el botón "Asignar" o "Cambiar"
// profesor (E2-15) y el enlace a los alumnos de la sección (E2-16 y E2-17); el SuperAdmin no la ve,
// porque la planta docente y las inscripciones son de cada Admin de Carrera.
// TODO: mostrar los inscritos junto a los cupos. Hoy los cupos no limitan la inscripción (E2-16),
// así que la lista no los cuenta; cuando se decida limitarlos, la API debería traer ese dato.
function SectionsTable({ sections, isSuperadmin, showPeriod, staff, onAssigned }) {
  return (
    <table className="org-table">
      <thead>
        <tr>
          <th>Sigla</th>
          <th>Curso</th>
          <th>Sección</th>
          {showPeriod && <th>Período</th>}
          {isSuperadmin && (
            <>
              <th>Carrera</th>
              <th>Universidad</th>
            </>
          )}
          <th>Profesor</th>
          <th>Cupos</th>
          <th>Estado</th>
          {!isSuperadmin && <th>Acciones</th>}
        </tr>
      </thead>
      <tbody>
        {sections.map((section) => (
          <tr key={section.id} className={section.is_active ? undefined : "academics-row-inactive"}>
            <td>
              <Link className="org-link" to={`/cursos/${section.course.id}`}>
                {section.course.code}
              </Link>
            </td>
            <td>{section.course.name}</td>
            <td>{section.number}</td>
            {showPeriod && <td>{section.academic_period.code}</td>}
            {isSuperadmin && (
              <>
                <td>{section.program.name}</td>
                <td>{section.university.name}</td>
              </>
            )}
            <td>
              {section.professor ? section.professor.full_name : <span className="academics-muted">Sin asignar</span>}
            </td>
            <td>{section.capacity}</td>
            <td>
              <span className={`org-badge ${section.is_active ? "org-badge-active" : "org-badge-inactive"}`}>
                {section.is_active ? "Activa" : "Desactivada"}
              </span>
              {!section.course.is_active && <span className="org-badge academics-badge-warning">Curso desactivado</span>}
            </td>
            {!isSuperadmin && (
              <td>
                <div className="academics-actions">
                  <SectionProfessorCell
                    section={section}
                    staff={staff}
                    onAssigned={(professor) => onAssigned(section.id, professor)}
                  />
                  <Link className="org-btn-small" to={`/secciones/${section.id}/alumnos`}>
                    Alumnos
                  </Link>
                </div>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}