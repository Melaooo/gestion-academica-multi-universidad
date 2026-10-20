import { useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, ConfirmDialog, DataTable, ErrorBlock, Notice, SearchBar, StatusChip } from "../../components/ui";

const FACULTIES_URL = "/api/organization/faculties/";
const EDIT_BLOCKED = "Primero reactívala para poder editarla.";
const REMOVE_BLOCKED = "Primero desactívala para poder eliminarla.";

// Facultades de la universidad del Admin de Universidad (E1-12, E1-13, E1-14, E1-15).
// El SuperAdmin ve las de todas las universidades, así que además ve de cuál es cada una.
export default function FacultiesPage() {
  const { session } = useOutletContext();
  const isSuperadmin = session.user.roles.includes("superadmin");
  const [faculties, setFaculties] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  // Acción que espera confirmación: { kind: "deactivate" | "remove", faculty }.
  const [confirming, setConfirming] = useState(null);
  const [pending, setPending] = useState(false);

  usePageTitle("Facultades", [{ label: "Inicio", to: "/inicio" }, { label: "Facultades" }]);

  useEffect(() => {
    apiFetch(FACULTIES_URL)
      .then((data) => {
        setLoadError(false);
        setFaculties(data);
      })
      .catch(() => setLoadError(true));
  }, [attempt]);

  const visible = useMemo(() => {
    if (!faculties) return [];
    const q = query.trim().toLowerCase();
    return q ? faculties.filter((f) => f.name.toLowerCase().includes(q)) : faculties;
  }, [faculties, query]);

  function replaceFaculty(updated) {
    setFaculties((current) => current.map((f) => (f.id === updated.id ? updated : f)));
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

  function deactivate(faculty) {
    return run(async () => {
      replaceFaculty(await apiFetch(`${FACULTIES_URL}${faculty.id}/deactivate/`, { method: "POST" }));
    });
  }

  function activate(faculty) {
    return run(async () => {
      replaceFaculty(await apiFetch(`${FACULTIES_URL}${faculty.id}/activate/`, { method: "POST" }));
    });
  }

  function remove(faculty) {
    return run(async () => {
      await apiFetch(`${FACULTIES_URL}${faculty.id}/`, { method: "DELETE" });
      setFaculties((current) => current.filter((f) => f.id !== faculty.id));
    });
  }

  const columns = [
    {
      key: "name",
      label: "Facultad",
      render: (faculty) => (
        <Link className="sga-link" to={`/facultades/${faculty.id}`}>
          {faculty.name}
        </Link>
      ),
    },
    ...(isSuperadmin ? [{ key: "university", label: "Universidad", render: (faculty) => faculty.university.name }] : []),
    {
      key: "status",
      label: "Estado",
      render: (faculty) => (
        <StatusChip tone={faculty.is_active ? "success" : "neutral"}>{faculty.is_active ? "Activa" : "Desactivada"}</StatusChip>
      ),
    },
    {
      key: "actions",
      label: "Acciones",
      align: "right",
      // Cada acción nombra la facultad («Editar Facultad de Ingeniería») y, si está deshabilitada,
      // describe el motivo con un texto oculto dentro del botón (el `title` solo lo ve el mouse).
      render: (faculty) => (
        <div className="sga-table__actions">
          <Button variant="ghost" to={`/facultades/${faculty.id}`} aria-label={`Ver ${faculty.name}`}>
            Ver
          </Button>
          {faculty.is_active ? (
            <Button variant="ghost" to={`/facultades/${faculty.id}/editar`} aria-label={`Editar ${faculty.name}`}>
              Editar
            </Button>
          ) : (
            <Button
              variant="ghost"
              disabled
              title={EDIT_BLOCKED}
              aria-label={`Editar ${faculty.name}`}
              aria-describedby={`faculty-${faculty.id}-edit-reason`}
            >
              Editar
              <span className="sga-sr-only" id={`faculty-${faculty.id}-edit-reason`}>
                {EDIT_BLOCKED}
              </span>
            </Button>
          )}
          {faculty.is_active ? (
            <Button
              variant="ghost"
              aria-label={`Desactivar ${faculty.name}`}
              onClick={() => setConfirming({ kind: "deactivate", faculty })}
            >
              Desactivar
            </Button>
          ) : (
            <Button
              variant="ghost"
              aria-label={`Reactivar ${faculty.name}`}
              onClick={() => activate(faculty)}
              disabled={pending}
            >
              Reactivar
            </Button>
          )}
          <Button
            variant="ghost"
            disabled={faculty.is_active}
            title={faculty.is_active ? REMOVE_BLOCKED : undefined}
            aria-label={`Eliminar ${faculty.name}`}
            aria-describedby={faculty.is_active ? `faculty-${faculty.id}-remove-reason` : undefined}
            onClick={() => setConfirming({ kind: "remove", faculty })}
          >
            Eliminar
            {faculty.is_active && (
              <span className="sga-sr-only" id={`faculty-${faculty.id}-remove-reason`}>
                {REMOVE_BLOCKED}
              </span>
            )}
          </Button>
        </div>
      ),
    },
  ];

  const target = confirming?.faculty;

  return (
    <div className="sga-page">
      <SearchBar
        label="Buscar facultad"
        placeholder="Buscar facultad…"
        value={query}
        onChange={setQuery}
        actions={<Button to="/facultades/nueva">Nueva facultad</Button>}
      />
      {error && <Notice tone="danger">{error}</Notice>}
      {loadError ? (
        <Card>
          <ErrorBlock message="No se pudieron cargar las facultades." onRetry={() => setAttempt((n) => n + 1)} />
        </Card>
      ) : (
        <section className="sga-page__section">
          <Card flush>
            <DataTable
              columns={columns}
              rows={visible}
              loading={faculties === null}
              caption="Facultades"
              empty={faculties?.length === 0 ? "No hay facultades registradas." : "Ninguna facultad coincide con la búsqueda."}
              emptyAction={faculties?.length === 0 ? { label: "Nueva facultad", to: "/facultades/nueva" } : undefined}
            />
          </Card>
          {faculties && (
            <p className="sga-meta sga-num" role="status" aria-live="polite">
              {visible.length} de {faculties.length} {faculties.length === 1 ? "facultad" : "facultades"}
            </p>
          )}
        </section>
      )}

      <ConfirmDialog
        open={Boolean(confirming)}
        tone="danger"
        pending={pending}
        title={confirming?.kind === "remove" ? `¿Eliminar ${target?.name}?` : `¿Desactivar ${target?.name}?`}
        description={
          confirming?.kind === "remove"
            ? "Solo se puede eliminar si no tiene nada asociado. Esta acción no se puede deshacer."
            : "Dejará de estar disponible para nuevas operaciones."
        }
        confirmLabel={confirming?.kind === "remove" ? "Eliminar facultad" : "Desactivar facultad"}
        onConfirm={() => (confirming.kind === "remove" ? remove(target) : deactivate(target))}
        onCancel={() => setConfirming(null)}
      />
    </div>
  );
}
