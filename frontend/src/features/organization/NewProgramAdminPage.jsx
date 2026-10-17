import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { canSeeFaculty, facultyPath } from "./facultyAccess";
import OrgTopbar from "./OrgTopbar";
import "./organization.css";

// Registro de un Admin de Carrera con su correo y una contraseña inicial (E1-21).
export default function NewProgramAdminPage() {
  const { id, programId } = useParams();
  const { session } = useOutletContext();
  const navigate = useNavigate();
  const programUrl = `/api/organization/programs/${programId}/`;
  const programPath = `/facultades/${id}/carreras/${programId}`;
  const [program, setProgram] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    apiFetch(programUrl)
      .then(setProgram)
      .catch((err) => setErrors({ detail: err.status === 404 ? "La carrera no existe." : "No se pudo cargar la carrera." }));
  }, [programUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      const admin = await apiFetch(`${programUrl}admins/`, {
        method: "POST",
        body: { email: form.get("email"), password: form.get("password") },
      });
      navigate(programPath, { state: { message: `Administrador registrado: ${admin.email}.` } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo registrar el administrador." });
      setSending(false);
    }
  }

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[
          { label: "Inicio", to: "/inicio" },
          ...(canSeeFaculty(session)
            ? [
                { label: "Facultad", to: "/facultades" },
                { label: program ? program.faculty.name : "…", to: facultyPath(session, id) },
              ]
            : [{ label: "Mi facultad", to: facultyPath(session, id) }]),
          { label: program ? program.name : "…", to: programPath },
          { label: "Nuevo administrador" },
        ]}
        title="Registrar administrador de carrera"
      />
      <div className="org-content">
        {errors.detail && <p className="org-error">{errors.detail}</p>}
        <form onSubmit={handleSubmit}>
          <h3 className="org-section-title">Datos del administrador{program && ` de ${program.name}`}</h3>
          <div className="org-field">
            <label htmlFor="email">Correo</label>
            <input className="org-input" id="email" name="email" type="email" required />
          </div>
          {errors.email && <p className="org-error">{errors.email.join(" ")}</p>}
          <div className="org-field">
            <label htmlFor="password">Contraseña inicial</label>
            <input
              className="org-input"
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
            />
          </div>
          <p className="org-empty">El administrador inicia sesión con esta contraseña; compártela por un medio seguro.</p>
          {errors.password && <p className="org-error">{errors.password.join(" ")}</p>}
          <div className="org-actions">
            <button className="org-btn-primary" type="submit" disabled={sending || !program}>
              Registrar
            </button>
            <Link className="org-btn-secondary" to={programPath}>
              Cancelar
            </Link>
          </div>
        </form>
      </div>
    </section>
  );
}
