import { useId } from "react";

import { ROLE_NAMES } from "../platform/session";
import "./users.css";

// Roles generales de un usuario de la universidad, como casillas (varios a la vez). Ocupa
// las dos columnas del formulario. `checked` son los roles marcados al empezar y `error`
// el mensaje de la API para el campo roles.
export default function RolesFieldset({ roles, checked = [], error }) {
  const errorId = useId();
  return (
    <fieldset className="sga-users-roles sga-span" aria-describedby={error ? errorId : undefined}>
      <legend className="sga-field__label sga-users-roles__legend">Roles</legend>
      <div className="sga-users-roles__options">
        {roles.map((role) => (
          <label key={role} className="sga-users-roles__option">
            <input
              type="checkbox"
              name="roles"
              value={role}
              defaultChecked={checked.includes(role)}
              className="sga-users-roles__check"
            />
            <span>{ROLE_NAMES[role]}</span>
          </label>
        ))}
      </div>
      {error && (
        <p className="sga-field__error" id={errorId} role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
