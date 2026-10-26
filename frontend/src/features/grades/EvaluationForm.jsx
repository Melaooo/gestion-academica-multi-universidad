import { useEffect, useRef, useState } from "react";

import { apiFetch } from "../../api/client";
import { Button, Card, Field, FormError, FormGrid, PageActions } from "../../components/ui";
import { useErrorFocus } from "../academics/focus";
import { fieldError } from "../academics/PeriodForm";

// Formulario de una evaluación: crearla (E6-01) o, con `evaluation`, editar su nombre y su
// fecha (E6-03). La ponderación no va aquí: se define para todas a la vez (E6-05). Se monta
// de nuevo (con `key`) al pasar de crear a editar, así parte de los valores de la evaluación.
// `focusOnMount` lleva el foco al nombre: al abrir la edición y tras crear otra.
// `onSaved(evaluation)` recibe la evaluación guardada.
export default function EvaluationForm({ url, evaluation, focusOnMount = false, onSaved, onCancel }) {
  const [name, setName] = useState(evaluation?.name ?? "");
  const [date, setDate] = useState(evaluation?.date ?? "");
  // Errores de la API: uno por campo o un detail (409 si la sección se desactivó).
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const { formRef, errorRef, focusError } = useErrorFocus();
  const nameRef = useRef(null);
  const editing = Boolean(evaluation);

  useEffect(() => {
    if (focusOnMount) nameRef.current?.focus();
  }, [focusOnMount]);

  async function handleSubmit(event) {
    event.preventDefault();
    setSending(true);
    setErrors({});
    try {
      // Al editar, una fecha vacía la borra; al crear, simplemente no se envía.
      const saved = editing
        ? await apiFetch(`${url}${evaluation.id}/`, { method: "PATCH", body: { name, date: date || null } })
        : await apiFetch(url, { method: "POST", body: date ? { name, date } : { name } });
      setSending(false);
      onSaved(saved);
    } catch (err) {
      const fallback = editing ? "No se pudo guardar la evaluación." : "No se pudo crear la evaluación.";
      setErrors(err.data && typeof err.data === "object" ? err.data : { detail: fallback });
      setSending(false);
      focusError();
    }
  }

  const general = [errors.detail, errors.non_field_errors?.join(" ")].filter(Boolean);

  return (
    <form ref={formRef} onSubmit={handleSubmit}>
      <Card
        title={editing ? `Editar «${evaluation.name}»` : "Nueva evaluación"}
        meta={editing ? "Cambia su nombre o su fecha." : "Por ejemplo, «Control 1» o «Examen». La fecha es opcional."}
      >
        <FormGrid>
          <Field
            ref={nameRef}
            name="name"
            label="Nombre"
            maxLength={120}
            required
            autoComplete="off"
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={fieldError(errors, "name")}
          />
          <Field
            name="date"
            label="Fecha (opcional)"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            error={fieldError(errors, "date")}
          />
        </FormGrid>
        {general.length > 0 && (
          <div ref={errorRef} tabIndex={-1} className="sga-grades-form-error">
            {general.map((message) => (
              <FormError key={message}>{message}</FormError>
            ))}
          </div>
        )}
        <PageActions>
          <Button type="submit" icon={editing ? undefined : "plus"} pending={sending}>
            {editing ? "Guardar cambios" : "Crear evaluación"}
          </Button>
          {editing && (
            <Button variant="secondary" onClick={onCancel} disabled={sending}>
              Cancelar
            </Button>
          )}
        </PageActions>
      </Card>
    </form>
  );
}
