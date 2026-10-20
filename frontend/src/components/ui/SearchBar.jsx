import { useId } from "react";

import Icon from "../icons";

// Fila de búsqueda del directorio: buscador ancho a la izquierda y acciones a la derecha
// (por ejemplo, el botón primario «Nuevo»).
export default function SearchBar({ label = "Buscar", placeholder, value, onChange, actions, className = "", ...props }) {
  const id = useId();
  return (
    <div className={`sga-searchbar ${className}`.trim()}>
      <div className="sga-search">
        <label className="sga-sr-only" htmlFor={id}>
          {label}
        </label>
        <Icon name="search" size={16} className="sga-search__icon" />
        <input
          {...props}
          id={id}
          type="search"
          className="sga-input sga-search__input"
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      {actions && <div className="sga-searchbar__actions">{actions}</div>}
    </div>
  );
}
