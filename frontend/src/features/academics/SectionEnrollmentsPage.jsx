import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";

import "./academics.css";

const SECTIONS_URL = "/api/academics/sections/";

// Alumnos de una sección para el Admin de Carrera: inscribe a un alumno registrado en la
// universidad (E2-16) y lo desinscribe (E2-17). La inscripción solo registra que el alumno
// pertenece a la sección en la plataforma, no es una toma de ramos. Desinscribir lo desactiva
// en la API, así que puede volver a inscribirse. Una sección desactivada no admite cambios.
export default function SectionEnrollmentsPage() {
  const { id } = useParams();
  const studentsUrl = `${SECTIONS_URL}${id}/students/`;
  const [section, setSection] = useState(undefined);
  const [students, setStudents] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);

  function showLoadError(err) {
    setError(err.status === 404 ? "La sección no existe." : "No se pudieron cargar los alumnos.");
  }

  // Los inscritos y los candidatos se vuelven a pedir después de cada cambio.
  function load() {
    return Promise.all([apiFetch(studentsUrl), apiFetch(`${studentsUrl}candidates/`)])
      .then(([studentsData, candidatesData]) => {
        setStudents(studentsData);
        setCandidates(candidatesData);
      })
      .catch(showLoadError);
  }

  // La API no tiene un detalle de sección: se busca en la lista de las secciones de la carrera,
  // una sola vez al entrar, porque la sección no cambia al inscribir o desinscribir.
  useEffect(() => {
    apiFetch(SECTIONS_URL)
      .then((sections) => setSection(sections.find((s) => s.id === Number(id)) ?? null))
      .catch(showLoadError);
    load();
  }, [id]);

  async function handleEnroll(event) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      await apiFetch(studentsUrl, { method: "POST", body: { student: Number(selected) } });
      setSelected("");
      await load();
    } catch (err) {
      setError(err.data?.student?.join(" ") ?? err.data?.detail ?? "No se pudo inscribir al alumno.");
    }
    setSending(false);
  }

  async function handleUnenroll(enrollment) {
    const { email } = enrollment.student;
    if (!window.confirm(`¿Desinscribir a ${email} de esta sección? Podrá volver a inscribirse.`)) {
      return;
    }
    setSending(true);
    setError(null);
    try {
      await apiFetch(`${studentsUrl}${enrollment.id}/`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo desinscribir al alumno.");
    }
    setSending(false);
  }

  const label = section ? `${section.course.code} · sección ${section.number}` : "Sección";
  const editable = section?.is_active;

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Secciones", to: "/secciones" }, { label: label }]}
        title={section ? `Alumnos · ${label}` : "Alumnos de la sección"}
      />
      <div className="org-content">
        {error && <p className="org-error">{error}</p>}
        {students === null && !error && <p className="org-empty">Cargando…</p>}
        {section === null && !error && <p className="org-error">La sección no existe.</p>}
        {section && students && (
          <>
            <div className="org-stats">
              <div className="org-stat">
                <p className="org-stat-label">INSCRITOS</p>
                <p className="org-stat-value">{students.length}</p>
                <p className="org-stat-caption">alumnos en la sección</p>
              </div>
              <div className="org-stat">
                <p className="org-stat-label">PERÍODO</p>
                <p className="org-stat-value">{section.academic_period.code}</p>
                <p className="org-stat-caption">{section.course.name}</p>
              </div>
            </div>
            {!editable && (
              <p className="org-empty">La sección está desactivada: se pueden ver los alumnos, pero no cambiarlos.</p>
            )}
            {editable && (
              <form className="org-toolbar" onSubmit={handleEnroll}>
                <select
                  className="org-input"
                  aria-label="Alumno"
                  value={selected}
                  onChange={(event) => setSelected(event.target.value)}
                  required
                >
                  <option value="" disabled>
                    {candidates.length === 0 ? "No hay alumnos para inscribir" : "Selecciona un alumno"}
                  </option>
                  {candidates.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.full_name} · {user.email}
                    </option>
                  ))}
                </select>
                <button className="org-btn-primary" type="submit" disabled={sending || !selected}>
                  Inscribir
                </button>
              </form>
            )}
            {students.length === 0 && <p className="org-empty">Todavía no hay alumnos inscritos en esta sección.</p>}
            {students.length > 0 && (
              <table className="org-table">
                <thead>
                  <tr>
                    <th>Nombre</th>
                    <th>Correo</th>
                    {editable && <th>Acciones</th>}
                  </tr>
                </thead>
                <tbody>
                  {students.map((enrollment) => (
                    <tr key={enrollment.id}>
                      <td>{enrollment.student.full_name}</td>
                      <td>{enrollment.student.email}</td>
                      {editable && (
                        <td>
                          <button
                            className="org-btn-small-destructive"
                            type="button"
                            disabled={sending}
                            aria-label={`Desinscribir a ${enrollment.student.email}`}
                            onClick={() => handleUnenroll(enrollment)}
                          >
                            Desinscribir
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
        <div className="org-actions">
          <Link className="org-btn-secondary" to="/secciones">
            Volver a las secciones
          </Link>
        </div>
      </div>
    </section>
  );
}
