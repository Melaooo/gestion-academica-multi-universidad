import { useRef, useState } from "react";
import { useLocation } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Avatar, Button, Card, DataTable, EmptyState, ErrorBlock, LoadingRows, Notice, StatusChip } from "../../components/ui";
import { adminError } from "./components/adminErrors";
import ConfirmDialog from "./components/ConfirmDialog";
import { DIRECTORIO_LIST } from "./components/DirectorioForm";
import useSuperadminApi from "./hooks/useSuperadminApi";
import useUniversityResource from "./hooks/useUniversityResource";
import "./platform.css";

const URL = "/api/accounts/directorio/";

const actions = {
  deactivate: { label: "Desactivar cuenta", result: "desactivada", danger: true },
  activate: { label: "Reactivar cuenta", result: "reactivada" },
};

const universityNames = (account) =>
  account.universities.map((university) => (university.is_active ? university.name : `${university.name} (desactivada)`)).join(", ");

// Cuentas del Directorio que administra el SuperAdmin: su estado y sus universidades, con las
// acciones de registrar, editar las universidades, desactivar y reactivar.
export default function DirectorioPage() {
  usePageTitle("Directorio", [{ label: "Inicio", to: "/superadmin" }, { label: "Directorio" }]);
  const location = useLocation();
  const { request, isActive } = useSuperadminApi();
  const { data: accounts, error, retry, setData } = useUniversityResource(URL);
  const [operation, setOperation] = useState(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState(null);
  const [notice, setNotice] = useState(location.state?.message ?? null);
  const inFlight = useRef(false);

  function select(action, account) {
    if (inFlight.current) return;
    setNotice(null);
    setFailure(null);
    setOperation({ action, account });
  }

  async function confirm() {
    if (inFlight.current || !operation) return;
    inFlight.current = true;
    setPending(true);
    setFailure(null);
    const { action, account } = operation;
    try {
      const updated = await request(`${URL}${account.id}/${action}/`, { method: "POST" });
      setData((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setNotice(`${account.email}: cuenta ${actions[action].result} correctamente.`);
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
      label: "Correo",
      render: (account) => (
        <span className="sga-table__cell-main">
          <Avatar name={account.email} size="sm" />
          {account.email}
        </span>
      ),
    },
    { key: "universities", label: "Universidades", render: universityNames },
    {
      key: "status",
      label: "Estado de la cuenta",
      render: (account) => (
        <StatusChip tone={account.is_active ? "success" : "neutral"}>{account.is_active ? "Activa" : "Desactivada"}</StatusChip>
      ),
    },
    {
      key: "actions",
      label: "Acciones",
      align: "right",
      render: (account) => (
        <div className="sga-table__actions" role="group" aria-label={`Acciones de ${account.email}`}>
          <Button variant="ghost" to={`${DIRECTORIO_LIST}/${account.id}/editar`}>
            Editar
          </Button>
          {account.is_active ? (
            <Button key="deactivate" variant="ghost" disabled={pending} onClick={() => select("deactivate", account)}>
              Desactivar
            </Button>
          ) : (
            <Button key="activate" variant="ghost" disabled={pending} onClick={() => select("activate", account)}>
              Reactivar
            </Button>
          )}
        </div>
      ),
    },
  ];

  let content;
  if (error) {
    content = <ErrorBlock message={adminError(error, "No se pudieron cargar las cuentas del Directorio.")} onRetry={retry} />;
  } else if (!accounts) {
    content = <LoadingRows rows={2} columns={4} label="Cargando cuentas…" />;
  } else if (accounts.length === 0) {
    content = (
      <EmptyState title="No hay cuentas del Directorio">
        Registra una para que alguien consulte los indicadores consolidados de una o más universidades.
      </EmptyState>
    );
  } else {
    content = <DataTable columns={columns} rows={accounts} caption="Cuentas del Directorio" />;
  }

  return (
    <div className="sga-page">
      {notice && <Notice tone="success">{notice}</Notice>}
      <Card
        title="Cuentas del Directorio"
        meta={accounts && <span role="status">{accounts.length} {accounts.length === 1 ? "cuenta registrada" : "cuentas registradas"}</span>}
        actions={
          <Button icon="plus" to={`${DIRECTORIO_LIST}/nuevo`}>
            Nuevo Directorio
          </Button>
        }
        flush={Boolean(accounts?.length)}
      >
        {content}
      </Card>
      <p className="sga-meta">
        El Directorio entra por su propio inicio de sesión y solo consulta los indicadores de sus universidades. Una cuenta desactivada pierde el
        acceso en su siguiente solicitud.
      </p>
      {operation && (
        <ConfirmDialog
          key={`${operation.action}-${operation.account.id}`}
          title={`¿${actions[operation.action].label}?`}
          confirmLabel={actions[operation.action].label}
          danger={actions[operation.action].danger}
          pending={pending}
          error={failure}
          onConfirm={confirm}
          onCancel={() => setOperation(null)}
        >
          <p>
            <strong>{operation.account.email}</strong> · {universityNames(operation.account)}
          </p>
          {operation.action === "deactivate" ? (
            <p>La persona perderá el acceso. Sus universidades se conservarán y podrás reactivar la cuenta cuando quieras.</p>
          ) : (
            <p>La cuenta volverá a estar activa y podrá consultar los indicadores de sus universidades.</p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
