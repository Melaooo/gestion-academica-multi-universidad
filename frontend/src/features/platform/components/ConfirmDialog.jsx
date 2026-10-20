import { useEffect, useId, useLayoutEffect, useRef } from "react";

import { Button } from "../../../components/ui";
import { focusContent } from "./contentFocus";

// Diálogo de confirmación de las operaciones SuperAdmin (E1-05, E1-06, E1-08). Usa las clases
// del ConfirmDialog del sistema (sga-dialog) y agrega lo que esas operaciones necesitan: React
// decide cuándo termina la confirmación aunque el navegador emita close mientras la operación
// sigue pendiente, el foco queda atrapado en el diálogo, va al error cuando aparece y, al
// cerrar, vuelve al botón que lo abrió o al contenido si ese botón ya no existe.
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
      else focusContent();
    };
    // Solo al montar: el estado vigente se lee desde `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (error) errorMessage.current?.focus();
  }, [error]);

  // Tab y Shift+Tab recorren solo los controles del diálogo.
  function trapFocus(event) {
    if (event.key !== "Tab") return;
    event.preventDefault();
    const controls = [...dialog.current.querySelectorAll("button:not(:disabled), a[href], input:not(:disabled), [tabindex='0']")];
    if (controls.length === 0) {
      dialog.current.focus();
      return;
    }
    const index = controls.indexOf(document.activeElement);
    const step = event.shiftKey ? -1 : 1;
    const next = index === -1 ? (event.shiftKey ? controls.length - 1 : 0) : (index + step + controls.length) % controls.length;
    controls[next].focus();
  }

  return (
    <dialog
      ref={dialog}
      className="sga-dialog"
      tabIndex={-1}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      aria-busy={pending || undefined}
      onKeyDown={trapFocus}
    >
      <div className="sga-dialog__body">
        <h2 className="sga-dialog__title" id={titleId}>
          {title}
        </h2>
        <div id={descriptionId} className="sga-dialog__text sga-platform-stack">
          {children}
        </div>
        {error && (
          <div ref={errorMessage} tabIndex={-1}>
            <p className="sga-form-error" role="alert">
              {error}
            </p>
          </div>
        )}
        {pending && (
          <p className="sga-sr-only" role="status">
            Espera mientras se completa la operación.
          </p>
        )}
      </div>
      <div className="sga-dialog__actions">
        <Button variant={danger ? "danger" : "primary"} pending={pending} onClick={onConfirm}>
          {pending ? "Procesando…" : confirmLabel}
        </Button>
        <Button ref={cancelButton} variant="secondary" disabled={pending} onClick={cancel}>
          Cancelar
        </Button>
      </div>
    </dialog>
  );
}
