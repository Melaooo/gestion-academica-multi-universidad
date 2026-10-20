import { useRef, useState } from "react";

import { Avatar, Button, Card, DataTable, EmptyState, ErrorBlock, LoadingRows, Notice, StatusChip } from "../../../components/ui";
import useSuperadminApi from "../hooks/useSuperadminApi";
import { adminError } from "./adminErrors";
import ConfirmDialog from "./ConfirmDialog";

const actions = {
  deactivate: { label: "Desactivar cuenta", result: "desactivada", danger: true },
  activate: { label: "Reactivar cuenta", result: "reactivada" },
  remove: { label: "Eliminar cuenta", result: "eliminada", danger: true },
};

// Administradores de una universidad (E1-06 a E1-08). `resource` es el resultado de
// useUniversityResource sobre /admins/: la ficha lo consulta para mostrar también la cantidad.
export default function AdminDirectory({ university, resource }) {
  const { request, isActive } = useSuperadminApi();
  const url = `/api/institutions/universities/${university.id}/admins/`;
  const { data: admins, error, retry, setData } = resource;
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
        setData((current) => current.map((item) => (item.id === updated.id ? updated : item)));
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

  const columns = [
    {
      key: "email",
      label: "Correo institucional",
      render: (admin) => (
        <span className="sga-table__cell-main">
          <Avatar name={admin.email} size="sm" />
          {admin.email}
        </span>
      ),
    },
    {
      key: "status",
      label: "Estado de la cuenta",
      render: (admin) => <StatusChip tone={admin.is_active ? "success" : "neutral"}>{admin.is_active ? "Activa" : "Desactivada"}</StatusChip>,
    },
    {
      key: "actions",
      label: "Acciones",
      align: "right",
      render: (admin) => (
        <div className="sga-table__actions" role="group" aria-label={`Acciones de ${admin.email}`}>
          {admin.is_active ? (
            <Button key="deactivate" variant="ghost" disabled={pending} onClick={() => select("deactivate", admin)}>
              Desactivar
            </Button>
          ) : (
            <>
              {university.is_active && (
                <Button key="activate" variant="ghost" disabled={pending} onClick={() => select("activate", admin)}>
                  Reactivar
                </Button>
              )}
              <Button key="remove" variant="ghost" disabled={pending} onClick={() => select("remove", admin)}>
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
    content = <ErrorBlock message={adminError(error, "No se pudieron cargar los administradores.")} onRetry={retry} />;
  } else if (!admins) {
    content = <LoadingRows rows={2} columns={3} label="Cargando administradores…" />;
  } else if (admins.length === 0) {
    content = (
      <EmptyState title="No hay administradores registrados">
        {university.is_active
          ? "Registra una cuenta para que esta universidad pueda comenzar su administración institucional."
          : "Reactiva la universidad antes de registrar su primer administrador."}
      </EmptyState>
    );
  } else {
    content = <DataTable columns={columns} rows={admins} caption={`Administradores de ${university.name}`} />;
  }

  return (
    <>
      {notice && <Notice tone="success">{notice}</Notice>}
      <Card
        title="Administradores"
        meta={admins && <span role="status">{admins.length} {admins.length === 1 ? "cuenta registrada" : "cuentas registradas"}</span>}
        actions={
          university.is_active && (
            <Button icon="plus" to={`/superadmin/universidades/${university.id}/administradores/nuevo`}>
              Registrar administrador
            </Button>
          )
        }
        flush={Boolean(admins?.length)}
      >
        {content}
      </Card>
      <p className="sga-meta">
        El estado corresponde a la cuenta completa. Una cuenta activa solo puede acceder si su universidad también está activa.
      </p>
      {operation && (
        <ConfirmDialog
          key={`${operation.action}-${operation.admin.id}`}
          title={`¿${actions[operation.action].label}?`}
          confirmLabel={actions[operation.action].label}
          danger={actions[operation.action].danger}
          pending={pending}
          error={failure}
          onConfirm={confirm}
          onCancel={() => setOperation(null)}
        >
          <p>
            <strong>{operation.admin.email}</strong> · {university.name}
          </p>
          {operation.action === "deactivate" && (
            <p>
              Se desactivará la cuenta completa, incluidos sus demás roles si los tiene. La persona perderá el acceso. Sus datos se conservarán y
              podrás reactivar la cuenta cuando la universidad esté activa.
            </p>
          )}
          {operation.action === "activate" && (
            <p>La cuenta volverá a estar activa y podrá acceder con sus roles actuales. La universidad debe permanecer activa para completar esta operación.</p>
          )}
          {operation.action === "remove" && (
            <p>
              Se eliminará permanentemente la cuenta. Esta acción no se puede deshacer. Solo se permite si está desactivada, no tiene otros roles ni
              relaciones que impidan eliminarla.
            </p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
