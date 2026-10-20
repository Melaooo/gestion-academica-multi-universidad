import { useId, useLayoutEffect, useRef } from "react";

import Button from "./Button";

// Diálogo de confirmación modal (<dialog> nativo). Nombra el objeto que afecta en `title` o
// `description`. `tone: danger` pinta el botón de confirmar en rojo claro y pone el foco inicial
// en «Cancelar», para que Enter no destruya nada por accidente. Al cerrarse (o desmontarse
// abierto), el foco vuelve al elemento que lo abrió. Escape cierra (onCancel), salvo mientras `pending`.
export default function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  tone = "primary",
  pending = false,
  error,
  onConfirm,
  onCancel,
  children,
}) {
  const ref = useRef(null);
  const confirmRef = useRef(null);
  const cancelRef = useRef(null);
  const titleId = useId();

  // useLayoutEffect: la limpieza corre antes de que el diálogo salga del DOM, así el foco vuelve
  // al disparador sin pasar por <body>.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const dialog = ref.current;
    // El disparador se captura antes de mover el foco al diálogo.
    const opener = document.activeElement;
    if (dialog && !dialog.open) dialog.showModal?.();
    (tone === "danger" ? cancelRef : confirmRef).current?.focus?.();
    return () => {
      // jsdom no implementa close(); en el navegador siempre existe.
      if (dialog?.open) dialog.close?.();
      if (opener && document.contains(opener)) opener.focus?.();
    };
    // `tone` no cambia mientras el diálogo está abierto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      className="sga-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
    >
      <div className="sga-dialog__body">
        <h2 className="sga-dialog__title" id={titleId}>
          {title}
        </h2>
        {description && <p className="sga-dialog__text">{description}</p>}
        {children}
        {error && (
          <p className="sga-form-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="sga-dialog__actions">
        <Button ref={confirmRef} variant={tone === "danger" ? "danger" : "primary"} pending={pending} onClick={onConfirm}>
          {confirmLabel}
        </Button>
        <Button ref={cancelRef} variant="secondary" onClick={onCancel} disabled={pending}>
          {cancelLabel}
        </Button>
      </div>
    </dialog>
  );
}
