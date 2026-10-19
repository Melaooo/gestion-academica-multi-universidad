import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";
import { ROLE_NAMES } from "../platform/session";

import "./academics.css";

const SUPPORT_ROLES = ["teaching_assistant", "grader"];

// Ayudantes y correctores de una sección del Profesor (E2-18 y E2-19). Asigna a un usuario
// registrado en la universidad con el rol de apoyo elegido y lo quita sin tocar su cuenta.
// Si la universidad no usa roles de apoyo (E1-09), no se ofrece asignar, pero sí quitar.
export default function SectionSupportPage() {
  const { sectionId } = useParams();
  const supportUrl = `/api/academics/my-sections/${sectionId}/support/`;
  const [data, setData] = useState(null);
  const [role, setRole] = useState(SUPPORT_ROLES[0]);
  const [selected, setSelected] = useState("");
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [removing, setRemoving] = useState(false);

  function load() {
    return apiFetch(supportUrl)
      .then(setData)
      .catch((err) => setError(err.status === 404 ? "La sección no existe." : "No se pudo cargar el apoyo de la sección."));
  }

  useEffect(() => {
    load();
  }, [supportUrl]);

  async function handleAssign(event) {
    event.preventDefault();
    setSending(true);
    setError(null);
    try {
      await apiFetch(supportUrl, { method: "POST", body: { user: Number(selected), role } });
      setSelected("");
      await load();
    } catch (err) {
      setError(err.data?.user?.join(" ") ?? err.data?.role?.join(" ") ?? err.data?.detail ?? "No se pudo asignar al usuario.");
    }
    setSending(false);
  }

  async function handleRemove(member) {
    const { full_name, email } = member.user;
    if (!window.confirm(`¿Quitar a ${full_name} (${email}) de la sección? Su cuenta no se elimina.`)) {
      return;
    }
    setRemoving(true);
    setError(null);
    try {
      await apiFetch(`${supportUrl}${member.id}/`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo quitar al usuario.");
    }
    setRemoving(false);
  }

  const candidates = data?.candidates[role] ?? [];

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[
          { label: "Inicio", to: "/inicio" },
          { label: "Mis secciones", to: "/mis-secciones" },
          { label: "Ayudantes y correctores" },
        ]}
        title="Ayudantes y correctores"
      />
      <div className="org-content">
        {error && <p className="org-error">{error}</p>}
        {!data && !error && <p className="org-empty">Cargando…</p>}
        {data && !data.enabled && <p className="org-empty">Tu universidad no usa ayudantes ni correctores.</p>}
        {data?.enabled && (
          <form className="org-toolbar" onSubmit={handleAssign}>
            <select
              className="org-input"
              aria-label="Rol"
              value={role}
              onChange={(event) => {
                setRole(event.target.value);
                setSelected("");
              }}
            >
              {SUPPORT_ROLES.map((value) => (
                <option key={value} value={value}>
                  {ROLE_NAMES[value]}
                </option>
              ))}
            </select>
            <select
              className="org-input"
              aria-label="Usuario"
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
              required
            >
              <option value="" disabled>
                {candidates.length === 0 ? "No hay usuarios para asignar" : "Selecciona un usuario"}
              </option>
              {candidates.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.full_name} · {user.email}
                </option>
              ))}
            </select>
            <button className="org-btn-primary" type="submit" disabled={sending || !selected}>
              Asignar
            </button>
          </form>
        )}
        {data?.assignments.length === 0 && <p className="org-empty">Esta sección no tiene ayudantes ni correctores.</p>}
        {data?.assignments.length > 0 && (
          <table className="org-table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Correo</th>
                <th>Rol</th>
                <th>Quitar</th>
              </tr>
            </thead>
            <tbody>
              {data.assignments.map((member) => (
                <tr key={member.id}>
                  <td>{member.user.full_name}</td>
                  <td>{member.user.email}</td>
                  <td>{ROLE_NAMES[member.role]}</td>
                  <td>
                    <button
                      className="org-btn-small-destructive"
                      type="button"
                      disabled={removing}
                      onClick={() => handleRemove(member)}
                    >
                      Quitar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
