import { Select } from "../../components/ui";

// Filtros de universidad (E10-02) y período (E10-03) de los reportes del Directorio. El de
// universidad no se muestra si el Directorio solo tiene acceso a una, ni el de período si
// todavía no hay ninguno que ofrecer (por ejemplo, sin universidad seleccionada en un alcance vacío).
export default function ReportFilters({ universities, periods, university, onUniversityChange, period, onPeriodChange }) {
  const showUniversity = universities && universities.length > 1;
  const showPeriod = periods && periods.length > 0;
  if (!showUniversity && !showPeriod) return null;

  return (
    <div className="sga-form-grid">
      {showUniversity && (
        <Select
          label="Universidad"
          value={university}
          onChange={(event) => onUniversityChange(event.target.value)}
          placeholder="Todas las universidades"
          options={universities.map((u) => ({ value: String(u.id), label: u.name }))}
        />
      )}
      {showPeriod && (
        <Select
          label="Período"
          value={period}
          onChange={(event) => onPeriodChange(event.target.value)}
          placeholder="Todos los períodos"
          options={periods.map((p) => ({ value: String(p.id), label: p.code }))}
        />
      )}
    </div>
  );
}
