import { useEffect, useRef, useState } from "react";
import { useLocation, useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, DataTable, ErrorBlock, LoadingRows, Notice, PageActions, StatusChip } from "../../components/ui";
import { useErrorFocus } from "../academics/focus";
import { apiMessages } from "../grades/format";
import { formatDateTime } from "../materials/files";
import { correctClass, getClass } from "./api";
import { countsLabel, formatDate, personName, STATUS_BY_VALUE } from "./format";
import MarkPicker from "./MarkPicker";
import SectionFields, { attendanceBreadcrumb } from "./SectionFields";
import "./attendance.css";

const CLASS_NOT_FOUND = "La clase no existe.";

function Mark({ status }) {
  if (status === null) return <StatusChip tone="neutral">Sin registro</StatusChip>;
  const { tone, label } = STATUS_BY_VALUE[status];
  return <StatusChip tone={tone}>{label}</StatusChip>;
}

const STUDENT_COLUMNS = [
  { key: "student", label: "Alumno", render: (row) => personName(row.student) },
  { key: "email", label: "Correo", render: (row) => row.student.email },
];

// Lo que dice la API cuando no guarda la corrección: el error de las marcas y uno general (409 si
// la sección dejó de admitir cambios, 404 si la clase ya no es del profesor).
function submitErrors(err) {
  const data = err.data ?? {};
  const errors = {
    records: data.records ? apiMessages(data.records).join(" ") : null,
    detail: data.detail ?? null,
  };
  if (!errors.records && !errors.detail) errors.detail = "No se pudieron guardar los cambios.";
  return errors;
}

// Una clase de una sección del profesor (E5-02): la marca guardada de cada alumno inscrito hoy.
// Quien se inscribió después de la clase aparece sin registro, y quien se desinscribió no aparece,
// como en el libro de notas. Al llegar desde el formulario (E5-01) avisa que se registró. Una clase
// que no es del profesor, o de otra sección que la de la URL, responde «La clase no existe».
//
// «Corregir marcas» (E5-03) cambia la columna de marcas por los selectores, en la misma pantalla,
// y guarda solo las que cambiaron. A quien no tenía marca se le puede dar una, pero a nadie se le
// quita. Donde la sección no admite cambios (la API dice por qué), solo se consulta.
export default function ClassAttendancePage() {
  const { sectionId, classId } = useParams();
  const location = useLocation();
  const recorded = location.state?.recorded === true;
  const listPath = `/mis-cursos/${sectionId}/asistencia`;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  // La corrección: si está abierta, la marca elegida para cada alumno (por inscripción), lo que
  // impidió guardar ({ records, detail }) y si ya se guardó alguna.
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({});
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const [saved, setSaved] = useState(false);
  const noticeRef = useRef(null);
  const openerRef = useRef(null);
  const wasEditing = useRef(false);
  const { formRef, errorRef, focusError } = useErrorFocus();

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

  // Al abrir la corrección, el foco va a la marca del primer alumno. Al cerrarla vuelve a
  // «Corregir marcas», o al aviso si se guardó.
  useEffect(() => {
    if (editing) {
      const group = formRef.current?.querySelector("fieldset");
      (group?.querySelector("input:checked") ?? group?.querySelector("input"))?.focus();
    } else if (wasEditing.current) {
      (saved ? noticeRef : openerRef).current?.focus();
    }
    wasEditing.current = editing;
  }, [editing, saved, formRef]);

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

  const { section, can_record: canRecord, record_blocker: recordBlocker, class_session: classSession, students } = data;
  const counts = { present: 0, absent: 0, excused: 0 };
  for (const row of students) if (row.status) counts[row.status] += 1;
  const missing = students.filter((row) => row.status === null).length;
  // Si la sección dejó de admitir cambios mientras se corregía, la corrección se cierra sola.
  const correcting = editing && canRecord;
  const changes = students
    .filter((row) => draft[row.enrollment] && draft[row.enrollment] !== row.status)
    .map((row) => ({ enrollment: row.enrollment, status: draft[row.enrollment] }));

  function startEditing() {
    setDraft(Object.fromEntries(students.map((row) => [row.enrollment, row.status])));
    setErrors({});
    setSaved(false);
    setEditing(true);
  }

  function stopEditing() {
    setErrors({});
    setEditing(false);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (changes.length === 0) {
      stopEditing();
      return;
    }
    setSending(true);
    setErrors({});
    try {
      const result = await correctClass(classId, { records: changes });
      setData(result);
      setSaved(true);
      setEditing(false);
    } catch (err) {
      setErrors(submitErrors(err));
      // Si cambiaron los inscritos, la sección dejó de admitir cambios o la clase ya no es suya, la
      // clase se vuelve a cargar.
      if (err.data?.records || err.status === 409 || err.status === 404) setAttempt((n) => n + 1);
      focusError();
    } finally {
      setSending(false);
    }
  }

  const markColumn = correcting
    ? {
        key: "status",
        label: "Marca",
        render: (row) => (
          <>
            <MarkPicker
              enrollment={row.enrollment}
              name={personName(row.student)}
              value={draft[row.enrollment]}
              disabled={sending}
              onChange={(status) => setDraft((current) => ({ ...current, [row.enrollment]: status }))}
            />
            {row.status === null && <span className="sga-table__sub">Sin registro</span>}
          </>
        ),
      }
    : { key: "status", label: "Marca", render: (row) => <Mark status={row.status} /> };

  const success = saved
    ? `Se guardaron los cambios en la asistencia del ${date}.`
    : recorded && !correcting
      ? `Se registró la asistencia del ${date}.`
      : null;
  // Si el 409 dice lo mismo que el motivo, basta con el aviso del motivo.
  const failure = [errors.detail !== recordBlocker && errors.detail, errors.records].filter(Boolean).join(" ");

  return (
    <div className="sga-page">
      {success && (
        <Notice ref={noticeRef} tabIndex={-1} tone="success">
          {success}
        </Notice>
      )}
      <SectionFields section={section} />
      {!canRecord && (
        <Notice tone="info" title={recordBlocker}>
          No se pueden corregir las marcas de esta clase.
        </Notice>
      )}
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="sga-attendance-form">
        <Card
          title={`Clase del ${date}`}
          meta={`Registrada por ${personName(classSession.recorded_by)} el ${formatDateTime(classSession.created_at)} · ${countsLabel(
            counts,
          )}${missing ? ` · ${missing} sin registro` : ""}`}
          actions={
            canRecord &&
            !correcting &&
            students.length > 0 && (
              <Button ref={openerRef} variant="secondary" icon="edit" onClick={startEditing}>
                Corregir marcas
              </Button>
            )
          }
          flush
        >
          <DataTable
            columns={[...STUDENT_COLUMNS, markColumn]}
            rows={students}
            rowKey="enrollment"
            caption={correcting ? `Corregir la asistencia de la clase del ${date}` : `Asistencia de la clase del ${date}`}
            empty="La sección no tiene alumnos inscritos."
          />
        </Card>
        {failure && (
          <Notice ref={errorRef} tabIndex={-1} tone="danger">
            {failure}
          </Notice>
        )}
        {correcting ? (
          <PageActions
            note={
              changes.length === 0
                ? "Ninguna marca cambiada."
                : `${changes.length} ${changes.length === 1 ? "marca cambiada" : "marcas cambiadas"}.`
            }
          >
            <Button type="submit" size="lg" pending={sending}>
              Guardar cambios
            </Button>
            <Button variant="secondary" size="lg" disabled={sending} onClick={stopEditing}>
              Cancelar
            </Button>
          </PageActions>
        ) : (
          back
        )}
      </form>
    </div>
  );
}
