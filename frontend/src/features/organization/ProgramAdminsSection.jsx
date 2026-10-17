import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";

// Administradores de las carreras de una facultad (E1-22), para incrustar en FacultyPage y
// MyFacultyPage. Quien llega a esas pantallas ya tiene permiso para consultarlos.
export default function ProgramAdminsSection({ facultyId }) {
  const [admins, setAdmins] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch(`/api/organization/program-admins/?faculty=${facultyId}`)
      .then(setAdmins)
      .catch(() => setError("No se pudieron cargar los administradores de carrera."));
  }, [facultyId]);

  // Desactiva o reactiva la cuenta (E1-24) y actualiza su fila con la respuesta de la API.
  async function setActive(admin, active) {
    if (!active && !window.confirm(`¿Desactivar a ${admin.email}? Dejará de poder iniciar sesión.`)) {
      return;
    }
    setError(null);
    try {
      const updated = await apiFetch(
        `/api/organization/program-admins/${admin.id}/${active ? "activate" : "deactivate"}/`,
        { method: "POST" },
      );
      setAdmins((current) => current.map((a) => (a.id === updated.id ? updated : a)));
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo completar la acción.");
    }
  }

  return (
    <>
      <h3 className="org-section-title">Administradores de carrera</h3>
      {error && <p className="org-error">{error}</p>}
      {admins === null && !error && <p className="org-empty">Cargando…</p>}
      {admins?.length === 0 && <p className="org-empty">Todavía no hay administradores de carrera en esta facultad.</p>}
      {admins?.length > 0 && (
        <table className="org-table">
          <thead>
            <tr>
              <th>Correo</th>
              <th>Carrera</th>
              <th>Estado</th>
              <th>Editar</th>
              <th>Disponibilidad</th>
            </tr>
          </thead>
          <tbody>
            {admins.map((admin) => (
              <tr key={admin.id}>
                <td>{admin.email}</td>
                <td>
                  <Link className="org-link" to={`/facultades/${facultyId}/carreras/${admin.program.id}`}>
                    {admin.program.name}
                  </Link>
                </td>
                <td>
                  <span className={`org-badge ${admin.is_active ? "org-badge-active" : "org-badge-inactive"}`}>
                    {admin.is_active ? "Activa" : "Desactivada"}
                  </span>
                </td>
                <td>
                  <Link className="org-btn-small" to={`/facultades/${facultyId}/administradores-carrera/${admin.id}/editar`}>
                    Editar
                  </Link>
                </td>
                <td>
                  {admin.is_active ? (
                    <button className="org-btn-small" type="button" onClick={() => setActive(admin, false)}>
                      Desactivar
                    </button>
                  ) : (
                    <button className="org-btn-small" type="button" onClick={() => setActive(admin, true)}>
                      Reactivar
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
