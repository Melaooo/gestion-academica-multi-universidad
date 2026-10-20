import { Button, Card, Field, FormError, FormGrid, PageActions, Select } from "../../components/ui";

import "./academics.css";

// Semestres que acepta la API (AcademicPeriod.Term). El verano queda pendiente del cliente.
const TERMS = [
  { value: "10", label: "Primer semestre" },
  { value: "20", label: "Segundo semestre" },
];

// Errores de un campo, como los devuelve la API: { campo: ["mensaje", ...] }. Lo usan también
// los formularios del syllabus, que no tienen el campo dentro de un Field.
export function FieldError({ messages }) {
  return messages ? (
    <p className="sga-field__error" role="alert">
      {messages.join(" ")}
    </p>
  ) : null;
}

// Los mensajes de un campo como texto, para el `error` de Field y Select.
export function fieldError(errors, name) {
  return errors[name]?.join(" ");
}

// Lee los campos del formulario como los espera la API.
export function periodBody(form) {
  return {
    year: Number(form.get("year")),
    term: form.get("term"),
    start_date: form.get("start_date"),
    grades_deadline: form.get("grades_deadline"),
    end_date: form.get("end_date"),
  };
}

// Formulario de un período académico, común a crear (E2-01) y editar (E2-03), con el patrón
// «formulario» del Figma (J1-03): tarjeta «Datos del período» en dos columnas y el par de botones.
// `period` trae los valores iniciales al editar; `children` va antes de los campos
// (el selector de universidad del SuperAdmin al crear). Los errores generales del envío
// (`detail` y `non_field_errors`, como el período repetido) van junto a las acciones; con
// `formRef` y `errorRef` (de useErrorFocus) la página les lleva el foco si el envío falla.
export default function PeriodForm({
  period,
  errors,
  sending,
  disabled = false,
  submitLabel,
  onSubmit,
  formRef,
  errorRef,
  children,
}) {
  const general = [errors.detail, errors.non_field_errors?.join(" ")].filter(Boolean);
  return (
    <form ref={formRef} onSubmit={onSubmit}>
      <Card title={`Datos del período${period ? ` · ${period.university.name}` : ""}`}>
        <FormGrid>
          {children}
          <Field
            id="year"
            name="year"
            label="Año"
            type="number"
            min="2000"
            max="2100"
            defaultValue={period?.year ?? new Date().getFullYear()}
            required
            error={fieldError(errors, "year")}
          />
          <Select
            id="term"
            name="term"
            label="Semestre"
            required
            defaultValue={period?.term ?? ""}
            error={fieldError(errors, "term")}
          >
            {!period && (
              <option value="" disabled>
                Selecciona un semestre
              </option>
            )}
            {TERMS.map((term) => (
              <option key={term.value} value={term.value}>
                {term.label}
              </option>
            ))}
          </Select>
          <Field
            id="start_date"
            name="start_date"
            label="Fecha de inicio"
            type="date"
            defaultValue={period?.start_date}
            required
            error={fieldError(errors, "start_date")}
          />
          <Field
            id="grades_deadline"
            name="grades_deadline"
            label="Fecha límite de cierre de notas"
            type="date"
            defaultValue={period?.grades_deadline}
            required
            error={fieldError(errors, "grades_deadline")}
          />
          <Field
            id="end_date"
            name="end_date"
            label="Fecha de término"
            type="date"
            defaultValue={period?.end_date}
            required
            error={fieldError(errors, "end_date")}
          />
        </FormGrid>
      </Card>
      {general.length > 0 && (
        <div ref={errorRef} tabIndex={-1} className="sga-academics-form-error">
          {general.map((message) => (
            <FormError key={message}>{message}</FormError>
          ))}
        </div>
      )}
      <PageActions>
        <Button type="submit" size="lg" pending={sending} disabled={disabled}>
          {submitLabel}
        </Button>
        <Button variant="secondary" size="lg" to="/periodos">
          Cancelar
        </Button>
      </PageActions>
    </form>
  );
}
