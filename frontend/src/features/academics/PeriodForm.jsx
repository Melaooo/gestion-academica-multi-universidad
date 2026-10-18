import { Link } from "react-router-dom";

// Semestres que acepta la API (AcademicPeriod.Term). El verano queda pendiente del cliente.
const TERMS = [
  { value: "10", label: "Primer semestre" },
  { value: "20", label: "Segundo semestre" },
];

// Errores de un campo, como los devuelve la API: { campo: ["mensaje", ...] }.
export function FieldError({ messages }) {
  return messages ? <p className="org-error">{messages.join(" ")}</p> : null;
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

// Formulario de un período académico, común a crear (E2-01) y editar (E2-03).
// `period` trae los valores iniciales al editar; `children` va antes de los campos
// (el selector de universidad del SuperAdmin al crear).
export default function PeriodForm({ period, errors, sending, disabled = false, submitLabel, onSubmit, children }) {
  return (
    <form onSubmit={onSubmit}>
      <h3 className="org-section-title">
        Datos del período{period ? ` · ${period.university.name}` : ""}
      </h3>
      {children}
      <div className="org-field">
        <label htmlFor="year">Año</label>
        <input
          className="org-input"
          id="year"
          name="year"
          type="number"
          min="2000"
          max="2100"
          defaultValue={period?.year ?? new Date().getFullYear()}
          required
        />
      </div>
      <FieldError messages={errors.year} />
      <div className="org-field">
        <label htmlFor="term">Semestre</label>
        <select className="org-input" id="term" name="term" required defaultValue={period?.term ?? ""}>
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
        </select>
      </div>
      <FieldError messages={errors.term} />
      <div className="org-field">
        <label htmlFor="start_date">Fecha de inicio</label>
        <input
          className="org-input"
          id="start_date"
          name="start_date"
          type="date"
          defaultValue={period?.start_date}
          required
        />
      </div>
      <FieldError messages={errors.start_date} />
      <div className="org-field">
        <label htmlFor="grades_deadline">Fecha límite de cierre de notas</label>
        <input
          className="org-input"
          id="grades_deadline"
          name="grades_deadline"
          type="date"
          defaultValue={period?.grades_deadline}
          required
        />
      </div>
      <FieldError messages={errors.grades_deadline} />
      <div className="org-field">
        <label htmlFor="end_date">Fecha de término</label>
        <input
          className="org-input"
          id="end_date"
          name="end_date"
          type="date"
          defaultValue={period?.end_date}
          required
        />
      </div>
      <FieldError messages={errors.end_date} />
      <div className="org-actions">
        <button className="org-btn-primary" type="submit" disabled={sending || disabled}>
          {submitLabel}
        </button>
        <Link className="org-btn-secondary" to="/periodos">
          Cancelar
        </Link>
      </div>
    </form>
  );
}
