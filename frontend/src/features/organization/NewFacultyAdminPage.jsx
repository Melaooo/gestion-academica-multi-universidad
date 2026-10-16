import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "./OrgTopbar";
import "./organization.css";

// Registro de un Admin de Facultad con su correo y una contraseña inicial (E1-20).
export default function NewFacultyAdminPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const facultyUrl = `/api/organization/faculties/${id}/`;
  const facultyPath = `/facultades/${id}`;
  const [faculty, setFaculty] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    apiFetch(facultyUrl)
      .then(setFaculty)
      .catch((err) => setErrors({ detail: err.status === 404 ? "La facultad no existe." : "No se pudo cargar la facultad." }));
  }, [facultyUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      const admin = await apiFetch(`${facultyUrl}admins/`, {
        method: "POST",
        body: { email: form.get("email"), password: form.get("password") },
      });
      navigate(facultyPath, { state: { message: `Administrador registrado: ${admin.email}.` } });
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
          { label: "Facultad", to: "/facultades" },
          { label: faculty ? faculty.name : "…", to: facultyPath },
          { label: "Nuevo administrador" },
        ]}
        title="Registrar administrador de facultad"
      />
      <div className="org-content">
        {errors.detail && <p className="org-error">{errors.detail}</p>}
        <form onSubmit={handleSubmit}>
          <h3 className="org-section-title">Datos del administrador{faculty && ` de ${faculty.name}`}</h3>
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
            <button className="org-btn-primary" type="submit" disabled={sending || !faculty}>
              Registrar
            </button>
            <Link className="org-btn-secondary" to={facultyPath}>
              Cancelar
            </Link>
          </div>
        </form>
      </div>
    </section>
  );
}
