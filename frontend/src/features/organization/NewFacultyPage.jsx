import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "./OrgTopbar";
import "./organization.css";

const FACULTIES_URL = "/api/organization/faculties/";
const UNIVERSITIES_URL = "/api/institutions/universities/";

// Crear una facultad (E1-12). El Admin de Universidad siempre crea en la suya; el
// SuperAdmin, que no tiene universidad propia, debe elegir en cuál.
export default function NewFacultyPage() {
  const { session } = useOutletContext();
  const isSuperadmin = session.user.roles.includes("superadmin");
  const navigate = useNavigate();
  const [universities, setUniversities] = useState(null);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!isSuperadmin) {
      return;
    }
    apiFetch(UNIVERSITIES_URL)
      .then((data) => setUniversities(data.filter((u) => u.is_active)))
      .catch(() => setErrors({ detail: "No se pudieron cargar las universidades." }));
  }, [isSuperadmin]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      const body = { name: form.get("name") };
      if (isSuperadmin) {
        body.university = form.get("university");
      }
      await apiFetch(FACULTIES_URL, { method: "POST", body });
      navigate("/facultades");
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo crear la facultad." });
      setSending(false);
    }
  }

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Facultad", to: "/facultades" }, { label: "Nueva" }]}
        title="Crear facultad"
      />
      <div className="org-content">
        {errors.detail && <p className="org-error">{errors.detail}</p>}
        <form onSubmit={handleSubmit}>
          <h3 className="org-section-title">Datos de la facultad</h3>
          {isSuperadmin && (
            <div className="org-field">
              <label htmlFor="university">Universidad</label>
              <select className="org-input" id="university" name="university" required defaultValue="">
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
          )}
          {errors.university && <p className="org-error">{errors.university.join(" ")}</p>}
          <div className="org-field">
            <label htmlFor="name">Nombre</label>
            <input className="org-input" id="name" name="name" placeholder="Facultad de Ingeniería" required />
          </div>
          {errors.name && <p className="org-error">{errors.name.join(" ")}</p>}
          <div className="org-actions">
            <button className="org-btn-primary" type="submit" disabled={sending}>
              Crear
            </button>
            <Link className="org-btn-secondary" to="/facultades">
              Cancelar
            </Link>
          </div>
        </form>
      </div>
    </section>
  );
}
