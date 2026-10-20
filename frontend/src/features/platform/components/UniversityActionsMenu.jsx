import { Button } from "../../../components/ui";

// Operaciones sobre la universidad en su ficha: una activa solo se puede desactivar; una
// desactivada se puede reactivar o eliminar. Cada botón abre la confirmación correspondiente.
export default function UniversityActionsMenu({ university, pending, onSelect }) {
  if (university.is_active) {
    return (
      <Button variant="danger" disabled={pending} onClick={() => onSelect("deactivate", university)}>
        Desactivar universidad
      </Button>
    );
  }
  return (
    <>
      <Button variant="secondary" icon="refresh" disabled={pending} onClick={() => onSelect("activate", university)}>
        Reactivar universidad
      </Button>
      <Button variant="danger" icon="trash" disabled={pending} onClick={() => onSelect("remove", university)}>
        Eliminar universidad
      </Button>
    </>
  );
}
