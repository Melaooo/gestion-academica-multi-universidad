import { useCallback, useState } from "react";

import { ConfirmDialog } from "../../components/ui";

// Confirmación con el diálogo del sistema (ConfirmDialog) en vez de window.confirm.
// `ask({ title, description, confirmLabel, tone, onConfirm })` abre el diálogo; al confirmar se
// cierra y corre `onConfirm`, que muestra su propio error si la acción falla. Devuelve
// [diálogo, ask]: el diálogo va en cualquier lugar de la pantalla.
export default function useConfirmation() {
  const [request, setRequest] = useState(null);
  const ask = useCallback((options) => setRequest(options), []);

  const dialog = (
    <ConfirmDialog
      open={request !== null}
      title={request?.title}
      description={request?.description}
      confirmLabel={request?.confirmLabel}
      tone={request?.tone ?? "danger"}
      onConfirm={() => {
        const { onConfirm } = request;
        setRequest(null);
        onConfirm();
      }}
      onCancel={() => setRequest(null)}
    />
  );

  return [dialog, ask];
}
