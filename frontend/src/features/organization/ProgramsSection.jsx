import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { Button, Card, ConfirmDialog, DataTable, ErrorBlock, Notice, SearchBar, StatusChip } from "../../components/ui";

const EDIT_BLOCKED = "Primero reactívala para poder editarla.";
const REMOVE_BLOCKED = "Primero desactívala para poder eliminarla.";

// Carreras de una facultad puntual (E1-16 a E1-19), para incrustar en FacultyPage y
// MyFacultyPage. Quien llega a esas pantallas ya tiene permiso para administrarlas.
// `onProgramsChange` recibe la lista cada vez que cambia (o null si no se pudo cargar),
// para que la ficha arme sus métricas sin volver a pedirla.
export default function ProgramsSection({ facultyId, facultyName, facultyIsActive, onProgramsChange }) {
  const [programs, setPrograms] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  // Acción que espera confirmación: { kind: "deactivate" | "remove", program }.
  const [confirming, setConfirming] = useState(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    apiFetch(`/api/organization/programs/?faculty=${facultyId}`)
      .then((data) => {
        setLoadError(false);
        setPrograms(data);
      })
      .catch(() => setLoadError(true));
  }, [facultyId, attempt]);

  useEffect(() => {
    if (programs) onProgramsChange?.(programs);
    else if (loadError) onProgramsChange?.(null);
  }, [programs, loadError, onProgramsChange]);

  const visible = useMemo(() => {
    if (!programs) return [];
    const q = query.trim().toLowerCase();
    return q ? programs.filter((p) => p.name.toLowerCase().includes(q)) : programs;
  }, [programs, query]);

  function replaceProgram(updated) {
    setPrograms((current) => current.map((p) => (p.id === updated.id ? updated : p)));
  }

  // Muestra el detail de la API si la acción falla.
  async function run(action) {
    setError(null);
    setPending(true);
    try {
      await action();
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo completar la acción.");
    } finally {
      setPending(false);
      setConfirming(null);
    }
  }

  function deactivate(program) {
    return run(async () => {
      replaceProgram(await apiFetch(`/api/organization/programs/${program.id}/deactivate/`, { method: "POST" }));
    });
  }

  function activate(program) {
    return run(async () => {
      replaceProgram(await apiFetch(`/api/organization/programs/${program.id}/activate/`, { method: "POST" }));
    });
  }

  function remove(program) {
    return run(async () => {
      await apiFetch(`/api/organization/programs/${program.id}/`, { method: "DELETE" });
      setPrograms((current) => current.filter((p) => p.id !== program.id));
    });
  }

  const columns = [
    {
      key: "name",
      label: "Carrera",
      render: (program) => (
        <Link className="sga-link" to={`/facultades/${facultyId}/carreras/${program.id}`}>
          {program.name}
        </Link>
      ),
    },
    {
      key: "status",
      label: "Estado",
      render: (program) => (
        <StatusChip tone={program.is_active ? "success" : "neutral"}>{program.is_active ? "Activa" : "Desactivada"}</StatusChip>
      ),
    },
    {
      key: "actions",
      label: "Acciones",
      align: "right",
      // Cada acción nombra la carrera («Editar Ingeniería Civil») y, si está deshabilitada,
      // describe el motivo con un texto oculto dentro del botón (el `title` solo lo ve el mouse).
      render: (program) => (
        <div className="sga-table__actions">
          {program.is_active ? (
            <Button
              variant="ghost"
              to={`/facultades/${facultyId}/carreras/${program.id}/editar`}
              aria-label={`Editar ${program.name}`}
            >
              Editar
            </Button>
          ) : (
            <Button
              variant="ghost"
              disabled
              title={EDIT_BLOCKED}
              aria-label={`Editar ${program.name}`}
              aria-describedby={`program-${program.id}-edit-reason`}
            >
              Editar
              <span className="sga-sr-only" id={`program-${program.id}-edit-reason`}>
                {EDIT_BLOCKED}
              </span>
            </Button>
          )}
          {program.is_active ? (
            <Button
              variant="ghost"
              aria-label={`Desactivar ${program.name}`}
              onClick={() => setConfirming({ kind: "deactivate", program })}
            >
              Desactivar
            </Button>
          ) : (
            <Button
              variant="ghost"
              aria-label={`Reactivar ${program.name}`}
              onClick={() => activate(program)}
              disabled={pending}
            >
              Reactivar
            </Button>
          )}
          <Button
            variant="ghost"
            disabled={program.is_active}
            title={program.is_active ? REMOVE_BLOCKED : undefined}
            aria-label={`Eliminar ${program.name}`}
            aria-describedby={program.is_active ? `program-${program.id}-remove-reason` : undefined}
            onClick={() => setConfirming({ kind: "remove", program })}
          >
            Eliminar
            {program.is_active && (
              <span className="sga-sr-only" id={`program-${program.id}-remove-reason`}>
                {REMOVE_BLOCKED}
              </span>
            )}
          </Button>
        </div>
      ),
    },
  ];

  const target = confirming?.program;

  return (
    <Card
      title="Carreras"
      actions={
        facultyIsActive && (
          <Button to={`/facultades/${facultyId}/carreras/nueva`} state={{ facultyName }}>
            Nueva carrera
          </Button>
        )
      }
    >
      <div className="sga-page__section">
        {loadError ? (
          <ErrorBlock message="No se pudieron cargar las carreras." onRetry={() => setAttempt((n) => n + 1)} />
        ) : (
          <>
            <SearchBar label="Buscar carrera" placeholder="Buscar carrera…" value={query} onChange={setQuery} />
            {error && <Notice tone="danger">{error}</Notice>}
            <DataTable
              columns={columns}
              rows={visible}
              loading={programs === null}
              caption="Carreras de la facultad"
              empty={
                programs?.length === 0
                  ? "Todavía no hay carreras registradas en esta facultad."
                  : "Ninguna carrera coincide con la búsqueda."
              }
            />
            {programs && (
              <p className="sga-meta sga-num" role="status" aria-live="polite">
                {visible.length} de {programs.length} {programs.length === 1 ? "carrera" : "carreras"}
              </p>
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirming)}
        tone="danger"
        pending={pending}
        title={confirming?.kind === "remove" ? `¿Eliminar ${target?.name}?` : `¿Desactivar ${target?.name}?`}
        description={
          confirming?.kind === "remove"
            ? "Esta acción no se puede deshacer."
            : "Dejará de estar disponible para nuevas operaciones."
        }
        confirmLabel={confirming?.kind === "remove" ? "Eliminar carrera" : "Desactivar carrera"}
        onConfirm={() => (confirming.kind === "remove" ? remove(target) : deactivate(target))}
        onCancel={() => setConfirming(null)}
      />
    </Card>
  );
}
