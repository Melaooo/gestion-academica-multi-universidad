import { useEffect } from "react";
import { useBlocker } from "react-router-dom";

import { ConfirmDialog } from "../../components/ui";

// Avisa antes de perder cambios sin guardar: mientras `dirty`, bloquea la navegación dentro de
// la app (useBlocker) y pide confirmación al cerrar o recargar la pestaña (beforeunload).
// Devuelve el blocker, para pasarlo a UnsavedChangesDialog.
export function useUnsavedChanges(dirty) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  );

  useEffect(() => {
    if (!dirty) return undefined;
    function handleBeforeUnload(event) {
      event.preventDefault();
      // Algunos navegadores todavía piden returnValue para mostrar su aviso.
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [dirty]);

  return blocker;
}

// Diálogo «Salir sin guardar» de una navegación bloqueada por useUnsavedChanges.
export function UnsavedChangesDialog({ blocker }) {
  return (
    <ConfirmDialog
      open={blocker.state === "blocked"}
      title="¿Salir sin guardar?"
      description="Tienes cambios sin guardar. Si sales ahora, se perderán."
      confirmLabel="Salir sin guardar"
      cancelLabel="Seguir editando"
      tone="danger"
      onConfirm={() => blocker.proceed?.()}
      onCancel={() => blocker.reset?.()}
    />
  );
}
