import { ACTIONS } from "../hooks/useUniversityOperations";
import ConfirmDialog from "./ConfirmDialog";

// Confirmación de desactivar, reactivar o eliminar una universidad. Nombra la universidad afectada.
export default function UniversityOperationDialog({ operation, pending, actionError, cancelOperation, confirmOperation }) {
  if (!operation) return null;
  const action = ACTIONS[operation.action];
  return (
    <ConfirmDialog
      key={`${operation.action}-${operation.university.id}`}
      title={`¿${action.label}?`}
      confirmLabel={action.label}
      danger={action.danger}
      pending={pending}
      error={actionError}
      onCancel={cancelOperation}
      onConfirm={confirmOperation}
    >
      <p>
        <strong>{operation.university.name}</strong> · {operation.university.domain}
      </p>
      {operation.action === "deactivate" && (
        <p>Sus usuarios perderán el acceso, incluso si tienen una sesión abierta. Los datos se conservarán y podrás reactivar la universidad más adelante.</p>
      )}
      {operation.action === "activate" && (
        <p>Los usuarios con cuentas activas podrán volver a acceder. La reactivación requiere que ninguna otra universidad activa tenga el mismo nombre.</p>
      )}
      {operation.action === "remove" && (
        <p>Se eliminará permanentemente la universidad. Esta acción no se puede deshacer y solo está permitida si no tiene usuarios ni otra información asociada.</p>
      )}
    </ConfirmDialog>
  );
}
