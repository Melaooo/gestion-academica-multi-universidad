import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { useEffect, useState } from "react";

import OrgTopbar from "../organization/OrgTopbar";
import { apiFetch } from "../../api/client";
import "../organization/organization.css";

import "./academics.css";

const UNIVERSITIES_URL = "/api/institutions/universities/";
const FACULTIES_URL = "/api/organization/faculties/";
const PROGRAMS_URL = "/api/organization/programs/";
const MY_PROGRAM_URL = "/api/organization/my-program/";
const COURSES_URL = "/api/academics/courses/";

// Crear un curso en una carrera (E2-05), como el mockup "03 Crear curso" (J1).
// El Admin de Carrera crea siempre en la suya; el SuperAdmin, que no tiene carrera
// propia, elige primero la universidad y luego una de sus carreras activas.
export default function NewCoursePage() {
  const { session } = useOutletContext();
  const isSuperadmin = session.user.roles.includes("superadmin");
  const navigate = useNavigate();
  const [universities, setUniversities] = useState(null);
  const [faculties, setFaculties] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [universityId, setUniversityId] = useState("");
  const [programId, setProgramId] = useState("");
  const [myProgram, setMyProgram] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!isSuperadmin) {
      // El Admin de Carrera crea en la suya: se carga solo para mostrar su facultad.
      apiFetch(MY_PROGRAM_URL)
        .then(setMyProgram)
        .catch((err) => setErrors({ detail: err.data?.detail ?? "No se pudo cargar tu carrera." }));
      return;
    }
    Promise.all([apiFetch(UNIVERSITIES_URL), apiFetch(FACULTIES_URL), apiFetch(PROGRAMS_URL)])
      .then(([universitiesData, facultiesData, programsData]) => {
        setUniversities(universitiesData.filter((u) => u.is_active));
        setFaculties(facultiesData);
        setPrograms(programsData);
      })
      .catch(() => setErrors({ detail: "No se pudieron cargar las universidades y carreras." }));
  }, [isSuperadmin]);

  // Carreras activas de la universidad elegida. La API de carreras no trae la
  // universidad, así que se cruza con las facultades activas de esa universidad.
  const facultyIds = faculties
    .filter((f) => f.is_active && f.university.id === Number(universityId))
    .map((f) => f.id);
  const visiblePrograms = programs.filter((p) => p.is_active && facultyIds.includes(p.faculty.id));

  // Facultad que se muestra (solo lectura): la de la carrera elegida o la del Admin de Carrera.
  const selectedProgram = isSuperadmin ? visiblePrograms.find((p) => p.id === Number(programId)) : myProgram;
  const facultyName = selectedProgram?.faculty?.name ?? "";

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      const body = { code: form.get("code"), name: form.get("name") };
      if (isSuperadmin) {
        body.program = form.get("program");
      }
      const course = await apiFetch(COURSES_URL, { method: "POST", body });
      navigate(`/cursos/${course.id}`, { state: { created: true } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo crear el curso." });
      setSending(false);
    }
  }

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Cursos", to: "/cursos" }, { label: "Nuevo" }]}
        title="Crear curso"
      />
      <div className="org-content">
        {errors.detail && <p className="org-error">{errors.detail}</p>}
        <form className="academics-form" onSubmit={handleSubmit}>
          <h3 className="org-section-title">Datos del curso</h3>
          {isSuperadmin && (
            <div className="academics-grid">
              <div className="org-field">
                <label htmlFor="university">Universidad</label>
                <select
                  className="org-input"
                  id="university"
                  required
                  value={universityId}
                  onChange={(event) => {
                    setUniversityId(event.target.value);
                    setProgramId("");
                  }}
                >
                  <option value="" disabled>
                    Selecciona una universidad
                  </option>
                  {universities?.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className="org-field">
                  <label htmlFor="program">Carrera</label>
                  <select
                    className="org-input"
                    id="program"
                    name="program"
                    required
                    value={programId}
                    onChange={(event) => setProgramId(event.target.value)}
                    disabled={!universityId}
                  >
                    <option value="" disabled>
                      {universityId && visiblePrograms.length === 0
                        ? "Esta universidad no tiene carreras activas"
                        : "Selecciona una carrera"}
                    </option>
                    {visiblePrograms.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.faculty.name} · {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                {errors.program && <p className="org-error">{errors.program.join(" ")}</p>}
              </div>
            </div>
          )}
          <div className="academics-grid">
            <div>
              <div className="org-field">
                <label htmlFor="name">Nombre del curso</label>
                <input className="org-input" id="name" name="name" placeholder="Taller de Proyectos de Ingeniería" required />
              </div>
              {errors.name && <p className="org-error">{errors.name.join(" ")}</p>}
            </div>
            <div>
              <div className="org-field">
                <label htmlFor="code">Sigla</label>
                <input className="org-input" id="code" name="code" placeholder="ICC4204" maxLength={20} required />
              </div>
              {errors.code && <p className="org-error">{errors.code.join(" ")}</p>}
            </div>
            <div className="org-field">
              <label htmlFor="faculty">Facultad</label>
              <input
                className="org-input"
                id="faculty"
                value={facultyName}
                placeholder="Se completa al elegir la carrera"
                readOnly
              />
            </div>
            {/* TODO (E2-11): Período, Sección, Cupos y Bloque horario son de la sección. */}
            <SectionField id="period" label="Período" />
            <SectionField id="section" label="Sección" />
            <SectionField id="capacity" label="Cupos" />
          </div>
          <SectionField id="schedule" label="Bloque horario" />
          <div className="org-actions">
            <button className="org-btn-primary" type="submit" disabled={sending}>
              Crear curso
            </button>
            <Link className="org-btn-secondary" to="/cursos">
              Cancelar
            </Link>
          </div>
        </form>
      </div>
    </section>
  );
}

// TODO (E2-11): campo de la sección, que todavía no existe. Se muestra bloqueado, como
// en el mockup, y se reemplaza por el campo real al crear secciones.
function SectionField({ id, label }) {
  return (
    <div className="org-field">
      <label htmlFor={id}>{label}</label>
      <input className="org-input" id={id} placeholder="Se define al crear la sección" disabled />
    </div>
  );
}
