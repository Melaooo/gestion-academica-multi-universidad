import { formatDate } from "./statuses";

// Unidades y cronograma de una propuesta, solo para leer: una en revisión, aprobada o
// reemplazada, y la versión vigente de la sección.
export default function StructureView({ structure }) {
  const { units, schedule } = structure;
  // `order` empieza en 1; la unidad n está en la posición n - 1.
  const unitLabel = (order) => (order === null ? "—" : `${order}. ${units[order - 1]?.title ?? ""}`);

  return (
    <div className="syl-view">
      <h3 className="org-section-title">Unidades</h3>
      {units.length === 0 ? (
        <p className="org-empty">Sin unidades.</p>
      ) : (
        <table className="org-table">
          <thead>
            <tr>
              <th>N°</th>
              <th>Título</th>
              <th>Descripción</th>
            </tr>
          </thead>
          <tbody>
            {units.map((unit) => (
              <tr key={unit.order}>
                <td>{unit.order}</td>
                <td>{unit.title}</td>
                <td>{unit.description || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3 className="org-section-title">Cronograma</h3>
      {schedule.length === 0 ? (
        <p className="org-empty">Sin actividades en el cronograma.</p>
      ) : (
        <table className="org-table">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Actividad</th>
              <th>Unidad</th>
            </tr>
          </thead>
          <tbody>
            {schedule.map((entry, index) => (
              <tr key={index}>
                <td>{formatDate(entry.date)}</td>
                <td>{entry.activity}</td>
                <td>{unitLabel(entry.unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
