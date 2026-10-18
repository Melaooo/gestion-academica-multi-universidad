import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { Alert, Button, Icon } from "./ui";

// E1-05/E1-06/E1-08: React decide cuándo termina la confirmación, incluso si el
// navegador emite close mientras la operación sigue pendiente.
export default function ConfirmDialog({ title, children, confirmLabel, onConfirm, onCancel, pending, error, danger = false }) {
  const dialog = useRef(null);
  const cancelButton = useRef(null);
  const errorMessage = useRef(null);
  const latest = useRef({ pending, error, onCancel });
  const cancelRequested = useRef(false);
  const titleId = useId();
  const descriptionId = useId();
  useLayoutEffect(() => { latest.current = { pending, error, onCancel }; });

  function cancel() {
    if (latest.current.pending || cancelRequested.current) return;
    cancelRequested.current = true;
    latest.current.onCancel();
  }

  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    let mounted = true;
    cancelRequested.current = false;
    function focusInside() {
      if (latest.current.pending) element.focus();
      else (errorMessage.current ?? cancelButton.current)?.focus();
    }
    function handleCancel(event) {
      event.preventDefault();
      cancel();
    }
    function handleClose() {
      // close puede llegar encolado desde el cleanup de StrictMode.
      if (!mounted || element.open || cancelRequested.current) return;
      if (latest.current.pending || latest.current.error) {
        element.showModal();
        focusInside();
      } else cancel();
    }
    element.addEventListener("cancel", handleCancel);
    element.addEventListener("close", handleClose);
    if (!element.open) element.showModal();
    focusInside();
    return () => {
      mounted = false;
      element.removeEventListener("cancel", handleCancel);
      element.removeEventListener("close", handleClose);
      element.close();
      if (trigger?.isConnected && !trigger.disabled && trigger !== document.body) trigger.focus();
      else document.getElementById("sa-content")?.focus();
    };
  }, []);

  useEffect(() => {
    if (error) errorMessage.current?.focus();
  }, [error]);

  return (
    <dialog ref={dialog} className="sa-dialog bo-dialog" tabIndex={-1}
      aria-labelledby={titleId} aria-describedby={descriptionId} aria-busy={pending || undefined}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = [...dialog.current.querySelectorAll("button:not(:disabled), a[href], input:not(:disabled), [tabindex='0']")];
        const first = controls[0];
        const last = controls.at(-1);
        if (!first) { event.preventDefault(); dialog.current.focus(); }
        else if (event.shiftKey && (document.activeElement === first || !controls.includes(document.activeElement))) {
          event.preventDefault(); last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !controls.includes(document.activeElement))) {
          event.preventDefault(); first.focus();
        }
      }}>
      <p className="bo-sr-only">Confirmar operación</p>
      {danger && <span className={`bo-dialog__icon bo-dialog__icon--${confirmLabel.startsWith("Eliminar") ? "danger" : "warning"}`}><Icon name={confirmLabel.startsWith("Eliminar") ? "trash" : "warning"} /></span>}
      <h2 className="bo-dialog__title" id={titleId}>{title}</h2>
      <div id={descriptionId} className="sa-dialog-description bo-dialog__body">{children}</div>
      {error && <div className="bo-dialog__error" ref={errorMessage} tabIndex={-1}><Alert>{error}</Alert></div>}
      <div className="bo-dialog__actions">
        <button ref={cancelButton} type="button" className="sa-button sa-button--quiet bo-btn bo-btn--soft" disabled={pending} onClick={cancel}>Cancelar</button>
        <Button variant={danger ? "danger" : "primary"} pending={pending} onClick={onConfirm}>
          {pending ? "Procesando…" : confirmLabel}
        </Button>
      </div>
      {pending && <p className="sa-field-hint" role="status">Espera mientras se completa la operación.</p>}
    </dialog>
  );
}
