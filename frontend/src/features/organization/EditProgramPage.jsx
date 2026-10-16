import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { canSeeFaculty, facultyPath } from "./facultyAccess";
import OrgTopbar from "./OrgTopbar";
import "./organization.css";

// Editar el nombre de una carrera (E1-18).
export default function EditProgramPage() {
  const { id, programId } = useParams();
  const { session } = useOutletContext();
  const navigate = useNavigate();
  const backTo = facultyPath(session, id);
  const programUrl = `/api/organization/programs/${programId}/`;
  const [program, setProgram] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    apiFetch(programUrl)
      .then(setProgram)
      .catch((err) =>
        setErrors({ detail: err.status === 404 ? "La carrera no existe." : "No se pudo cargar la carrera." }),
      );
  }, [programUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      await apiFetch(programUrl, { method: "PATCH", body: { name: form.get("name") } });
      navigate(backTo, { state: { message: "Carrera editada." } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo editar la carrera." });
      setSending(false);
    }
  }

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={
          canSeeFaculty(session)
            ? [
                { label: "Inicio", to: "/inicio" },
                { label: "Facultad", to: "/facultades" },
                { label: program ? program.faculty.name : "…", to: backTo },
                { label: "Editar carrera" },
              ]
            : [
                { label: "Inicio", to: "/inicio" },
                { label: "Mi facultad", to: backTo },
                { label: "Editar carrera" },
              ]
        }
        title="Editar carrera"
      />
      <div className="org-content">
        {errors.detail && <p className="org-error">{errors.detail}</p>}
        {!program && !errors.detail && <p className="org-empty">Cargando…</p>}
        {program && (
          <form onSubmit={handleSubmit}>
            <h3 className="org-section-title">Datos de la carrera</h3>
            <div className="org-field">
              <label htmlFor="name">Nombre</label>
              <input className="org-input" id="name" name="name" defaultValue={program.name} required />
            </div>
            {errors.name && <p className="org-error">{errors.name.join(" ")}</p>}
            <div className="org-actions">
              <button className="org-btn-primary" type="submit" disabled={sending}>
                Guardar
              </button>
              <Link className="org-btn-secondary" to={backTo}>
                Cancelar
              </Link>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
