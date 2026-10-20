import { useEffect, useRef, useState } from "react";

import { Button, ConfirmDialog, PageActions, TextArea } from "../../components/ui";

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

// Botones del Figma (J2 · 03 Syllabus por aprobar): «Aprobar …» primario y «Rechazar con
// observaciones» secundario. Aprobar se confirma en un diálogo; rechazar abre el campo de
// observaciones (el motivo) en la misma tarjeta. `review` es lo que devuelve useReview;
// `approveLabel` es el botón, `approveTitle` la pregunta del diálogo (nombra la propuesta) y
// `approveText` explica qué pasa al aprobar.
export default function ReviewActions({ review, approveLabel, approveTitle, approveText, onApprove, onReject }) {
  const { action, setAction, reason, setReason, errors, sending } = review;
  const reasonField = useRef(null);
  const rejectButton = useRef(null);
  // Al cancelar el rechazo, el foco vuelve al botón que abrió el campo.
  const returnFocus = useRef(false);

  // Al abrir el campo del motivo, el foco va a él; al cancelar, vuelve a «Rechazar con observaciones».
  useEffect(() => {
    if (action === "reject") {
      reasonField.current?.focus();
    } else if (action === null && returnFocus.current) {
      returnFocus.current = false;
      rejectButton.current?.focus();
    }
  }, [action]);

  // Si el rechazo no pasa la validación (falta el motivo), el foco vuelve al campo.
  useEffect(() => {
    if (errors.reason) reasonField.current?.focus();
  }, [errors.reason]);

  if (action === "reject") {
    return (
      <form
        className="sga-syllabus-stack"
        onSubmit={(event) => {
          event.preventDefault();
          onReject();
        }}
        noValidate
      >
        <TextArea
          ref={reasonField}
          label="Motivo del rechazo"
          id="reason"
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          hint="Obligatorio. Indica qué debe corregir el profesor."
          error={errors.reason?.join(" ")}
        />
        <PageActions>
          <Button type="submit" pending={sending}>
            Rechazar propuesta
          </Button>
          <Button
            variant="secondary"
            disabled={sending}
            onClick={() => {
              returnFocus.current = true;
              setAction(null);
            }}
          >
            Cancelar
          </Button>
        </PageActions>
      </form>
    );
  }

  return (
    <>
      <PageActions>
        <Button onClick={() => setAction("approve")}>{approveLabel}</Button>
        <Button ref={rejectButton} variant="secondary" onClick={() => setAction("reject")}>
          Rechazar con observaciones
        </Button>
      </PageActions>
      <ConfirmDialog
        open={action === "approve"}
        title={approveTitle}
        description={approveText}
        confirmLabel="Sí, aprobar"
        pending={sending}
        error={errors.detail}
        onConfirm={onApprove}
        onCancel={() => setAction(null)}
      />
    </>
  );
}
