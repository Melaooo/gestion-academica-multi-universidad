import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, DataTable, EmptyState, ErrorBlock, LoadingRows, Notice, PageActions } from "../../components/ui";
import { getSectionSummary } from "./api";
import { formatPercent, personName } from "./format";
import SectionFields, { attendanceBreadcrumb } from "./SectionFields";
import "./attendance.css";

function count(value) {
  return <span className="sga-num">{value}</span>;
}

const COLUMNS = [
  {
    key: "student",
    label: "Alumno",
    render: (row) => (
      <>
        {personName(row.student)}
        <span className="sga-table__sub">{row.student.email}</span>
      </>
    ),
  },
  { key: "present", label: "Presentes", align: "right", render: (row) => count(row.counts.present) },
  { key: "absent", label: "Ausentes", align: "right", render: (row) => count(row.counts.absent) },
  { key: "excused", label: "Justificados", align: "right", render: (row) => count(row.counts.excused) },
  { key: "missing", label: "Sin registro", align: "right", render: (row) => count(row.counts.missing) },
  {
    key: "percentage",
    label: "Asistencia",
    align: "right",
    render: (row) =>
      row.percentage === null ? (
        <span className="sga-dash">
          — <span className="sga-sr-only">sin clases con marca</span>
        </span>
      ) : (
        <span className="sga-num sga-attendance-percent">{formatPercent(row.percentage)}</span>
      ),
  },
];

// Asistencia consolidada de una sección del profesor (E5-04): por cada alumno inscrito hoy, en
// cuántas clases quedó presente, ausente y justificado, en cuántas no tiene marca y su porcentaje
// de asistencia. El porcentaje lo calcula la API: presentes sobre las clases en que el alumno tiene
// marca (Justificado cuenta como ausencia), así que quien se inscribió después no pierde por las
// clases anteriores.
// Se consulta también en una sección desactivada. Si la sección no es suya, la API responde 404.
export default function AttendanceSummaryPage() {
  const { sectionId } = useParams();
  const listPath = `/mis-cursos/${sectionId}/asistencia`;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    getSectionSummary(sectionId)
      .then((result) => {
        setData(result);
        setError(null);
      })
      .catch((err) => setError(err));
  }, [sectionId, attempt]);

  usePageTitle("Resumen de asistencia", attendanceBreadcrumb(sectionId, data?.section.course, "Resumen"));

  const back = (
    <PageActions>
      <Button variant="secondary" size="lg" icon="arrow-left" to={listPath}>
        Volver a la asistencia
      </Button>
    </PageActions>
  );

  if (error) {
    return (
      <div className="sga-page">
        {error.status === 404 ? (
          <Notice tone="danger">{error.data?.detail ?? "La sección no existe."}</Notice>
        ) : (
          <ErrorBlock message="No se pudo cargar el resumen de asistencia." onRetry={() => setAttempt((n) => n + 1)} />
        )}
        {back}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Resumen por alumno">
          <LoadingRows rows={4} columns={6} />
        </Card>
      </div>
    );
  }

  const { section, classes, students } = data;

  return (
    <div className="sga-page">
      <SectionFields section={section} />
      <Card
        title="Resumen por alumno"
        meta={classes === 1 ? "1 clase registrada" : `${classes} clases registradas`}
        flush={classes > 0}
      >
        {classes === 0 ? (
          <EmptyState>Todavía no hay clases registradas en esta sección.</EmptyState>
        ) : (
          <DataTable
            className="sga-attendance-table"
            columns={COLUMNS}
            rows={students}
            rowKey="enrollment"
            caption="Asistencia acumulada de cada alumno inscrito"
            empty="La sección no tiene alumnos inscritos."
          />
        )}
      </Card>
      {classes > 0 && (
        <p className="sga-attendance-note">
          La asistencia cuenta los presentes sobre las clases en que el alumno tiene marca; Justificado cuenta
          como ausencia. Quien se inscribió después de una clase aparece en ella sin registro, y esa clase no le
          cuenta.
        </p>
      )}
      {back}
    </div>
  );
}
