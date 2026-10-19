import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import "../organization/organization.css";
import OrgTopbar from "../organization/OrgTopbar";

import "./academics.css";

// Editar el nombre de un curso (E2-07), con el formulario del mockup "03 Crear curso" (J1).
// La sigla, la facultad y la carrera se muestran pero no se editan. Al guardar vuelve al
// detalle con la nota `edited`, que muestra el aviso de que se editó.
export default function EditCoursePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const courseUrl = `/api/academics/courses/${id}/`;
  const detailPath = `/cursos/${id}`;
  const [course, setCourse] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    apiFetch(courseUrl)
      .then(setCourse)
      .catch((err) =>
        setErrors({ detail: err.status === 404 ? "El curso no existe." : "No se pudo cargar el curso." }),
      );
  }, [courseUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      await apiFetch(courseUrl, { method: "PATCH", body: { name: form.get("name") } });
      navigate(detailPath, { state: { edited: true } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo editar el curso." });
      setSending(false);
    }
  }

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[
          { label: "Inicio", to: "/inicio" },
          { label: "Cursos", to: "/cursos" },
          { label: course ? course.code : "…", to: detailPath },
          { label: "Editar" },
        ]}
        title="Editar curso"
      />
      <div className="org-content">
        {errors.detail && <p className="org-error">{errors.detail}</p>}
        {!course && !errors.detail && <p className="org-empty">Cargando…</p>}
        {course && (
          <form className="academics-form" onSubmit={handleSubmit}>
            <h3 className="org-section-title">Datos del curso</h3>
            <div className="academics-grid">
              <div>
                <div className="org-field">
                  <label htmlFor="name">Nombre del curso</label>
                  <input className="org-input" id="name" name="name" defaultValue={course.name} maxLength={200} required />
                </div>
                {errors.name && <p className="org-error">{errors.name.join(" ")}</p>}
              </div>
              <div className="org-field">
                <label htmlFor="code">Sigla</label>
                <input className="org-input" id="code" value={course.code} readOnly />
              </div>
              <div className="org-field">
                <label htmlFor="faculty">Facultad</label>
                <input className="org-input" id="faculty" value={course.faculty.name} readOnly />
              </div>
              <div className="org-field">
                <label htmlFor="program">Carrera</label>
                <input className="org-input" id="program" value={course.program.name} readOnly />
              </div>
            </div>
            <div className="org-actions">
              <button className="org-btn-primary" type="submit" disabled={sending}>
                Guardar
              </button>
              <Link className="org-btn-secondary" to={detailPath}>
                Cancelar
              </Link>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
