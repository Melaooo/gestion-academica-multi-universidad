import { useEffect, useRef, useState } from "react";

import { Button, Card, Field, FormError, FormGrid, PageActions, TextArea } from "../../components/ui";
import { useErrorFocus } from "../academics/focus";
import { fieldError } from "../academics/PeriodForm";
import { apiMessages } from "../grades/format";
import { formatGrade, parseGrade, scaleMessage } from "../grades/gradeEntry";
import { requestException } from "./api";
import { gradeLabel } from "./format";

const PROPOSED_REQUIRED = "La nota propuesta es obligatoria.";
// Estos dos son los mismos mensajes de la API: el profesor lee lo mismo antes y después de enviar.
const SAME_VALUE = "La nota propuesta debe ser distinta de la nota actual.";
const JUSTIFICATION_REQUIRED = "La justificación es obligatoria.";
const SEND_FAILED = "No se pudo enviar la solicitud.";

// Formulario para pedir una excepción para una nota oficial (E7-06): la nota propuesta, dentro de
// la escala y distinta de la actual, y la justificación, las dos obligatorias. Se revisan antes de
// enviar; la API las vuelve a revisar y sus errores se muestran en el mismo campo.
// `onSaved(solicitud)` recibe la solicitud creada. `onConflict(mensaje)` recibe el aviso de la API
// cuando la nota ya no admite la solicitud (409) o la sección ya no es del profesor (404).
export default function ExceptionRequestForm({ sectionId, grade, scale, onSaved, onConflict, onCancel }) {
  const [proposed, setProposed] = useState("");
  const [justification, setJustification] = useState("");
  // Errores como los manda la API: { campo: [mensajes] }, o un detail general.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const { formRef, errorRef, focusError } = useErrorFocus();
  const proposedRef = useRef(null);

  useEffect(() => {
    proposedRef.current?.focus();
  }, []);

  // Los errores de lo escrito, con las claves de la API, y la nota propuesta en décimas.
  function check() {
    const found = {};
    const value = parseGrade(proposed, scale);
    if (value === null) found.proposed_value = [PROPOSED_REQUIRED];
    else if (Number.isNaN(value)) found.proposed_value = [scaleMessage(scale)];
    else if (value === parseGrade(grade.value, scale)) found.proposed_value = [SAME_VALUE];
    if (!justification.trim()) found.justification = [JUSTIFICATION_REQUIRED];
    return { found, value };
  }

  async function handleSubmit(event) {
    event.preventDefault();
    const { found, value } = check();
    setErrors(found);
    if (Object.keys(found).length > 0) {
      focusError();
      return;
    }
    setSending(true);
    try {
      const saved = await requestException(sectionId, {
        grade: grade.id,
        proposed_value: value / 10,
        justification: justification.trim(),
      });
      setSending(false);
      onSaved(saved);
    } catch (err) {
      setSending(false);
      if (err.status === 409 || err.status === 404) {
        onConflict(err.data?.detail ?? SEND_FAILED);
        return;
      }
      setErrors(err.status === 400 && err.data && typeof err.data === "object" ? err.data : { detail: SEND_FAILED });
      focusError();
    }
  }

  // `grade` (la nota ya no es de un alumno inscrito) no tiene campo: va con los errores generales.
  const general = [...apiMessages(errors.grade), ...apiMessages(errors.detail), ...apiMessages(errors.non_field_errors)];

  return (
    <form ref={formRef} onSubmit={handleSubmit}>
      <Card
        title={`Pedir una excepción para la nota de ${gradeLabel(grade)}`}
        meta={`Nota oficial: ${formatGrade(grade.value)}. No cambia mientras la solicitud esté pendiente.`}
      >
        <FormGrid>
          <Field
            ref={proposedRef}
            name="proposed_value"
            label="Nota propuesta"
            inputMode="decimal"
            autoComplete="off"
            hint={`Entre ${formatGrade(scale.min)} y ${formatGrade(scale.max)}, con un decimal.`}
            value={proposed}
            onChange={(event) => setProposed(event.target.value)}
            error={fieldError(errors, "proposed_value")}
          />
          <TextArea
            name="justification"
            label="Justificación"
            rows={4}
            className="sga-field--span"
            hint="Explica por qué hay que cambiar la nota. La revisa el Admin de Facultad."
            value={justification}
            onChange={(event) => setJustification(event.target.value)}
            error={fieldError(errors, "justification")}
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
            Enviar solicitud
          </Button>
          <Button variant="secondary" onClick={onCancel} disabled={sending}>
            Cancelar
          </Button>
        </PageActions>
      </Card>
    </form>
  );
}
