import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "./OrgTopbar";
import "./organization.css";

// Editar el nombre de una facultad de la propia universidad (E1-14).
export default function EditFacultyPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const facultyUrl = `/api/organization/faculties/${id}/`;
  const [faculty, setFaculty] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    apiFetch(facultyUrl)
      .then(setFaculty)
      .catch((err) =>
        setErrors({ detail: err.status === 404 ? "La facultad no existe." : "No se pudo cargar la facultad." }),
      );
  }, [facultyUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      await apiFetch(facultyUrl, { method: "PATCH", body: { name: form.get("name") } });
      navigate("/facultades");
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo editar la facultad." });
      setSending(false);
    }
  }

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[
          { label: "Inicio", to: "/inicio" },
          { label: "Facultad", to: "/facultades" },
          ...(faculty ? [{ label: faculty.name, to: `/facultades/${faculty.id}` }] : []),
          { label: "Editar" },
        ]}
        title="Editar facultad"
      />
      <div className="org-content">
        {errors.detail && <p className="org-error">{errors.detail}</p>}
        {!faculty && !errors.detail && <p className="org-empty">Cargando…</p>}
        {faculty && (
          <form onSubmit={handleSubmit}>
            <h3 className="org-section-title">Datos de la facultad</h3>
            <div className="org-field">
              <label htmlFor="name">Nombre</label>
              <input className="org-input" id="name" name="name" defaultValue={faculty.name} required />
            </div>
            {errors.name && <p className="org-error">{errors.name.join(" ")}</p>}
            <div className="org-actions">
              <button className="org-btn-primary" type="submit" disabled={sending}>
                Guardar
              </button>
              <Link className="org-btn-secondary" to="/facultades">
                Cancelar
              </Link>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
