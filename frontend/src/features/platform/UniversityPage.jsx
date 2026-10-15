import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";

// Una universidad con sus Admins de Universidad y el estado de cada cuenta (E1-07
// y E1-08), con las acciones para desactivar cada una, y reactivarla o eliminarla
// una vez desactivada. Mientras la universidad esté desactivada no se reactivan.
export default function UniversityPage() {
  const { id } = useParams();
  const universityUrl = `/api/institutions/universities/${id}/`;
  const [university, setUniversity] = useState(null);
  const [admins, setAdmins] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    Promise.all([apiFetch(universityUrl), apiFetch(`${universityUrl}admins/`)])
      .then(([universityData, adminsData]) => {
        setUniversity(universityData);
        setAdmins(adminsData);
      })
      .catch((err) =>
        setError(err.status === 404 ? "La universidad no existe." : "No se pudo cargar la universidad."),
      );
  }, [universityUrl]);

  function replaceAdmin(updated) {
    setAdmins((current) => current.map((a) => (a.id === updated.id ? updated : a)));
  }

  // Pide confirmación si corresponde y muestra el detail de la API si la acción falla.
  async function run(action, confirmation) {
    if (confirmation && !window.confirm(confirmation)) {
      return;
    }
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo completar la acción.");
    }
  }

  function deactivate(admin) {
    run(async () => {
      replaceAdmin(await apiFetch(`${universityUrl}admins/${admin.id}/deactivate/`, { method: "POST" }));
    }, `¿Desactivar a ${admin.email}? No podrá iniciar sesión hasta que lo reactives.`);
  }

  function activate(admin) {
    run(async () => {
      replaceAdmin(await apiFetch(`${universityUrl}admins/${admin.id}/activate/`, { method: "POST" }));
    });
  }

  function remove(admin) {
    run(async () => {
      await apiFetch(`${universityUrl}admins/${admin.id}/`, { method: "DELETE" });
      setAdmins((current) => current.filter((a) => a.id !== admin.id));
    }, `¿Eliminar la cuenta de ${admin.email}? Esta acción no se puede deshacer.`);
  }

  return (
    <section>
      <p>
        <Link to="/superadmin/universidades">Volver a universidades</Link>
      </p>
      {error && <p role="alert">{error}</p>}
      {university === null && !error && <p>Cargando…</p>}
      {university && (
        <>
          <h2>{university.name}</h2>
          <p>
            Dominio: {university.domain} · Estado: {university.is_active ? "Activa" : "Desactivada"} · Ayudantes y
            correctores: {university.uses_support_roles ? "sí" : "no"}
          </p>
          <h3>Administradores</h3>
          {university.is_active ? (
            <p>
              <Link to={`/superadmin/universidades/${id}/administradores/nuevo`}>Registrar administrador</Link>
            </p>
          ) : (
            <p>La universidad está desactivada: no se pueden registrar administradores.</p>
          )}
          {admins.length === 0 ? (
            <p>No hay administradores registrados.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Correo</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {admins.map((admin) => (
                  <tr key={admin.id}>
                    <td>{admin.email}</td>
                    <td>{admin.is_active ? "Activa" : "Desactivada"}</td>
                    <td>
                      {admin.is_active ? (
                        <button type="button" onClick={() => deactivate(admin)}>
                          Desactivar
                        </button>
                      ) : (
                        <>
                          {university.is_active && (
                            <>
                              <button type="button" onClick={() => activate(admin)}>
                                Reactivar
                              </button>{" "}
                            </>
                          )}
                          <button type="button" onClick={() => remove(admin)}>
                            Eliminar
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}
