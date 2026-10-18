import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";

const PERIODS_URL = "/api/academics/periods/";

// Estado que calcula la API (campo `status`): vigente, por comenzar, terminado o desactivado (E2-02).
const STATUS = {
  current: { label: "Vigente", className: "org-badge-active" },
  upcoming: { label: "Por comenzar", className: "org-badge-active" },
  finished: { label: "Terminado", className: "org-badge-inactive" },
  inactive: { label: "Desactivado", className: "org-badge-inactive" },
};

// Fecha de la API (AAAA-MM-DD) como DD-MM-AAAA, sin pasar por Date para no correrla de día por la zona horaria.
function formatDate(value) {
  return value.split("-").reverse().join("-");
}

// Períodos académicos de la universidad del Admin de Universidad (E2-01 a E2-04).
// El SuperAdmin ve los de todas las universidades, así que además ve de cuál es cada uno.
export default function PeriodsPage() {
  const { session } = useOutletContext();
  const isSuperadmin = session.user.roles.includes("superadmin");
  const [periods, setPeriods] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    apiFetch(PERIODS_URL)
      .then(setPeriods)
      .catch(() => setError("No se pudieron cargar los períodos académicos."));
  }, []);

  function replacePeriod(updated) {
    setPeriods((current) => current.map((p) => (p.id === updated.id ? updated : p)));
  }

  // Pide confirmación si corresponde y muestra el detail de la API si la acción falla (E2-04).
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

  function deactivate(period) {
    run(async () => {
      replacePeriod(await apiFetch(`${PERIODS_URL}${period.id}/deactivate/`, { method: "POST" }));
    }, `¿Desactivar el período ${period.code}? Dejará de estar disponible para crear secciones.`);
  }

  function activate(period) {
    run(async () => {
      replacePeriod(await apiFetch(`${PERIODS_URL}${period.id}/activate/`, { method: "POST" }));
    });
  }

  function remove(period) {
    run(async () => {
      await apiFetch(`${PERIODS_URL}${period.id}/`, { method: "DELETE" });
      setPeriods((current) => current.filter((p) => p.id !== period.id));
    }, `¿Eliminar el período ${period.code}? Solo se puede eliminar si no tiene secciones. Esta acción no se puede deshacer.`);
  }

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[{ label: "Inicio", to: "/inicio" }, { label: "Períodos académicos" }]}
        title="Períodos académicos"
      />
      <div className="org-content">
        <div className="org-toolbar">
          <Link className="org-btn-secondary" to={isSuperadmin ? "/superadmin" : "/inicio"}>
            ← Volver
          </Link>
          <Link className="org-btn-create" to="/periodos/nuevo">
            Crear período
          </Link>
        </div>
        {error && <p className="org-error">{error}</p>}
        {periods === null && !error && <p className="org-empty">Cargando…</p>}
        {periods?.length === 0 && <p className="org-empty">No hay períodos académicos registrados.</p>}
        {periods?.length > 0 && (
          <table className="org-table">
            <thead>
              <tr>
                <th>Período</th>
                {isSuperadmin && <th>Universidad</th>}
                <th>Inicio</th>
                <th>Cierre de notas</th>
                <th>Término</th>
                <th>Estado</th>
                <th>Editar</th>
                <th>Disponibilidad</th>
                <th>Eliminar</th>
              </tr>
            </thead>
            <tbody>
              {periods.map((period) => {
                const status = STATUS[period.status];
                return (
                  <tr key={period.id}>
                    <td>{period.code}</td>
                    {isSuperadmin && <td>{period.university.name}</td>}
                    <td>{formatDate(period.start_date)}</td>
                    <td>{formatDate(period.grades_deadline)}</td>
                    <td>{formatDate(period.end_date)}</td>
                    <td>
                      {status ? <span className={`org-badge ${status.className}`}>{status.label}</span> : "—"}
                    </td>
                    <td>
                      {period.is_active ? (
                        <Link className="org-btn-small" to={`/periodos/${period.id}/editar`}>
                          Editar
                        </Link>
                      ) : (
                        <button
                          className="org-btn-small"
                          type="button"
                          disabled
                          title="Primero reactívalo para poder editarlo."
                        >
                          Editar
                        </button>
                      )}
                    </td>
                    <td>
                      {period.is_active ? (
                        <button className="org-btn-small" type="button" onClick={() => deactivate(period)}>
                          Desactivar
                        </button>
                      ) : (
                        <button className="org-btn-small" type="button" onClick={() => activate(period)}>
                          Reactivar
                        </button>
                      )}
                    </td>
                    <td>
                      <button
                        className="org-btn-small-destructive"
                        type="button"
                        disabled={period.is_active}
                        title={period.is_active ? "Primero desactívalo para poder eliminarlo." : undefined}
                        onClick={() => remove(period)}
                      >
                        Eliminar
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
