import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";

const UNIVERSITIES_URL = "/api/institutions/universities/";

// Universidades de la plataforma con su estado (E1-04), y las acciones para
// editar las activas (E1-05 y E1-09) y desactivar, reactivar o eliminar cada una
// (E1-06); solo se elimina una ya desactivada. El nombre lleva a la página de la
// universidad, con sus administradores (E1-07 y E1-08).
export default function UniversitiesPage() {
  const [universities, setUniversities] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch(UNIVERSITIES_URL)
      .then(setUniversities)
      .catch(() => setError("No se pudieron cargar las universidades."));
  }, []);

  function replaceUniversity(updated) {
    setUniversities((current) => current.map((u) => (u.id === updated.id ? updated : u)));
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

  function deactivate(university) {
    run(async () => {
      replaceUniversity(await apiFetch(`${UNIVERSITIES_URL}${university.id}/deactivate/`, { method: "POST" }));
    }, `¿Desactivar ${university.name}? Sus usuarios dejarán de tener acceso.`);
  }

  function activate(university) {
    run(async () => {
      replaceUniversity(await apiFetch(`${UNIVERSITIES_URL}${university.id}/activate/`, { method: "POST" }));
    });
  }

  function remove(university) {
    run(async () => {
      await apiFetch(`${UNIVERSITIES_URL}${university.id}/`, { method: "DELETE" });
      setUniversities((current) => current.filter((u) => u.id !== university.id));
    }, `¿Eliminar ${university.name}? Esta acción no se puede deshacer.`);
  }

  return (
    <section>
      <h2>Universidades</h2>
      <p>
        <Link to="/superadmin/universidades/nueva">Registrar universidad</Link> ·{" "}
        <Link to="/superadmin">Volver al inicio</Link>
      </p>
      {error && <p role="alert">{error}</p>}
      {universities === null && !error && <p>Cargando…</p>}
      {universities?.length === 0 && <p>No hay universidades registradas.</p>}
      {universities?.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Dominio</th>
              <th>Estado</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {universities.map((university) => (
              <tr key={university.id}>
                <td>
                  <Link to={`/superadmin/universidades/${university.id}`}>{university.name}</Link>
                </td>
                <td>{university.domain}</td>
                <td>{university.is_active ? "Activa" : "Desactivada"}</td>
                <td>
                  {university.is_active ? (
                    <>
                      <Link to={`/superadmin/universidades/${university.id}/editar`}>Editar</Link>{" "}
                      <button type="button" onClick={() => deactivate(university)}>
                        Desactivar
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => activate(university)}>
                        Reactivar
                      </button>{" "}
                      <button type="button" onClick={() => remove(university)}>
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
    </section>
  );
}
