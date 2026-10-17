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
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
