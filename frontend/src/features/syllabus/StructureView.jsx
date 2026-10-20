import { DataTable } from "../../components/ui";
import { formatDate } from "./statuses";

// Unidades y cronograma de una propuesta, solo para leer: una en revisión, aprobada o
// reemplazada, y la versión vigente de la sección.
export default function StructureView({ structure }) {
  const { units, schedule } = structure;
  const dash = (
    <span className="sga-dash">
      —<span className="sga-sr-only"> sin dato</span>
    </span>
  );
  // `order` empieza en 1; la unidad n está en la posición n - 1.
  const unitLabel = (order) => (order === null ? dash : `${order}. ${units[order - 1]?.title ?? ""}`);

  return (
    <div className="sga-syllabus-stack">
      <h3 className="sga-syllabus-subtitle">Unidades</h3>
      <DataTable
        caption="Unidades"
        rows={units}
        rowKey="order"
        empty="Sin unidades."
        columns={[
          { key: "order", label: "N.º", align: "right", width: "56px" },
          { key: "title", label: "Título" },
          { key: "description", label: "Descripción", render: (unit) => unit.description || dash },
        ]}
      />

      <h3 className="sga-syllabus-subtitle">Actividades</h3>
      <DataTable
        caption="Cronograma"
        rows={schedule.map((entry, index) => ({ ...entry, index }))}
        rowKey="index"
        empty="Sin actividades en el cronograma."
        columns={[
          { key: "date", label: "Fecha", width: "120px", render: (entry) => <span className="sga-num">{formatDate(entry.date)}</span> },
          { key: "activity", label: "Actividad" },
          { key: "unit", label: "Unidad", render: (entry) => unitLabel(entry.unit) },
        ]}
      />
    </div>
  );
}
