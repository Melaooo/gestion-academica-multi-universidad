import { Link, useNavigate, useParams } from "react-router-dom";
import useUniversityOperations from "./hooks/useUniversityOperations";
import UniversityActionsMenu from "./components/UniversityActionsMenu";
import UniversityOperationDialog from "./components/UniversityOperationDialog";
import AdminDirectory from "./components/AdminDirectory";
import { adminError } from "./components/adminErrors";
import { Alert, Button, LoadingState, PageHeader, StatusBadge } from "./components/ui";
import useUniversityResource from "./hooks/useUniversityResource";

function UniversityDetail({ id }) {
  const navigate = useNavigate();
  const { data: university, error, retry, setData } = useUniversityResource(`/api/institutions/universities/${id}/`);
  const operations = useUniversityOperations(({ action, university: updated }) => {
    if (action === "remove") navigate("/superadmin/universidades", { replace: true });
    else setData(updated);
  });
  return (
    <section className="sa-universities bo-detail">
      <title>{university ? `${university.name} · Berliné` : "Detalle de universidad · Berliné"}</title>
      <Link className="bo-back" to="/superadmin/universidades">← Universidades</Link>
      {!university && !error && <LoadingState>Cargando universidad…</LoadingState>}
      {error && <div className="sa-panel sa-state-panel"><Alert>{adminError(error, "No se pudo cargar la universidad.")}</Alert><Button variant="quiet" onClick={retry}>Reintentar</Button></div>}
      {university && <>
        <div className="bo-page-header">
          <PageHeader eyebrow="Detalle institucional" title={university.name}>Información de la institución y gestión de sus administradores.</PageHeader>
          <div className="bo-page-header__actions">{university.is_active && <Link className="bo-btn bo-btn--soft" to={`/superadmin/universidades/${id}/editar`}>Editar universidad</Link>}
          <UniversityActionsMenu university={university} pending={operations.pending} onSelect={operations.selectOperation} /></div>
        </div>
        <dl className="bo-surface bo-summary">
          <div className="bo-summary__item"><dt className="bo-summary__label">Dominio institucional</dt><dd className="bo-summary__value">{university.domain}</dd></div>
          <div className="bo-summary__item"><dt className="bo-summary__label">Estado de la universidad</dt><dd className="bo-summary__value"><StatusBadge active={university.is_active} /></dd></div>
          <div className="bo-summary__item"><dt className="bo-summary__label">Ayudantes y correctores</dt><dd className="bo-summary__value">{university.uses_support_roles ? "Habilitados" : "Deshabilitados"}<span className="bo-summary__hint">Configuración de nuevas asignaciones</span></dd></div>
        </dl>
        {!university.is_active && <p className="bo-alert bo-alert--warning">La universidad está desactivada. Sus usuarios no pueden acceder y no se pueden registrar ni reactivar administradores. Puedes reactivarla desde Más acciones.</p>}
        {operations.notice && <p className="bo-alert bo-alert--success" role="status">{operations.notice}</p>}
        <AdminDirectory university={university} />
      </>}
      <UniversityOperationDialog {...operations} />
    </section>
  );
}

export default function UniversityPage() {
  const { id } = useParams();
  return <UniversityDetail key={id} id={id} />;
}
