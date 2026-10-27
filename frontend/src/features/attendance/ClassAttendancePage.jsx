import { useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, DataTable, ErrorBlock, LoadingRows, Notice, PageActions, StatusChip } from "../../components/ui";
import { formatDateTime } from "../materials/files";
import { getClass } from "./api";
import { countsLabel, formatDate, personName, STATUS_BY_VALUE } from "./format";
import SectionFields, { attendanceBreadcrumb } from "./SectionFields";
import "./attendance.css";

const CLASS_NOT_FOUND = "La clase no existe.";

function Mark({ status }) {
  if (status === null) return <StatusChip tone="neutral">Sin registro</StatusChip>;
  const { tone, label } = STATUS_BY_VALUE[status];
  return <StatusChip tone={tone}>{label}</StatusChip>;
}

const COLUMNS = [
  { key: "student", label: "Alumno", render: (row) => personName(row.student) },
  { key: "email", label: "Correo", render: (row) => row.student.email },
  { key: "status", label: "Marca", render: (row) => <Mark status={row.status} /> },
];

// Una clase de una sección del profesor (E5-02): la marca guardada de cada alumno inscrito hoy.
// Quien se inscribió después de la clase aparece sin registro, y quien se desinscribió no aparece,
// como en el libro de notas. Al llegar desde el formulario (E5-01) avisa que se registró. Una clase
// que no es del profesor, o de otra sección que la de la URL, responde «La clase no existe».
export default function ClassAttendancePage() {
  const { sectionId, classId } = useParams();
  const location = useLocation();
  const recorded = location.state?.recorded === true;
  const listPath = `/mis-cursos/${sectionId}/asistencia`;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const noticeRef = useRef(null);

  useEffect(() => {
    getClass(classId)
      .then((result) => {
        setData(result);
        setError(null);
      })
      .catch((err) => setError(err));
  }, [classId, attempt]);

  // La clase recién registrada: el foco va al aviso, que el lector de pantalla anuncia.
  useEffect(() => {
    if (recorded && data) noticeRef.current?.focus();
  }, [recorded, data]);

  // El panel del curso es el de la URL: una clase de otra sección no se muestra dentro de él.
  const otherSection = data && data.section.id !== Number(sectionId);
  const date = data && !otherSection ? formatDate(data.class_session.date) : null;
  usePageTitle(
    date ? `Asistencia del ${date}` : "Asistencia",
    attendanceBreadcrumb(sectionId, otherSection ? null : data?.section.course, date ?? "Clase"),
  );

  const back = (
    <PageActions>
      <Button variant="secondary" size="lg" icon="arrow-left" to={listPath}>
        Volver a la asistencia
      </Button>
    </PageActions>
  );

  if (error || otherSection) {
    return (
      <div className="sga-page">
        {otherSection || error.status === 404 ? (
          <Notice tone="danger">{otherSection ? CLASS_NOT_FOUND : error.data?.detail ?? CLASS_NOT_FOUND}</Notice>
        ) : (
          <ErrorBlock message="No se pudo cargar la clase." onRetry={() => setAttempt((n) => n + 1)} />
        )}
        {back}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Asistencia">
          <LoadingRows rows={4} columns={3} />
        </Card>
      </div>
    );
  }

  const { section, class_session: classSession, students } = data;
  const counts = { present: 0, absent: 0, excused: 0 };
  for (const row of students) if (row.status) counts[row.status] += 1;
  const missing = students.filter((row) => row.status === null).length;

  return (
    <div className="sga-page">
      {recorded && (
        <Notice ref={noticeRef} tabIndex={-1} tone="success">
          Se registró la asistencia del {date}.
        </Notice>
      )}
      <SectionFields section={section} />
      <Card
        title={`Clase del ${date}`}
        meta={`Registrada por ${personName(classSession.recorded_by)} el ${formatDateTime(classSession.created_at)} · ${countsLabel(
          counts,
        )}${missing ? ` · ${missing} sin registro` : ""}`}
        flush
      >
        <DataTable
          columns={COLUMNS}
          rows={students}
          rowKey="enrollment"
          caption={`Asistencia de la clase del ${date}`}
          empty="La sección no tiene alumnos inscritos."
        />
      </Card>
      {back}
    </div>
  );
}
