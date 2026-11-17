import { useId } from "react";

// Universidades a las que tiene acceso una cuenta del Directorio, como casillas (varias a la
// vez). Ofrece las universidades activas y, al editar, también las desactivadas que la cuenta
// ya tiene, para poder conservarlas o quitarlas: una desactivada no se puede agregar.
export default function DirectorioUniversitiesField({ universities, checked = [], error }) {
  const errorId = useId();
  const hintId = useId();
  const options = universities.filter((university) => university.is_active || checked.includes(university.id));
  return (
    <fieldset className="sga-platform-checks sga-span" aria-describedby={[hintId, error && errorId].filter(Boolean).join(" ")}>
      <legend className="sga-field__label sga-platform-checks__legend">Universidades</legend>
      <p className="sga-field__hint" id={hintId}>
        Obligatorio. El Directorio verá los indicadores de las universidades que marques.
      </p>
      {options.length === 0 ? (
        <p className="sga-muted">No hay universidades activas. Registra o reactiva una antes de continuar.</p>
      ) : (
        <div className="sga-platform-checks__options">
          {options.map((university) => (
            <label key={university.id} className="sga-platform-checks__option">
              <input
                type="checkbox"
                name="universities"
                value={university.id}
                defaultChecked={checked.includes(university.id)}
                className="sga-platform-checks__check"
              />
              <span>
                {university.name}
                {!university.is_active && " (desactivada)"}
              </span>
            </label>
          ))}
        </div>
      )}
      {error && (
        <p className="sga-field__error" id={errorId} role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
