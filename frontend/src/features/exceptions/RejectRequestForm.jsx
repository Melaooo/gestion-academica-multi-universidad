import { useEffect, useRef, useState } from "react";

import { Button, Card, FormError, FormGrid, PageActions, TextArea } from "../../components/ui";
import { useErrorFocus } from "../academics/focus";
import { fieldError } from "../academics/PeriodForm";
import { apiMessages } from "../grades/format";
import { formatGrade } from "../grades/gradeEntry";
import { rejectFacultyRequest } from "./api";
import { gradeLabel } from "./format";

// El mismo mensaje de la API: el Admin de Facultad lee lo mismo antes y después de enviar.
const REASON_REQUIRED = "El motivo de rechazo es obligatorio.";
const REJECT_FAILED = "No se pudo rechazar la solicitud.";

// Formulario para rechazar una solicitud de excepción pendiente (E7-10), con el motivo, que es
// obligatorio y lo ve el profesor en su sección. Se revisa antes de enviar; la API lo vuelve a
// revisar y su error se muestra en el mismo campo. `onRejected(solicitud)` recibe la solicitud ya
// rechazada. `onConflict(mensaje)` recibe el aviso de la API cuando la solicitud ya no se puede
// rechazar: ya fue resuelta o su sección está desactivada (409), o ya no es de la facultad (404).
export default function RejectRequestForm({ request, onRejected, onConflict, onCancel }) {
  const [reason, setReason] = useState("");
  // Errores como los manda la API: { reason: [mensajes] }, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const { formRef, errorRef, focusError } = useErrorFocus();
  const reasonRef = useRef(null);

  useEffect(() => {
    reasonRef.current?.focus();
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!reason.trim()) {
      setErrors({ reason: [REASON_REQUIRED] });
      focusError();
      return;
    }
    setErrors({});
    setSending(true);
    try {
      const rejected = await rejectFacultyRequest(request.id, reason.trim());
      setSending(false);
      onRejected(rejected);
    } catch (err) {
      setSending(false);
      if (err.status === 409 || err.status === 404) {
        onConflict(err.data?.detail ?? REJECT_FAILED);
        return;
      }
      // Con un 403 (la facultad se desactivó) se muestra el aviso de la API.
      setErrors(
        err.status === 400 && err.data && typeof err.data === "object"
          ? err.data
          : { detail: err.data?.detail ?? REJECT_FAILED },
      );
      focusError();
    }
  }

  const { section } = request;
  const general = [...apiMessages(errors.detail), ...apiMessages(errors.non_field_errors)];

  return (
    <form ref={formRef} onSubmit={handleSubmit}>
      <Card
        title={`Rechazar la solicitud para la nota de ${gradeLabel(request.grade)}`}
        meta={`${section.course.code} · sección ${section.number} · pide cambiar la nota de ${formatGrade(
          request.previous_value,
        )} a ${formatGrade(request.proposed_value)}. Al rechazarla, la nota oficial no cambia.`}
      >
        <FormGrid>
          <TextArea
            ref={reasonRef}
            name="reason"
            label="Motivo del rechazo"
            rows={4}
            className="sga-field--span"
            hint="Obligatorio. Lo ve el profesor que pidió la excepción."
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            error={fieldError(errors, "reason")}
          />
        </FormGrid>
        {general.length > 0 && (
          <div ref={errorRef} tabIndex={-1} className="sga-exceptions-form-error">
            {general.map((message) => (
              <FormError key={message}>{message}</FormError>
            ))}
          </div>
        )}
        <PageActions>
          <Button type="submit" pending={sending}>
            Rechazar solicitud
          </Button>
          <Button variant="secondary" onClick={onCancel} disabled={sending}>
            Cancelar
          </Button>
        </PageActions>
      </Card>
    </form>
  );
}
