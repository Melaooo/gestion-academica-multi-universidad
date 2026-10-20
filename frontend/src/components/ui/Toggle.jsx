import { useId } from "react";

// Interruptor 36×20: terracotta cuando está activo. `label` es el título (14/500) y
// `description` el texto gris debajo; el control queda a la derecha.
export default function Toggle({ label, description, checked, onChange, disabled, id: providedId, ...props }) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  return (
    <div className="sga-toggle-row">
      <div>
        <label className="sga-toggle-row__label" htmlFor={id}>
          {label}
        </label>
        {description && (
          <p className="sga-toggle-row__desc" id={`${id}-desc`}>
            {description}
          </p>
        )}
      </div>
      <input
        {...props}
        id={id}
        type="checkbox"
        role="switch"
        className="sga-toggle"
        checked={checked}
        disabled={disabled}
        aria-checked={checked}
        aria-describedby={props["aria-describedby"] ?? (description ? `${id}-desc` : undefined)}
        onChange={(event) => onChange?.(event.target.checked, event)}
      />
    </div>
  );
}
