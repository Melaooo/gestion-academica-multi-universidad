import { useId } from "react";

import { DEFAULT_PALETTE, PALETTES } from "./palette";
import "./platform.css";

// Selector de la paleta de colores de una universidad (E1-30): una opción por paleta, con una
// muestra de sus colores. Cada opción lleva su propio data-palette, así que se ve con sus
// colores aunque la pantalla use otra paleta. Es un campo sin estado: el formulario lo lee con
// FormData en `palette`. `defaultValue` es la paleta guardada y `error`, el mensaje de la API.
export default function PaletteField({ defaultValue, disabled, error }) {
  const hintId = useId();
  const errorId = useId();
  const selected = defaultValue ?? DEFAULT_PALETTE;
  return (
    <fieldset
      className="sga-palette sga-span"
      disabled={disabled}
      aria-describedby={[hintId, error && errorId].filter(Boolean).join(" ")}
    >
      <legend className="sga-field__label sga-palette__legend">Paleta de colores</legend>
      <div className="sga-palette__options">
        {PALETTES.map((palette) => (
          <label key={palette.value} className="sga-palette__option" data-palette={palette.value}>
            <input
              type="radio"
              name="palette"
              value={palette.value}
              defaultChecked={palette.value === selected}
              className="sga-palette__radio"
              aria-invalid={error ? true : undefined}
            />
            <span className="sga-palette__swatch" aria-hidden="true">
              <span className="sga-palette__dot sga-palette__dot--brand" />
              <span className="sga-palette__dot sga-palette__dot--primary" />
              <span className="sga-palette__dot sga-palette__dot--tint" />
            </span>
            <span>{palette.label}</span>
          </label>
        ))}
      </div>
      <p className="sga-field__hint" id={hintId}>
        Colores de la interfaz para todos los usuarios de la universidad.
      </p>
      {error && (
        <p className="sga-field__error" id={errorId} role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
