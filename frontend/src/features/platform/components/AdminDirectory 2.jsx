import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import useSuperadminApi from "../hooks/useSuperadminApi";
import useUniversityResource from "../hooks/useUniversityResource";
import ConfirmDialog from "./ConfirmDialog";
import { adminError } from "./adminErrors";
import { Alert, Button, EmptyState, Icon, LoadingState, StatusBadge } from "./ui";

const actions = {
  deactivate: { label: "Desactivar cuenta", result: "desactivada", danger: true },
  activate: { label: "Reactivar cuenta", result: "reactivada" },
  remove: { label: "Eliminar cuenta", result: "eliminada", danger: true },
};

export default function AdminDirectory({ university }) {
  const { request, isActive } = useSuperadminApi();
  const url = `/api/institutions/universities/${university.id}/admins/`;
  const { data: admins, error, retry, setData } = useUniversityResource(url);
  const [operation, setOperation] = useState(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState(null);
  const [notice, setNotice] = useState(null);
  const inFlight = useRef(false);

  function select(action, admin) {
    if (inFlight.current) return;
    setNotice(null);
    setFailure(null);
    setOperation({ action, admin });
  }

  async function confirm() {
    if (inFlight.current || !operation) return;
    inFlight.current = true;
    setPending(true);
    setFailure(null);
    const { action, admin } = operation;
    try {
      if (action === "remove") {
        await request(`${url}${admin.id}/`, { method: "DELETE" });
        setData((current) => current.filter((item) => item.id !== admin.id));
      } else {
        const updated = await request(`${url}${admin.id}/${action}/`, { method: "POST" });
        setData((current) => current.map((item) => item.id === updated.id ? updated : item));
      }
      setNotice(`${admin.email}: cuenta ${actions[action].result} correctamente.`);
      setOperation(null);
    } catch (err) {
      if (!isActive()) return;
      setFailure(adminError(err));
    } finally {
      inFlight.current = false;
      if (isActive()) setPending(false);
    }
  }

  return (
    <section className="bo-admin-directory" aria-labelledby="sa-admin-heading">
      {notice && <div role="status" className="bo-alert bo-alert--success"><Icon name="check" /><span>{notice}</span></div>}
        <div className="bo-section-head">
          <div><h2 className="bo-section-title" id="sa-admin-heading">Administradores institucionales</h2><p className="bo-sr-only">Cuentas responsables de administrar esta universidad.</p>{admins && <p className="bo-section-desc" role="status">{admins.length} {admins.length === 1 ? "cuenta registrada" : "cuentas registradas"}</p>}</div>
          {university.is_active && <Link className="bo-btn bo-btn--primary" to={`/superadmin/universidades/${university.id}/administradores/nuevo`}><Icon name="plus" /> Registrar administrador</Link>}
        </div>
      <div className="bo-surface bo-table-wrap">
        {error && <div className="sa-state-panel"><Alert>{adminError(error, "No se pudieron cargar los administradores.")}</Alert><Button variant="quiet" onClick={retry}>Reintentar administradores</Button></div>}
        {!admins && !error && <div className="sa-state-panel"><LoadingState skeleton>Cargando administradores…</LoadingState></div>}
        {admins && <>
          {admins.length === 0 ? <EmptyState title="No hay administradores registrados"><p>{university.is_active ? "Registra una cuenta para que esta universidad pueda comenzar su administración institucional." : "Reactiva la universidad antes de registrar su primer administrador."}</p></EmptyState> :
            <table className="sa-university-table sa-admin-table bo-table" role="table">
              <caption className="sa-sr-only">Administradores de {university.name}</caption>
              <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Correo institucional</th><th role="columnheader" scope="col">Estado de la cuenta</th><th role="columnheader" scope="col">Acciones</th></tr></thead>
              <tbody role="rowgroup">{admins.map((admin) => <tr key={admin.id} role="row">
                <th role="rowheader" scope="row" className="sa-university-name">{admin.email.split("@")[0]}<wbr />@{admin.email.split("@").slice(1).join("@")}</th>
                <td role="cell" data-label="Estado"><StatusBadge active={admin.is_active} /></td>
                <td role="cell" className="sa-row-actions"><div className="bo-row-actions" role="group" aria-label={`Acciones de ${admin.email}`}>
                  {admin.is_active ? <Button rowAction key="deactivate" variant="text-danger" disabled={pending} onClick={() => select("deactivate", admin)}>Desactivar</Button> : <>
                    {university.is_active && <Button rowAction key="activate" variant="quiet" disabled={pending} onClick={() => select("activate", admin)}>Reactivar</Button>}
                    <Button rowAction key="remove" variant="text-danger" disabled={pending} onClick={() => select("remove", admin)}>Eliminar</Button>
                  </>}
                </div></td>
              </tr>)}</tbody>
            </table>}
        </>}
      </div>
      <p className="bo-note"><Icon name="lock" /> El estado corresponde a la cuenta completa. Una cuenta activa solo puede acceder si su universidad también está activa.</p>
      {operation && <ConfirmDialog key={`${operation.action}-${operation.admin.id}`} title={`¿${actions[operation.action].label}?`} confirmLabel={actions[operation.action].label}
        danger={actions[operation.action].danger} pending={pending} error={failure} onConfirm={confirm} onCancel={() => setOperation(null)}>
        <p className="sa-dialog-entity"><strong>{operation.admin.email}</strong><span>{university.name}</span></p>
        {operation.action === "deactivate" && <p>Se desactivará la cuenta completa, incluidos sus demás roles si los tiene. La persona perderá el acceso. Sus datos se conservarán y podrás reactivar la cuenta cuando la universidad esté activa.</p>}
        {operation.action === "activate" && <p>La cuenta volverá a estar activa y podrá acceder con sus roles actuales. La universidad debe permanecer activa para completar esta operación.</p>}
        {operation.action === "remove" && <p>Se eliminará permanentemente la cuenta. Esta acción no se puede deshacer. Solo se permite si está desactivada, no tiene otros roles ni relaciones que impidan eliminarla.</p>}
      </ConfirmDialog>}
    </section>
  );
}
