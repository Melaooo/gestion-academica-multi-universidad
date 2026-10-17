import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { canSeeFaculty, facultyPath } from "./facultyAccess";
import OrgTopbar from "./OrgTopbar";
import "./organization.css";

// Editar el correo y la carrera de un Admin de Carrera (E1-23).
export default function EditProgramAdminPage() {
  const { id, adminId } = useParams();
  const { session } = useOutletContext();
  const navigate = useNavigate();
  const backTo = facultyPath(session, id);
  const adminUrl = `/api/organization/program-admins/${adminId}/`;
  const [admin, setAdmin] = useState(null);
  // Las carreras activas de la facultad del administrador, para cambiar su asignación.
  const [programs, setPrograms] = useState([]);
  // Errores de la API: uno por campo, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);

  useEffect(() => {
    apiFetch(adminUrl)
      .then(async (found) => {
        setAdmin(found);
        const list = await apiFetch(`/api/organization/programs/?faculty=${found.program.faculty.id}`);
        setPrograms(list.filter((program) => program.is_active || program.id === found.program.id));
      })
      .catch((err) =>
        setErrors({ detail: err.status === 404 ? "El administrador no existe." : "No se pudo cargar el administrador." }),
      );
  }, [adminUrl]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSending(true);
    setErrors({});
    try {
      await apiFetch(adminUrl, {
        method: "PATCH",
        body: { email: form.get("email"), program: Number(form.get("program")) },
      });
      navigate(backTo, { state: { message: "Administrador editado." } });
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo editar el administrador." });
      setSending(false);
    }
  }

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[
          { label: "Inicio", to: "/inicio" },
          canSeeFaculty(session)
            ? { label: "Facultad", to: "/facultades" }
            : { label: "Mi facultad", to: backTo },
          { label: "Editar administrador" },
        ]}
        title="Editar administrador de carrera"
      />
      <div className="org-content">
        {errors.detail && <p className="org-error">{errors.detail}</p>}
        {admin && (
          <form onSubmit={handleSubmit}>
            <div className="org-field">
              <label htmlFor="email">Correo</label>
              <input className="org-input" id="email" name="email" type="email" defaultValue={admin.email} required />
            </div>
            {errors.email && <p className="org-error">{errors.email.join(" ")}</p>}
            <div className="org-field">
              <label htmlFor="program">Carrera</label>
              <select className="org-input" id="program" name="program" defaultValue={admin.program.id}>
                {programs.map((program) => (
                  <option key={program.id} value={program.id}>
                    {program.name}
                  </option>
                ))}
              </select>
            </div>
            {errors.program && <p className="org-error">{errors.program.join(" ")}</p>}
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
