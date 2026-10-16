import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";

// Carreras de una facultad puntual (E1-16 a E1-19), para incrustar en FacultyPage y
// MyFacultyPage. Quien llega a esas pantallas ya tiene permiso para administrarlas.
export default function ProgramsSection({ facultyId, facultyName, facultyIsActive }) {
  const [programs, setPrograms] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    apiFetch(`/api/organization/programs/?faculty=${facultyId}`)
      .then(setPrograms)
      .catch(() => setError("No se pudieron cargar las carreras."));
  }, [facultyId]);

  const visible = useMemo(() => {
    if (!programs) return programs;
    const q = query.trim().toLowerCase();
    return q ? programs.filter((p) => p.name.toLowerCase().includes(q)) : programs;
  }, [programs, query]);

  function replaceProgram(updated) {
    setPrograms((current) => current.map((p) => (p.id === updated.id ? updated : p)));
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

  function deactivate(program) {
    run(async () => {
      replaceProgram(
        await apiFetch(`/api/organization/programs/${program.id}/deactivate/`, { method: "POST" }),
      );
    }, `¿Desactivar ${program.name}? Dejará de estar disponible para nuevas operaciones.`);
  }

  function activate(program) {
    run(async () => {
      replaceProgram(await apiFetch(`/api/organization/programs/${program.id}/activate/`, { method: "POST" }));
    });
  }

  function remove(program) {
    run(async () => {
      await apiFetch(`/api/organization/programs/${program.id}/`, { method: "DELETE" });
      setPrograms((current) => current.filter((p) => p.id !== program.id));
    }, `¿Eliminar ${program.name}? Esta acción no se puede deshacer.`);
  }

  return (
    <>
      {programs && (
        <div className="org-stats">
          <div className="org-stat">
            <p className="org-stat-label">CARRERAS</p>
            <p className="org-stat-value">{programs.length}</p>
            <p className="org-stat-caption">registradas</p>
          </div>
        </div>
      )}
      <h3 className="org-section-title">Carreras</h3>
      <div className="org-toolbar">
        <input
          className="org-search"
          type="search"
          placeholder="Buscar carrera…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {facultyIsActive && (
          <Link className="org-btn-create" to={`/facultades/${facultyId}/carreras/nueva`} state={{ facultyName }}>
            Crear carrera
          </Link>
        )}
      </div>
      {error && <p className="org-error">{error}</p>}
      {visible === null && !error && <p className="org-empty">Cargando…</p>}
      {visible?.length === 0 && (
        <p className="org-empty">
          {programs.length === 0
            ? "Todavía no hay carreras registradas en esta facultad."
            : "Ninguna carrera coincide con la búsqueda."}
        </p>
      )}
      {visible?.length > 0 && (
        <table className="org-table">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Estado</th>
              <th>Editar</th>
              <th>Disponibilidad</th>
              <th>Eliminar</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((program) => (
              <tr key={program.id}>
                <td>
                  <Link className="org-link" to={`/facultades/${facultyId}/carreras/${program.id}`}>
                    {program.name}
                  </Link>
                </td>
                <td>
                  <span className={`org-badge ${program.is_active ? "org-badge-active" : "org-badge-inactive"}`}>
                    {program.is_active ? "Activa" : "Desactivada"}
                  </span>
                </td>
                <td>
                  {program.is_active ? (
                    <Link className="org-btn-small" to={`/facultades/${facultyId}/carreras/${program.id}/editar`}>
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
                  {program.is_active ? (
                    <button className="org-btn-small" type="button" onClick={() => deactivate(program)}>
                      Desactivar
                    </button>
                  ) : (
                    <button className="org-btn-small" type="button" onClick={() => activate(program)}>
                      Reactivar
                    </button>
                  )}
                </td>
                <td>
                  <button
                    className="org-btn-small-destructive"
                    type="button"
                    disabled={program.is_active}
                    title={program.is_active ? "Primero desactívala para poder eliminarla." : undefined}
                    onClick={() => remove(program)}
                  >
                    Eliminar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
