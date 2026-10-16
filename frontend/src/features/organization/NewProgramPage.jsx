import { useState } from "react";
import { Link, useLocation, useNavigate, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { canSeeFaculty, facultyPath } from "./facultyAccess";
import OrgTopbar from "./OrgTopbar";
import "./organization.css";

const PROGRAMS_URL = "/api/organization/programs/";

// Crear una carrera dentro de una facultad (E1-16). El nombre de la facultad llega
// por el estado de la navegación, no se vuelve a pedir: /api/organization/faculties/
// no incluye al Admin de Facultad, que sí puede crear una carrera en la suya.
export default function NewProgramPage() {
  const { id } = useParams();
  const { session } = useOutletContext();
  const location = useLocation();
  const navigate = useNavigate();
  const backTo = facultyPath(session, id);
  const facultyName = location.state?.facultyName;
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      await apiFetch(PROGRAMS_URL, { method: "POST", body: { name: form.get("name"), faculty: id } });
      navigate(backTo, { state: { message: `Carrera creada: ${form.get("name")}.` } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo crear la carrera." });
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
                { label: facultyName ?? "…", to: backTo },
                { label: "Nueva carrera" },
              ]
            : [
                { label: "Inicio", to: "/inicio" },
                { label: "Mi facultad", to: backTo },
                { label: "Nueva carrera" },
              ]
        }
        title="Crear carrera"
      />
      <div className="org-content">
        {errors.detail && <p className="org-error">{errors.detail}</p>}
        <form onSubmit={handleSubmit}>
          <h3 className="org-section-title">Datos de la carrera{facultyName && ` de ${facultyName}`}</h3>
          <div className="org-field">
            <label htmlFor="name">Nombre</label>
            <input className="org-input" id="name" name="name" placeholder="Ingeniería Civil" required />
          </div>
          {errors.name && <p className="org-error">{errors.name.join(" ")}</p>}
          <div className="org-actions">
            <button className="org-btn-primary" type="submit" disabled={sending}>
              Crear
            </button>
            <Link className="org-btn-secondary" to={backTo}>
              Cancelar
            </Link>
          </div>
        </form>
      </div>
    </section>
  );
}
