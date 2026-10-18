import ConfirmDialog from "./ConfirmDialog";
import { ACTIONS } from "../hooks/useUniversityOperations";

export default function UniversityOperationDialog({ operation, pending, actionError, cancelOperation, confirmOperation }) {
  if (!operation) return null;
  return (
    <ConfirmDialog key={`${operation.action}-${operation.university.id}`} title={`¿${ACTIONS[operation.action].label}?`} confirmLabel={ACTIONS[operation.action].label}
      danger={ACTIONS[operation.action].danger} pending={pending} error={actionError}
      onCancel={cancelOperation} onConfirm={confirmOperation}>
      {operation.action === "deactivate" && <p>Sus usuarios perderán el acceso, incluso si tienen una sesión abierta. Los datos se conservarán y podrás reactivar la universidad más adelante.</p>}
      {operation.action === "activate" && <p>Los usuarios con cuentas activas podrán volver a acceder. La reactivación requiere que ninguna otra universidad activa tenga el mismo nombre.</p>}
      {operation.action === "remove" && <p>Se eliminará permanentemente la universidad. Esta acción no se puede deshacer y solo está permitida si no tiene usuarios ni otra información asociada.</p>}
      <p className="sa-dialog-entity"><strong>{operation.university.name}</strong><span>{operation.university.domain}</span></p>
    </ConfirmDialog>
  );
}
