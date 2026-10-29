import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, DataTable, ErrorBlock, LoadingRows, Notice } from "../../components/ui";
import { getSectionAttendance } from "./api";
import { formatDate, personName } from "./format";
import SectionFields, { attendanceBreadcrumb } from "./SectionFields";
import StudentAttendance from "./StudentAttendance";
import "./attendance.css";

function count(value) {
  return <span className="sga-num">{value}</span>;
}

// Asistencia de una sección del profesor (E5-02): las clases registradas, de la más reciente a la
// más antigua, con cuántos de los alumnos inscritos hoy quedaron en cada marca. Cada fecha abre la
// clase con la marca de cada alumno, donde se corrige (E5-03); «Registrar clase» abre el formulario
// (E5-01) y «Ver resumen», la situación acumulada de cada alumno (E5-04). En una sección que no
// recibe clases (la API dice por qué), o sin alumnos inscritos, solo se consulta.
//
// El alumno entra a la misma pantalla y ve solo lo suyo (StudentAttendance, E5-05 y E5-06): la API
// dice en `viewer` cómo entra cada cuenta a la sección, como en el material. Si la sección no es
// suya, la API responde 404.
export default function AttendancePage() {
  const { sectionId } = useParams();
  // Lo que responde la API según `viewer` (ver api.js), o null mientras carga.
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(
    () =>
      getSectionAttendance(sectionId)
        .then((result) => {
          setData(result);
          setError(null);
        })
        .catch((err) => setError(err)),
    [sectionId],
  );

  useEffect(() => {
    load();
  }, [load]);

  usePageTitle("Asistencia", attendanceBreadcrumb(sectionId, data?.section.course));

  if (error) {
    return (
      <div className="sga-page">
        {error.status === 404 ? (
          <Notice tone="danger">{error.data?.detail ?? "La sección no existe."}</Notice>
        ) : (
          <ErrorBlock message={error.data?.detail ?? "No se pudo cargar la asistencia."} onRetry={load} />
        )}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Clases registradas">
          <LoadingRows rows={3} columns={6} />
        </Card>
      </div>
    );
  }

  if (data.viewer === "student") return <StudentAttendance data={data} />;

  const { section, can_record: canRecord, record_blocker: recordBlocker, students, classes } = data;
  const canAdd = canRecord && students.length > 0;
  const columns = [
    {
      key: "date",
      label: "Fecha",
      render: (session) => (
        <Link className="sga-link" to={`/mis-cursos/${sectionId}/asistencia/${session.id}`}>
          {formatDate(session.date)}
        </Link>
      ),
    },
    { key: "present", label: "Presentes", align: "right", render: (session) => count(session.counts.present) },
    { key: "absent", label: "Ausentes", align: "right", render: (session) => count(session.counts.absent) },
    { key: "excused", label: "Justificados", align: "right", render: (session) => count(session.counts.excused) },
    { key: "missing", label: "Sin registro", align: "right", render: (session) => count(session.counts.missing) },
    { key: "recorded_by", label: "Registrada por", render: (session) => personName(session.recorded_by) },
  ];

  return (
    <div className="sga-page">
      <SectionFields section={section} />
      {!canRecord && (
        <Notice tone="info" title={recordBlocker}>
          No se pueden registrar clases en esta sección.
        </Notice>
      )}
      {canRecord && students.length === 0 && (
        <Notice tone="info">
          La sección no tiene alumnos inscritos. Podrás registrar la asistencia cuando tenga alumnos.
        </Notice>
      )}
      <Card
        title="Clases registradas"
        meta={classes.length === 1 ? "1 clase" : `${classes.length} clases`}
        actions={
          <>
            {classes.length > 0 && (
              <Button variant="secondary" to={`/mis-cursos/${sectionId}/asistencia/resumen`}>
                Ver resumen
              </Button>
            )}
            {canAdd && (
              <Button icon="plus" to={`/mis-cursos/${sectionId}/asistencia/nueva`}>
                Registrar clase
              </Button>
            )}
          </>
        }
        flush
      >
        <DataTable
          className="sga-attendance-table"
          columns={columns}
          rows={classes}
          caption="Clases con asistencia registrada en la sección"
          empty="Todavía no hay clases registradas en esta sección."
        />
      </Card>
    </div>
  );
}
