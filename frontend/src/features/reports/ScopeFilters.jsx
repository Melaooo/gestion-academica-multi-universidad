import { Select } from "../../components/ui";

// Filtros de los reportes del Admin de Universidad (E10-05, E10-06) y del Admin de Facultad (E10-04):
// el período a la izquierda y, solo si se pasan `universities` (el SuperAdmin, en las listas), la
// universidad a la derecha. Mientras el SuperAdmin no elige universidad, el período se ve deshabilitado
// para que el orden de los filtros no cambie. Con `allowAll={false}` (E10-04) no se ofrece «Todos los
// períodos». Es aparte de `ReportFilters`, que usan los reportes del Directorio con otro orden y sin
// esos casos.
export default function ScopeFilters({
  periods,
  period,
  onPeriodChange,
  allowAll = true,
  universities,
  university,
  onUniversityChange,
}) {
  const showPeriods = periods && periods.length > 0;
  const showUniversities = Boolean(universities);
  if (!showPeriods && !showUniversities) return null;

  return (
    <div className="sga-form-grid">
      {showPeriods ? (
        <Select
          label="Período"
          value={period}
          onChange={(event) => onPeriodChange(event.target.value)}
          placeholder={allowAll ? "Todos los períodos" : undefined}
          options={periods.map((item) => ({ value: String(item.id), label: item.code }))}
        />
      ) : (
        <Select
          label="Período"
          value=""
          disabled
          placeholder={university ? "Sin períodos" : "Elige primero una universidad"}
          options={[]}
        />
      )}
      {showUniversities && (
        <Select
          label="Universidad"
          value={university}
          onChange={(event) => onUniversityChange(event.target.value)}
          placeholder="Elige una universidad"
          options={universities.map((item) => ({
            value: String(item.id),
            label: item.is_active ? item.name : `${item.name} (desactivada)`,
          }))}
        />
      )}
    </div>
  );
}
