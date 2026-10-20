import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { Avatar, Button, Card, ConfirmDialog, DataTable, ErrorBlock, Notice, StatusChip } from "../../components/ui";

// Administradores de las carreras de una facultad (E1-22), para incrustar en FacultyPage y
// MyFacultyPage. Quien llega a esas pantallas ya tiene permiso para consultarlos.
// Se registran desde la ficha de cada carrera, por eso la tarjeta no tiene un botón «Nuevo».
// `onAdminsChange` recibe la lista cada vez que cambia (o null si no se pudo cargar).
export default function ProgramAdminsSection({ facultyId, onAdminsChange }) {
  const [admins, setAdmins] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  // Administrador cuya desactivación espera confirmación.
  const [confirming, setConfirming] = useState(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    apiFetch(`/api/organization/program-admins/?faculty=${facultyId}`)
      .then((data) => {
        setLoadError(false);
        setAdmins(data);
      })
      .catch(() => setLoadError(true));
  }, [facultyId, attempt]);

  useEffect(() => {
    if (admins) onAdminsChange?.(admins);
    else if (loadError) onAdminsChange?.(null);
  }, [admins, loadError, onAdminsChange]);

  // Desactiva o reactiva la cuenta (E1-24) y actualiza su fila con la respuesta de la API.
  async function setActive(admin, active) {
    setError(null);
    setPending(true);
    try {
      const updated = await apiFetch(
        `/api/organization/program-admins/${admin.id}/${active ? "activate" : "deactivate"}/`,
        { method: "POST" },
      );
      setAdmins((current) => current.map((a) => (a.id === updated.id ? updated : a)));
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo completar la acción.");
    } finally {
      setPending(false);
      setConfirming(null);
    }
  }

  const columns = [
    {
      key: "email",
      label: "Administrador",
      render: (admin) => (
        <span className="sga-table__cell-main">
          <Avatar name={admin.email} size="sm" />
          {admin.email}
        </span>
      ),
    },
    {
      key: "program",
      label: "Carrera",
      render: (admin) => (
        <Link className="sga-link" to={`/facultades/${facultyId}/carreras/${admin.program.id}`}>
          {admin.program.name}
        </Link>
      ),
    },
    {
      key: "status",
      label: "Estado",
      render: (admin) => (
        <StatusChip tone={admin.is_active ? "success" : "neutral"}>{admin.is_active ? "Activa" : "Desactivada"}</StatusChip>
      ),
    },
    {
      key: "actions",
      label: "Acciones",
      align: "right",
      // Cada acción nombra la cuenta («Editar jefe@prueba.cl»), no solo el verbo.
      render: (admin) => (
        <div className="sga-table__actions">
          <Button
            variant="ghost"
            to={`/facultades/${facultyId}/administradores-carrera/${admin.id}/editar`}
            aria-label={`Editar ${admin.email}`}
          >
            Editar
          </Button>
          {admin.is_active ? (
            <Button variant="ghost" aria-label={`Desactivar ${admin.email}`} onClick={() => setConfirming(admin)}>
              Desactivar
            </Button>
          ) : (
            <Button
              variant="ghost"
              aria-label={`Reactivar ${admin.email}`}
              onClick={() => setActive(admin, true)}
              disabled={pending}
            >
              Reactivar
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <Card title="Administradores de carrera">
      <div className="sga-page__section">
        {loadError ? (
          <ErrorBlock
            message="No se pudieron cargar los administradores de carrera."
            onRetry={() => setAttempt((n) => n + 1)}
          />
        ) : (
          <>
            {error && <Notice tone="danger">{error}</Notice>}
            <DataTable
              columns={columns}
              rows={admins ?? []}
              loading={admins === null}
              caption="Administradores de carrera de la facultad"
              empty="Todavía no hay administradores de carrera en esta facultad."
            />
          </>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirming)}
        tone="danger"
        pending={pending}
        title={`¿Desactivar a ${confirming?.email}?`}
        description="Dejará de poder iniciar sesión."
        confirmLabel="Desactivar cuenta"
        onConfirm={() => setActive(confirming, false)}
        onCancel={() => setConfirming(null)}
      />
    </Card>
  );
}
