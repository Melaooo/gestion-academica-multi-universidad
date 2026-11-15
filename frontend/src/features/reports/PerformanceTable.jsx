import { useMemo, useState } from "react";

import { Card, DataTable, Select } from "../../components/ui";
import { formatPercent } from "../grades/format";
import { formatGrade } from "../grades/gradeFormat";
import Dash from "./Dash";
import { formatIndicator, reasonText } from "./reportFormat";

// Los indicadores que se comparan, en el orden de las columnas. Son los mismos para una facultad que
// para un curso (E10-05): `key` es el nombre del indicador en el `summary` de la API.
const INDICATORS = [
  { key: "average", label: "Promedio", format: formatGrade },
  { key: "passing_rate", label: "Aprobación", format: formatPercent },
  { key: "min", label: "Nota mínima", format: formatGrade },
  { key: "max", label: "Nota máxima", format: formatGrade },
  { key: "average_progress", label: "Avance medio", format: formatPercent },
  { key: "attendance_rate", label: "Asistencia", format: formatPercent },
];

const DIRECTIONS = [
  { value: "asc", label: "Ascendente" },
  { value: "desc", label: "Descendente" },
];

// Un indicador en una celda. Si falta, un guion con la razón para el lector de pantalla y, al pasar el
// mouse, para quien ve (acuerdo común entre indicadores, punto 20).
function IndicatorCell({ indicator, format }) {
  if (indicator.value !== null) return formatIndicator(indicator, format);
  const reason = reasonText(indicator.reason);
  return (
    <span title={reason}>
      <Dash label={reason} />
    </span>
  );
}

// El valor por el que se ordena una fila: el nombre (texto) o el indicador (número). Null si el
// indicador no tiene valor.
function sortValue(row, key) {
  if (key === "name") return row.name;
  const { value } = row.summary[key];
  return value === null ? null : Number(value);
}

// Ordena por `key`. Los que no tienen valor van siempre al final, sea cual sea la dirección: no son ni
// los mejores ni los peores, y no deben tapar a los que sí se pueden comparar.
function sortRows(rows, key, direction) {
  const sign = direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = sortValue(a, key);
    const right = sortValue(b, key);
    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    if (typeof left === "string") return sign * left.localeCompare(right, "es");
    return sign * (left - right);
  });
}

// La tabla de indicadores del reporte de rendimiento (E10-05), la misma para las facultades y para los
// cursos de una facultad. `rows` son `{ id, name, summary }` (`summary` es el de la API y `name` es por
// lo que se ordena); `leadColumns` son las columnas de DataTable que identifican la fila, antes de los
// indicadores; `nameLabel` es cómo se llama ese orden («Facultad», «Curso»). Se ordena por columna con
// dos selectores y no con botones en el encabezado, porque DataTable no los admite y en el teléfono
// cada fila se parte en dos líneas.
export default function PerformanceTable({ rows, leadColumns, nameLabel, caption, title, meta, empty }) {
  const [sortKey, setSortKey] = useState("name");
  const [direction, setDirection] = useState("asc");

  const sortedRows = useMemo(() => sortRows(rows, sortKey, direction), [rows, sortKey, direction]);

  const columns = [
    ...leadColumns,
    ...INDICATORS.map(({ key, label, format }) => ({
      key,
      label,
      align: "right",
      render: (row) => <IndicatorCell indicator={row.summary[key]} format={format} />,
    })),
    {
      key: "enrollments",
      label: "Con promedio",
      align: "right",
      render: ({ summary }) => `${summary.enrollments.with_average} de ${summary.enrollments.total}`,
    },
  ];

  const sortOptions = [
    { value: "name", label: nameLabel },
    ...INDICATORS.map(({ key, label }) => ({ value: key, label })),
  ];

  return (
    <>
      <div className="sga-form-grid">
        <Select
          label="Ordenar por"
          value={sortKey}
          onChange={(event) => setSortKey(event.target.value)}
          options={sortOptions}
        />
        <Select
          label="Orden"
          value={direction}
          onChange={(event) => setDirection(event.target.value)}
          options={DIRECTIONS}
        />
      </div>
      <Card flush title={title} meta={meta}>
        <DataTable columns={columns} rows={sortedRows} caption={caption} empty={empty} />
      </Card>
    </>
  );
}
