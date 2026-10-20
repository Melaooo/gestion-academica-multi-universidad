import { useId, useState } from "react";

import Icon from "../icons";

function useDescribedBy(id, hint, error) {
  return [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
}

function Wrapper({ id, label, hint, error, children, className = "" }) {
  return (
    <div className={`sga-field${error ? " sga-field--error" : ""} ${className}`.trim()}>
      <label className="sga-field__label" htmlFor={id}>
        {label}
      </label>
      {children}
      {hint && (
        <p className="sga-field__hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="sga-field__error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

// Campo de texto: etiqueta 12 px arriba, input 38 px blanco con borde control. `revealPassword`
// agrega el botón para mostrar u ocultar la contraseña.
export function Field({ label, hint, error, id: providedId, revealPassword = false, className, ...props }) {
  const [visible, setVisible] = useState(false);
  const generatedId = useId();
  const id = providedId ?? generatedId;
  return (
    <Wrapper id={id} label={label} hint={hint} error={error} className={className}>
      <div className="sga-input-wrap">
        <input
          {...props}
          id={id}
          type={revealPassword ? (visible ? "text" : "password") : props.type ?? "text"}
          className="sga-input"
          aria-invalid={error ? true : undefined}
          aria-describedby={useDescribedBy(id, hint, error)}
        />
        {revealPassword && (
          <button
            type="button"
            className="sga-input__reveal"
            aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
            aria-pressed={visible}
            aria-controls={id}
            disabled={props.disabled || props.readOnly}
            onClick={() => setVisible((value) => !value)}
          >
            <Icon name={visible ? "eye-off" : "eye"} size={16} />
          </button>
        )}
      </div>
    </Wrapper>
  );
}

export function PasswordField(props) {
  return <Field {...props} revealPassword />;
}

export function TextArea({ label, hint, error, id: providedId, rows = 3, className, ...props }) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  return (
    <Wrapper id={id} label={label} hint={hint} error={error} className={className}>
      <textarea
        {...props}
        id={id}
        rows={rows}
        className="sga-input sga-textarea"
        aria-invalid={error ? true : undefined}
        aria-describedby={useDescribedBy(id, hint, error)}
      />
    </Wrapper>
  );
}

// `options`: [{ value, label, disabled }]. `placeholder` agrega una opción vacía deshabilitada.
export function Select({ label, hint, error, id: providedId, options, placeholder, className, children, ...props }) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  return (
    <Wrapper id={id} label={label} hint={hint} error={error} className={className}>
      <div className="sga-select-wrap">
        <select
          {...props}
          id={id}
          className="sga-input sga-select"
          aria-invalid={error ? true : undefined}
          aria-describedby={useDescribedBy(id, hint, error)}
        >
          {placeholder && (
            <option value="" disabled={props.required}>
              {placeholder}
            </option>
          )}
          {options
            ? options.map((option) => (
                <option key={option.value} value={option.value} disabled={option.disabled}>
                  {option.label}
                </option>
              ))
            : children}
        </select>
        <Icon name="chevron" size={16} className="sga-select__chevron" />
      </div>
    </Wrapper>
  );
}

// Dos columnas en escritorio, una en teléfono. Un campo con `span` ocupa las dos.
export function FormGrid({ children, className = "" }) {
  return <div className={`sga-form-grid ${className}`.trim()}>{children}</div>;
}

// Error general del formulario, encima de las acciones. Es enfocable (tabIndex -1) para que,
// tras un envío fallido sin errores de campo, el foco pueda llevarse al mensaje.
export function FormError({ children, id }) {
  if (!children) return null;
  return (
    <p className="sga-form-error" role="alert" tabIndex={-1} id={id}>
      {children}
    </p>
  );
}

// Tras un envío fallido: enfoca el primer campo inválido del formulario o, si no hay, el error general.
export function focusFirstError(formElement) {
  const target = formElement?.querySelector('[aria-invalid="true"], .sga-form-error');
  target?.focus?.();
}
