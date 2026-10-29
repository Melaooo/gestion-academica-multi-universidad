import { Card, DataTable, Metric, MetricStrip } from "../../components/ui";
import { formatDate, formatDayInChile, formatPercent } from "./format";
import MarkChip from "./MarkChip";
import SectionFields from "./SectionFields";

const COLUMNS = [
  { key: "date", label: "Fecha", render: (row) => <span className="sga-num">{formatDate(row.date)}</span> },
  {
    key: "status",
    label: "Marca",
    render: (row) => (
      <>
        <MarkChip status={row.status} />
        {row.corrected_at && <span className="sga-table__sub">Corregida el {formatDayInChile(row.corrected_at)}</span>}
      </>
    ),
  },
];

// Lo que ve el alumno de su asistencia en una sección (E5-05 y E5-06), en la misma pantalla que el
// profesor: su porcentaje y sus totales, y su marca en cada clase registrada, de la más reciente a la
// más antigua. Las clases anteriores a su inscripción aparecen sin registro y no le cuentan, y una
// marca que el profesor corrigió dice cuándo. No muestra nada de los demás alumnos.
export default function StudentAttendance({ data }) {
  const { section, classes, counts, percentage } = data;
  const marked = counts.present + counts.absent + counts.excused;

  return (
    <div className="sga-page">
      <SectionFields section={section} />
      <MetricStrip>
        <Metric
          label="Mi asistencia"
          value={percentage === null ? "—" : formatPercent(percentage)}
          caption={
            marked === 0
              ? "Todavía no tienes clases con marca"
              : `Sobre ${marked} ${marked === 1 ? "clase con marca" : "clases con marca"}`
          }
        />
        <Metric label="Presentes" value={counts.present} />
        <Metric label="Ausentes" value={counts.absent} />
        <Metric label="Justificados" value={counts.excused} />
      </MetricStrip>
      <p className="sga-attendance-note">
        Tu asistencia cuenta los presentes sobre las clases en que tienes marca; Justificado cuenta como ausencia. Las
        clases anteriores a tu inscripción aparecen sin registro y no te cuentan.
      </p>
      <Card
        title="Mis marcas"
        meta={classes.length === 1 ? "1 clase registrada" : `${classes.length} clases registradas`}
        flush
      >
        <DataTable
          columns={COLUMNS}
          rows={classes}
          caption="Mi marca en cada clase registrada"
          empty="Todavía no hay clases registradas en esta sección."
        />
      </Card>
    </div>
  );
}
