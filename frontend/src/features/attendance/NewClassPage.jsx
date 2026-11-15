import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, DataTable, ErrorBlock, Field, FormGrid, LoadingRows, Notice, PageActions } from "../../components/ui";
import { useErrorFocus } from "../academics/focus";
import { apiMessages } from "../grades/format";
import { getSectionAttendance, recordClass } from "./api";
import { dateBounds, formatDate, personName, todayInChile } from "./format";
import MarkPicker from "./MarkPicker";
import SectionFields, { attendanceBreadcrumb } from "./SectionFields";
import "./attendance.css";

// Lo que dice la API cuando no guarda: el error de la fecha, el de las marcas y uno general (409 si
// la sección dejó de recibir clases, 404 si ya no es del profesor).
function submitErrors(err) {
  const data = err.data ?? {};
  const errors = {
    date: data.date ? apiMessages(data.date).join(" ") : null,
    records: data.records ? apiMessages(data.records).join(" ") : null,
    detail: data.detail ?? null,
  };
  if (!errors.date && !errors.records && !errors.detail) errors.detail = "No se pudo registrar la asistencia.";
  return errors;
}

// Registrar la asistencia de una clase (E5-01): la fecha y la marca de cada alumno inscrito. Todos
// parten sin marca y no se envía mientras falte alguno. La fecha parte en hoy y debe estar dentro
// del período, sin pasar de hoy; una fecha que ya tiene clase la rechaza la API, porque sus marcas
// se corrigen desde la clase (E5-03). Al guardar, lleva al detalle de la clase con lo que quedó guardado.
export default function NewClassPage() {
  const { sectionId } = useParams();
  const navigate = useNavigate();
  const listPath = `/mis-cursos/${sectionId}/asistencia`;
  const [today] = useState(todayInChile);
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  // La fecha elegida; null hasta que llega el período.
  const [date, setDate] = useState(null);
  // La marca de cada alumno, por inscripción.
  const [marks, setMarks] = useState({});
  // { date, records, detail }: lo que impidió guardar.
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const { formRef, errorRef, focusError } = useErrorFocus();

  // Las marcas quedan por inscripción, así que recargar la lista (por ejemplo, si se inscribió
  // alguien mientras tanto) conserva las ya elegidas.
  const load = useCallback(
    () =>
      getSectionAttendance(sectionId)
        .then((result) => {
          setData(result);
          setLoadError(null);
          setDate((current) => current ?? dateBounds(result.section.period, today).initial);
        })
        .catch((err) => setLoadError(err)),
    [sectionId, today],
  );

  useEffect(() => {
    load();
  }, [load]);

  usePageTitle("Registrar clase", attendanceBreadcrumb(sectionId, data?.section.course, "Registrar clase"));

  async function handleSubmit(event) {
    event.preventDefault();
    const missing = data.students.filter((row) => !marks[row.enrollment]);
    if (missing.length > 0) {
      setErrors({ records: `Falta la marca de: ${missing.map((row) => personName(row.student)).join(", ")}.` });
      focusError();
      return;
    }
    setSending(true);
    setErrors({});
    try {
      const saved = await recordClass(sectionId, {
        date,
        records: data.students.map((row) => ({ enrollment: row.enrollment, status: marks[row.enrollment] })),
      });
      navigate(`${listPath}/${saved.class_session.id}`, { state: { recorded: true } });
    } catch (err) {
      setErrors(submitErrors(err));
      setSending(false);
      // Si cambiaron los inscritos o la sección dejó de recibir clases, la lista se actualiza.
      if (err.data?.records || err.status === 409) load();
      focusError();
    }
  }

  const back = (
    <PageActions>
      <Button variant="secondary" size="lg" icon="arrow-left" to={listPath}>
        Volver a la asistencia
      </Button>
    </PageActions>
  );

  if (loadError && !data) {
    return (
      <div className="sga-page">
        {loadError.status === 404 ? (
          <Notice tone="danger">{loadError.data?.detail ?? "La sección no existe."}</Notice>
        ) : (
          <ErrorBlock message={loadError.data?.detail ?? "No se pudo cargar la sección."} onRetry={load} />
        )}
        {back}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Alumnos">
          <LoadingRows rows={4} columns={2} />
        </Card>
      </div>
    );
  }

  const { section, can_record: canRecord, record_blocker: recordBlocker, students } = data;

  if (!canRecord || students.length === 0) {
    return (
      <div className="sga-page">
        <SectionFields section={section} />
        {/* Si el 409 dice lo mismo que el motivo, basta con el aviso del motivo. */}
        {errors.detail && errors.detail !== recordBlocker && <Notice tone="danger">{errors.detail}</Notice>}
        <Notice tone="info" title={canRecord ? undefined : recordBlocker}>
          {!canRecord
            ? "No se pueden registrar clases en esta sección."
            : "La sección no tiene alumnos inscritos. Podrás registrar la asistencia cuando tenga alumnos."}
        </Notice>
        {back}
      </div>
    );
  }

  const bounds = dateBounds(section.period, today);
  const missingCount = students.filter((row) => !marks[row.enrollment]).length;
  const columns = [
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
    {
      key: "mark",
      label: "Marca",
      render: (row) => (
        <MarkPicker
          enrollment={row.enrollment}
          name={personName(row.student)}
          value={marks[row.enrollment]}
          disabled={sending}
          onChange={(status) => setMarks((current) => ({ ...current, [row.enrollment]: status }))}
        />
      ),
    },
  ];

  return (
    <div className="sga-page">
      <SectionFields section={section} />
      {/* noValidate: los errores de la fecha los explica la API, en español y junto al campo. */}
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="sga-attendance-form">
        <Card title="Clase">
          <FormGrid>
            <Field
              label="Fecha de la clase"
              type="date"
              name="date"
              value={date ?? ""}
              min={bounds.min}
              max={bounds.max}
              required
              disabled={sending}
              error={errors.date}
              hint={`Dentro del período ${section.period.code}, del ${formatDate(section.period.start_date)} al ${formatDate(
                bounds.max,
              )}. Una fecha que ya tiene clase no se puede volver a registrar.`}
              onChange={(event) => setDate(event.target.value)}
            />
          </FormGrid>
        </Card>
        <Card
          title="Alumnos"
          meta={`${students.length} ${students.length === 1 ? "alumno inscrito" : "alumnos inscritos"}`}
          flush
        >
          <DataTable
            columns={columns}
            rows={students}
            rowKey="enrollment"
            caption="Marca de asistencia de cada alumno inscrito"
          />
        </Card>
        {(errors.records || errors.detail) && (
          <Notice ref={errorRef} tabIndex={-1} tone="danger">
            {[errors.detail, errors.records].filter(Boolean).join(" ")}
          </Notice>
        )}
        <PageActions
          note={
            missingCount === 0
              ? "Todos los alumnos tienen marca."
              : `${missingCount === 1 ? "Falta" : "Faltan"} ${missingCount} de ${students.length} alumnos por marcar.`
          }
        >
          <Button type="submit" size="lg" pending={sending}>
            Guardar asistencia
          </Button>
          <Button variant="secondary" size="lg" to={listPath}>
            Cancelar
          </Button>
        </PageActions>
      </form>
    </div>
  );
}
