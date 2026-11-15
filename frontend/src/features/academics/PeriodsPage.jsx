import { useEffect, useId, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorBlock,
  FilterChips,
  LoadingRows,
  Notice,
  SearchBar,
  StatusChip,
} from "../../components/ui";
import useConfirmation from "./useConfirmation";

const PERIODS_URL = "/api/academics/periods/";

// Estado que calcula la API (campo `status`): vigente, por comenzar, terminado o desactivado (E2-02).
const STATUS = {
  current: { label: "Vigente", tone: "success" },
  upcoming: { label: "Por comenzar", tone: "info" },
  finished: { label: "Terminado", tone: "neutral" },
  inactive: { label: "Desactivado", tone: "warning" },
};

// Fecha de la API (AAAA-MM-DD) como DD-MM-AAAA. Date la lee en UTC y se formatea en UTC, así
// no se corre de día por la zona horaria del navegador.
const DATE = new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });

function formatDate(value) {
  return DATE.format(new Date(value));
}

// Períodos académicos de la universidad del Admin de Universidad (E2-01 a E2-04), con el patrón
// «directorio» del Figma (J1-01): buscador, chips de filtro y tabla. El SuperAdmin ve los de
// todas las universidades, así que además ve de cuál es cada uno.
export default function PeriodsPage() {
  const { session } = useOutletContext();
  const isSuperadmin = session.user.roles.includes("superadmin");
  const [periods, setPeriods] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [confirmation, ask] = useConfirmation();
  const hintId = useId();

  usePageTitle("Períodos académicos", [
    { label: "Inicio", to: isSuperadmin ? "/superadmin" : "/inicio" },
    { label: "Períodos académicos" },
  ]);

  useEffect(() => {
    apiFetch(PERIODS_URL)
      .then((data) => {
        setPeriods(data);
        setLoadError(null);
      })
      .catch(() => setLoadError("No se pudieron cargar los períodos académicos."));
  }, [attempt]);

  // Filtro por estado y búsqueda por código (y universidad, para el SuperAdmin), en el navegador.
  const visible = useMemo(() => {
    if (!periods) return [];
    const q = query.trim().toLowerCase();
    return periods.filter((period) => {
      if (filter === "active" && !period.is_active) return false;
      if (filter === "inactive" && period.is_active) return false;
      if (!q) return true;
      return period.code.toLowerCase().includes(q) || period.university?.name.toLowerCase().includes(q);
    });
  }, [periods, query, filter]);

  function replacePeriod(updated) {
    setPeriods((current) => current.map((p) => (p.id === updated.id ? updated : p)));
  }

  // Muestra el detail de la API si la acción falla (E2-04).
  async function run(action) {
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err.data?.detail ?? "No se pudo completar la acción.");
    }
  }

  function deactivate(period) {
    ask({
      title: `Desactivar el período ${period.code}`,
      description: `¿Desactivar el período ${period.code}? Dejará de estar disponible para crear secciones.`,
      confirmLabel: "Desactivar período",
      onConfirm: () =>
        run(async () => {
          replacePeriod(await apiFetch(`${PERIODS_URL}${period.id}/deactivate/`, { method: "POST" }));
        }),
    });
  }

  function activate(period) {
    run(async () => {
      replacePeriod(await apiFetch(`${PERIODS_URL}${period.id}/activate/`, { method: "POST" }));
    });
  }

  function remove(period) {
    ask({
      title: `Eliminar el período ${period.code}`,
      description: `¿Eliminar el período ${period.code}? Solo se puede eliminar si no tiene secciones. Esta acción no se puede deshacer.`,
      confirmLabel: "Eliminar período",
      onConfirm: () =>
        run(async () => {
          await apiFetch(`${PERIODS_URL}${period.id}/`, { method: "DELETE" });
          setPeriods((current) => current.filter((p) => p.id !== period.id));
        }),
    });
  }

  const columns = [
    { key: "code", label: "Período", render: (period) => <span className="sga-table__cell-main">{period.code}</span> },
    ...(isSuperadmin ? [{ key: "university", label: "Universidad", render: (period) => period.university.name }] : []),
    { key: "start_date", label: "Inicio", render: (period) => formatDate(period.start_date) },
    { key: "grades_deadline", label: "Cierre de notas", render: (period) => formatDate(period.grades_deadline) },
    { key: "end_date", label: "Término", render: (period) => formatDate(period.end_date) },
    {
      key: "status",
      label: "Estado",
      render: (period) => {
        const status = STATUS[period.status];
        return status ? <StatusChip tone={status.tone}>{status.label}</StatusChip> : <span className="sga-dash">—</span>;
      },
    },
    {
      // Las actas del período se cierran solas al terminar el día de cierre de notas (E7-05 y E7-11).
      key: "records",
      label: "Actas",
      render: (period) =>
        period.grades_closed ? (
          <StatusChip tone="warning">Cerradas</StatusChip>
        ) : (
          <StatusChip tone="success">Abiertas</StatusChip>
        ),
    },
    {
      key: "actions",
      label: "Acciones",
      align: "right",
      // Cada botón nombra su período; el motivo de uno deshabilitado va también en un texto
      // oculto que lo describe, porque `title` no llega a todos los lectores de pantalla.
      render: (period) => {
        const hint = period.is_active
          ? "Primero desactívalo para poder eliminarlo."
          : "Primero reactívalo para poder editarlo.";
        const describedBy = `${hintId}-${period.id}`;
        return (
          <div className="sga-table__actions">
            {period.is_active ? (
              <Button variant="ghost" to={`/periodos/${period.id}/editar`} aria-label={`Editar el período ${period.code}`}>
                Editar
              </Button>
            ) : (
              <Button
                variant="ghost"
                disabled
                title={hint}
                aria-label={`Editar el período ${period.code}`}
                aria-describedby={describedBy}
              >
                Editar
              </Button>
            )}
            {period.is_active ? (
              <Button variant="ghost" aria-label={`Desactivar el período ${period.code}`} onClick={() => deactivate(period)}>
                Desactivar
              </Button>
            ) : (
              <Button variant="ghost" aria-label={`Reactivar el período ${period.code}`} onClick={() => activate(period)}>
                Reactivar
              </Button>
            )}
            <Button
              variant="ghost"
              disabled={period.is_active}
              title={period.is_active ? hint : undefined}
              aria-label={`Eliminar el período ${period.code}`}
              aria-describedby={period.is_active ? describedBy : undefined}
              onClick={() => remove(period)}
            >
              Eliminar
            </Button>
            <span className="sga-sr-only" id={describedBy}>
              {hint}
            </span>
          </div>
        );
      },
    },
  ];

  const activeCount = periods?.filter((p) => p.is_active).length ?? 0;

  return (
    <div className="sga-page">
      {error && <Notice tone="danger">{error}</Notice>}
      <SearchBar
        label="Buscar períodos"
        placeholder={isSuperadmin ? "Buscar por código o universidad…" : "Buscar por código…"}
        value={query}
        onChange={setQuery}
        actions={
          <Button to="/periodos/nuevo" icon="plus">
            Nuevo período
          </Button>
        }
      />
      {periods?.length > 0 && (
        <FilterChips
          label="Estado"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Todos", count: periods.length },
            { value: "active", label: "Activos", count: activeCount },
            { value: "inactive", label: "Desactivados", count: periods.length - activeCount },
          ]}
        />
      )}
      <Card
        flush={visible.length > 0}
        title="Períodos"
        meta={periods ? `${visible.length} de ${periods.length} períodos` : undefined}
      >
        {loadError && (
          <ErrorBlock
            message={loadError}
            onRetry={() => {
              setLoadError(null);
              setAttempt((n) => n + 1);
            }}
          />
        )}
        {!periods && !loadError && <LoadingRows rows={4} columns={5} />}
        {periods?.length === 0 && <EmptyState>No hay períodos académicos registrados.</EmptyState>}
        {periods?.length > 0 && visible.length === 0 && (
          <EmptyState>Ningún período coincide con la búsqueda.</EmptyState>
        )}
        {visible.length > 0 && <DataTable columns={columns} rows={visible} caption="Períodos académicos" />}
      </Card>
      {confirmation}
    </div>
  );
}
