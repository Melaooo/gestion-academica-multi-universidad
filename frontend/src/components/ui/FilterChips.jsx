// Chips de filtro: «Todos (42) · Ingeniería Civil · Disponibles». `options`: [{ value, label, count }].
// El activo lleva fondo neutro y texto navy; aria-pressed lo anuncia.
export default function FilterChips({ options, value, onChange, label = "Filtrar", className = "" }) {
  return (
    <div className={`sga-filters ${className}`.trim()} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="sga-filter"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.count !== undefined && <span className="sga-filter__count sga-num">({option.count})</span>}
        </button>
      ))}
    </div>
  );
}
