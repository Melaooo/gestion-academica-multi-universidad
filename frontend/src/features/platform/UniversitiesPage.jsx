import { useState } from "react";
import { Link } from "react-router-dom";
import useUniversityOperations from "./hooks/useUniversityOperations";
import { adminError } from "./components/adminErrors";
import ResultsCount from "./components/ResultsCount";
import UniversityOperationDialog from "./components/UniversityOperationDialog";
import { Alert, Button, EmptyState, Icon, IconButton, LoadingState, PageHeader, SearchField, SegmentedFilter, StatusBadge } from "./components/ui";
import useUniversityResource from "./hooks/useUniversityResource";

const URL = "/api/institutions/universities/";

export default function UniversitiesPage() {
  const { data: universities, error, retry, setData } = useUniversityResource(URL);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const operations = useUniversityOperations(({ action, university }) => {
    setData(current => action === "remove" ? current.filter(item => item.id !== university.id)
      : current.map(item => item.id === university.id ? university : item));
  });
  const { pending, notice, setNotice, selectOperation } = operations;

  const search = query.trim().toLocaleLowerCase("es");
  const visible = universities?.filter((university) =>
    (filter === "all" || university.is_active === (filter === "active")) &&
    [university.name, university.domain].some((value) => value.toLocaleLowerCase("es").includes(search)),
  );


  return (
    <section className="sa-universities bo-directory">
      <title>Universidades · Berliné</title>
      <div className="bo-page-header">
        <PageHeader eyebrow="Gestión institucional" title="Universidades">
          Consulta las instituciones de Berliné y administra su disponibilidad.
        </PageHeader>
        <Link className="bo-btn bo-btn--primary" to="/superadmin/universidades/nueva">
          <Icon name="plus" /> Registrar universidad
        </Link>
      </div>
      {notice && <div className="bo-alert bo-alert--success" role="status"><Icon name="check" /><span>{notice}</span></div>}
      <div className="bo-sr-only"><h2>Directorio de universidades</h2><p>Encuentra una institución por su nombre o dominio.</p></div>
      <div className="bo-toolbar">
        <SearchField id="sa-university-search" label="Buscar universidad" placeholder="Nombre o dominio institucional"
          value={query} onChange={(event) => setQuery(event.target.value)} />
        <span id="sa-university-filter" className="bo-sr-only">Estado</span>
        <SegmentedFilter labelledBy="sa-university-filter" options={[{ value: "all", label: "Todas" }, { value: "active", label: "Activas" }, { value: "inactive", label: "Desactivadas" }]}
          value={filter} onChange={setFilter} />
        {universities && <ResultsCount count={visible.length} total={universities.length} query={query} filter={filter} />}
        <IconButton label="Actualizar" icon="refresh" onClick={() => { if (universities && !pending) { setNotice(null); retry(); } }} aria-disabled={!universities || pending} />
      </div>
      <div className="bo-surface bo-table-wrap">
        {error && <div className="sa-state-panel"><Alert>{adminError(error, "No se pudieron cargar las universidades.")}</Alert><Button variant="quiet" onClick={retry}>Reintentar</Button></div>}
        {!universities && !error && <div className="sa-state-panel"><LoadingState skeleton>Cargando universidades…</LoadingState></div>}
        {universities && (
          <>
            {visible.length === 0 ? (
              <EmptyState title={universities.length ? "No encontramos coincidencias" : "No hay universidades registradas."}>
                <p>{universities.length ? "Prueba con otro nombre, dominio o estado." : "Registra la primera institución para comenzar a gestionar sus administradores."}</p>
                {universities.length ? <Button variant="quiet" onClick={() => { setQuery(""); setFilter("all"); }}>Limpiar búsqueda y filtros</Button> :
                  <Link className="bo-btn bo-btn--primary" to="/superadmin/universidades/nueva">Registrar universidad</Link>}
              </EmptyState>
            ) : (
              <table className="sa-university-table bo-table" role="table">
                <caption className="sa-sr-only">Universidades y acciones disponibles según su estado</caption>
                <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Universidad</th><th role="columnheader" scope="col" data-col="domain">Dominio institucional</th><th role="columnheader" scope="col">Estado</th><th role="columnheader" scope="col">Acciones</th></tr></thead>
                <tbody role="rowgroup">
                  {visible.map((university) => (
                    <tr key={university.id} role="row">
                      <th role="rowheader" scope="row" className="sa-university-name">
                        <Link className="bo-table__name" to={`/superadmin/universidades/${university.id}`}>{university.name}</Link>
                        <span className="bo-table__sub" aria-hidden="true" data-domain={university.domain} />
                      </th>
                      <td role="cell" data-col="domain" className="bo-table__muted" data-label="Dominio">{university.domain}</td>
                      <td role="cell" data-label="Estado"><StatusBadge active={university.is_active} /></td>
                      <td role="cell" className="sa-row-actions">
                        <div className="bo-row-actions" role="group" aria-label={`Acciones de ${university.name}`}>
                          {university.is_active ? (
                            <>
                              <Link className="bo-chip" to={`/superadmin/universidades/${university.id}/editar`}>Editar</Link>
                              <Button rowAction key="deactivate" variant="text-danger" disabled={pending} onClick={() => selectOperation("deactivate", university)}>Desactivar</Button>
                            </>
                          ) : (
                            <>
                              <Button rowAction key="activate" variant="quiet" disabled={pending} onClick={() => selectOperation("activate", university)}>Reactivar</Button>
                              <Button rowAction key="remove" variant="text-danger" disabled={pending} onClick={() => selectOperation("remove", university)}>Eliminar</Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </div>
      <p className="bo-note"><Icon name="lock" /> Desactivar una universidad conserva sus datos y bloquea el acceso de sus usuarios. Solo se puede eliminar si está desactivada y sin información asociada.</p>
      <UniversityOperationDialog {...operations} />
    </section>
  );
}
