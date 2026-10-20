import { useState } from "react";
import { Link } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, DataTable, EmptyState, ErrorBlock, FilterChips, LoadingRows, Notice, SearchBar, StatusChip } from "../../components/ui";
import { adminError } from "./components/adminErrors";
import ResultsCount from "./components/ResultsCount";
import UniversityOperationDialog from "./components/UniversityOperationDialog";
import useUniversityOperations from "./hooks/useUniversityOperations";
import useUniversityResource from "./hooks/useUniversityResource";

const URL = "/api/institutions/universities/";

// Directorio de universidades (E1-03, E1-04): búsqueda local por nombre o dominio, filtro por
// estado y las operaciones de desactivar, reactivar y eliminar.
export default function UniversitiesPage() {
  usePageTitle("Universidades", [{ label: "Inicio", to: "/superadmin" }, { label: "Universidades" }]);
  const { data: universities, error, retry, setData } = useUniversityResource(URL);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const operations = useUniversityOperations(({ action, university }) => {
    setData((current) =>
      action === "remove" ? current.filter((item) => item.id !== university.id) : current.map((item) => (item.id === university.id ? university : item)),
    );
  });
  const { pending, notice, setNotice, selectOperation } = operations;

  const search = query.trim().toLocaleLowerCase("es");
  const visible = universities?.filter(
    (university) =>
      (filter === "all" || university.is_active === (filter === "active")) &&
      [university.name, university.domain].some((value) => value.toLocaleLowerCase("es").includes(search)),
  );
  const activeCount = universities?.filter((university) => university.is_active).length;
  const filters = [
    { value: "all", label: "Todas", count: universities?.length },
    { value: "active", label: "Activas", count: activeCount },
    { value: "inactive", label: "Desactivadas", count: universities ? universities.length - activeCount : undefined },
  ];

  function refresh() {
    if (universities && !pending) {
      setNotice(null);
      retry();
    }
  }

  const columns = [
    {
      key: "name",
      label: "Universidad",
      render: (university) => (
        <span className="sga-table__cell-main">
          <Link className="sga-link" to={`/superadmin/universidades/${university.id}`}>
            {university.name}
          </Link>
        </span>
      ),
    },
    { key: "domain", label: "Dominio institucional" },
    {
      key: "status",
      label: "Estado",
      render: (university) => (
        <StatusChip tone={university.is_active ? "success" : "neutral"}>{university.is_active ? "Activa" : "Desactivada"}</StatusChip>
      ),
    },
    {
      key: "actions",
      label: "Acciones",
      align: "right",
      render: (university) => (
        <div className="sga-table__actions" role="group" aria-label={`Acciones de ${university.name}`}>
          {university.is_active ? (
            <>
              <Button variant="ghost" to={`/superadmin/universidades/${university.id}/editar`}>
                Editar
              </Button>
              <Button key="deactivate" variant="ghost" disabled={pending} onClick={() => selectOperation("deactivate", university)}>
                Desactivar
              </Button>
            </>
          ) : (
            <>
              <Button key="activate" variant="ghost" disabled={pending} onClick={() => selectOperation("activate", university)}>
                Reactivar
              </Button>
              <Button key="remove" variant="ghost" disabled={pending} onClick={() => selectOperation("remove", university)}>
                Eliminar
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  let content;
  if (error) {
    content = <ErrorBlock message={adminError(error, "No se pudieron cargar las universidades.")} onRetry={retry} />;
  } else if (!universities) {
    content = <LoadingRows rows={4} columns={4} label="Cargando universidades…" />;
  } else if (visible.length === 0) {
    content = universities.length ? (
      <EmptyState
        title="No encontramos coincidencias"
        action={{
          label: "Limpiar búsqueda y filtros",
          onClick: () => {
            setQuery("");
            setFilter("all");
          },
        }}
      >
        Prueba con otro nombre, dominio o estado.
      </EmptyState>
    ) : (
      <EmptyState title="No hay universidades registradas.">
        Registra la primera institución para comenzar a gestionar sus administradores.
      </EmptyState>
    );
  } else {
    content = <DataTable columns={columns} rows={visible} caption="Universidades y acciones disponibles según su estado" />;
  }

  return (
    <div className="sga-page">
      {notice && <Notice tone="success">{notice}</Notice>}

      <section className="sga-page__section" aria-label="Directorio de universidades">
        <SearchBar
          label="Buscar universidad"
          placeholder="Buscar por nombre o dominio…"
          value={query}
          onChange={setQuery}
          actions={
            <>
              <Button variant="secondary" icon="refresh" onClick={refresh} aria-disabled={!universities || pending}>
                Actualizar
              </Button>
              <Button icon="plus" to="/superadmin/universidades/nueva">
                Nueva universidad
              </Button>
            </>
          }
        />
        <FilterChips label="Estado" options={filters} value={filter} onChange={setFilter} />
        <Card flush={Boolean(universities && visible.length && !error)}>{content}</Card>
        {universities && <ResultsCount count={visible.length} total={universities.length} query={query} filter={filter} />}
      </section>

      <p className="sga-meta">
        Desactivar una universidad conserva sus datos y bloquea el acceso de sus usuarios. Solo se puede eliminar si está desactivada y sin
        información asociada.
      </p>
      <UniversityOperationDialog {...operations} />
    </div>
  );
}
