import { useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "./OrgTopbar";
import "./organization.css";

const FACULTIES_URL = "/api/organization/faculties/";

// Facultades de la universidad del Admin de Universidad (E1-12, E1-13, E1-14, E1-15).
// El SuperAdmin ve las de todas las universidades, así que además ve de cuál es cada una.
export default function FacultiesPage() {
  const { session } = useOutletContext();
  const isSuperadmin = session.user.roles.includes("superadmin");
  const [faculties, setFaculties] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    apiFetch(FACULTIES_URL)
      .then(setFaculties)
      .catch(() => setError("No se pudieron cargar las facultades."));
  }, []);

  const visible = useMemo(() => {
    if (!faculties) return faculties;
    const q = query.trim().toLowerCase();
    return q ? faculties.filter((f) => f.name.toLowerCase().includes(q)) : faculties;
  }, [faculties, query]);

  function replaceFaculty(updated) {
    setFaculties((current) => current.map((f) => (f.id === updated.id ? updated : f)));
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

  function deactivate(faculty) {
    run(async () => {
      replaceFaculty(await apiFetch(`${FACULTIES_URL}${faculty.id}/deactivate/`, { method: "POST" }));
    }, `¿Desactivar ${faculty.name}? Dejará de estar disponible para nuevas operaciones.`);
  }

  function activate(faculty) {
    run(async () => {
      replaceFaculty(await apiFetch(`${FACULTIES_URL}${faculty.id}/activate/`, { method: "POST" }));
    });
  }

  function remove(faculty) {
    run(async () => {
      await apiFetch(`${FACULTIES_URL}${faculty.id}/`, { method: "DELETE" });
      setFaculties((current) => current.filter((f) => f.id !== faculty.id));
    }, `¿Eliminar ${faculty.name}? Solo se puede eliminar si no tiene nada asociado. Esta acción no se puede deshacer.`);
  }

  return (
    <section className="org-page">
      <OrgTopbar breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Facultad" }]} title="Facultades" />
      <div className="org-content">
        {faculties && (
          <div className="org-stats">
            <div className="org-stat">
              <p className="org-stat-label">FACULTADES</p>
              <p className="org-stat-value">{faculties.length}</p>
              <p className="org-stat-caption">registradas</p>
            </div>
          </div>
        )}
        <div className="org-toolbar">
          <input
            className="org-search"
            type="search"
            placeholder="Buscar facultad…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Link className="org-btn-create" to="/facultades/nueva">
            Crear facultad
          </Link>
        </div>
        {error && <p className="org-error">{error}</p>}
        {visible === null && !error && <p className="org-empty">Cargando…</p>}
        {visible?.length === 0 && (
          <p className="org-empty">
            {faculties.length === 0 ? "No hay facultades registradas." : "Ninguna facultad coincide con la búsqueda."}
          </p>
        )}
        {visible?.length > 0 && (
          <table className="org-table">
            <thead>
              <tr>
                <th>Nombre</th>
                {isSuperadmin && <th>Universidad</th>}
                <th>Estado</th>
                <th>Editar</th>
                <th>Disponibilidad</th>
                <th>Eliminar</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((faculty) => (
                <tr key={faculty.id}>
                  <td>
                    <Link className="org-link" to={`/facultades/${faculty.id}`}>
                      {faculty.name}
                    </Link>
                  </td>
                  {isSuperadmin && <td>{faculty.university.name}</td>}
                  <td>
                    <span className={`org-badge ${faculty.is_active ? "org-badge-active" : "org-badge-inactive"}`}>
                      {faculty.is_active ? "Activa" : "Desactivada"}
                    </span>
                  </td>
                  <td>
                    {faculty.is_active ? (
                      <Link className="org-btn-small" to={`/facultades/${faculty.id}/editar`}>
                        Editar
                      </Link>
                    ) : (
                      <button
                        className="org-btn-small"
                        type="button"
                        disabled
                        title="Primero reactívala para poder editarla."
                      >
                        Editar
                      </button>
                    )}
                  </td>
                  <td>
                    {faculty.is_active ? (
                      <button className="org-btn-small" type="button" onClick={() => deactivate(faculty)}>
                        Desactivar
                      </button>
                    ) : (
                      <button className="org-btn-small" type="button" onClick={() => activate(faculty)}>
                        Reactivar
                      </button>
                    )}
                  </td>
                  <td>
                    <button
                      className="org-btn-small-destructive"
                      type="button"
                      disabled={faculty.is_active}
                      title={faculty.is_active ? "Primero desactívala para poder eliminarla." : undefined}
                      onClick={() => remove(faculty)}
                    >
                      Eliminar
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
