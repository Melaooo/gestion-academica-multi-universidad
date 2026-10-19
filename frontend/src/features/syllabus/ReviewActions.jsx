import { useState } from "react";

import { FieldError } from "../academics/PeriodForm";
import ConfirmBox from "./ConfirmBox";

// Estado de la revisión de una propuesta (syllabus o cronograma) por el Admin de Carrera
// (E3-08 y E3-09). `run(request, success)` llama a la API y, si sale bien, entrega la
// propuesta resuelta a `onResolved`; con un 409 (ya no está en revisión) llama a `onConflict`.
export function useReview({ onResolved, onConflict }) {
  // Qué se está confirmando: null, "approve" o "reject" (este último muestra el motivo).
  const [action, setAction] = useState(null);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [sending, setSending] = useState(false);

  async function run(request, success) {
    setSending(true);
    setErrors({});
    setMessage(null);
    try {
      const resolved = await request();
      setMessage(success);
      setAction(null);
      setReason("");
      onResolved(resolved);
    } catch (err) {
      setErrors(err.data ?? { detail: "No se pudo completar la acción." });
      if (err.status === 409) {
        setAction(null);
        onConflict();
      }
    }
    setSending(false);
  }

  // El motivo es obligatorio (E3-09); se avisa sin esperar a la API.
  function reject(request, success) {
    if (!reason.trim()) {
      // El mismo texto que responde la API (400 en reason).
      setErrors({ reason: ["El motivo de rechazo es obligatorio."] });
      return;
    }
    run(() => request(reason.trim()), success);
  }

  function reset() {
    setAction(null);
    setReason("");
    setErrors({});
  }

  return { action, setAction, reason, setReason, errors, message, setMessage, sending, run, reject, reset };
}

// Botones del Figma (J2 · 03 Syllabus por aprobar), con confirmación en la página.
// `review` es lo que devuelve useReview; `approveText` explica qué pasa al aprobar.
export default function ReviewActions({ review, approveText, onApprove, onReject }) {
  const { action, setAction, reason, setReason, errors, sending } = review;

  if (action === "approve") {
    return (
      <ConfirmBox
        id="syl-approve-text"
        text={approveText}
        confirmLabel="Sí, aprobar"
        onConfirm={onApprove}
        onCancel={() => setAction(null)}
        disabled={sending}
      />
    );
  }
  if (action === "reject") {
    return (
      <form
        className="syl-confirm"
        onSubmit={(event) => {
          event.preventDefault();
          onReject();
        }}
        noValidate
      >
        <div className="org-field">
          <label htmlFor="reason">Motivo del rechazo</label>
          <textarea
            className="org-input"
            id="reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Indica qué debe corregir el profesor."
          />
        </div>
        <FieldError messages={errors.reason} />
        <div className="org-actions">
          <button className="org-btn-primary" type="submit" disabled={sending}>
            Rechazar propuesta
          </button>
          <button className="org-btn-secondary" type="button" disabled={sending} onClick={() => setAction(null)}>
            Cancelar
          </button>
        </div>
      </form>
    );
  }
  return (
    <div className="org-actions">
      <button className="org-btn-primary" type="button" onClick={() => setAction("approve")}>
        Aprobar propuesta
      </button>
      <button className="org-btn-secondary" type="button" onClick={() => setAction("reject")}>
        Rechazar con observaciones
      </button>
    </div>
  );
}
