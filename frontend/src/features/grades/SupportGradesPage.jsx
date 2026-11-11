import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, EmptyState, ErrorBlock, LoadingRows, Notice, PageActions, Select, StatusChip } from "../../components/ui";
import { formatGrade, scaleMessage } from "./gradeEntry";
import GradeSheet from "./GradeSheet";
import ReadOnlyNotice, { isEditable } from "./ReadOnlyNotice";

import "./gradeEntry.css";

// Cómo ve el ayudante o corrector cada celda. Una nota oficial (validada por el profesor, la haya
// ingresado él u otra persona) ya no se puede cambiar, ni tampoco una que ingresó otra persona y
// sigue pendiente o rechazada: la API rechazaría todo el envío.
function sheetRow({ enrollment, student }, grade) {
  if (grade?.status === "official") {
    return { enrollment, student, initial: null, locked: true, status: <StatusChip tone="success">Validada</StatusChip> };
  }
  if (grade?.locked) {
    return {
      enrollment,
      student,
      initial: null,
      locked: true,
      status: <StatusChip tone="neutral">Ingresada por otra persona</StatusChip>,
    };
  }
  if (grade?.status === "rejected") {
    return {
      enrollment,
      student,
      initial: null,
      locked: false,
      rejected: true,
      status: (
        <span className="sga-grade-stack">
          <StatusChip tone="danger">Rechazada por el profesor</StatusChip>
          <span className="sga-table__sub">
            Ingresaste <span className="sga-num">{formatGrade(grade.value)}</span> · puedes ingresarla de nuevo
          </span>
        </span>
      ),
    };
  }
  if (grade?.status === "pending") {
    return {
      enrollment,
      student,
      initial: grade.value,
      locked: false,
      status: <StatusChip tone="warning">Pendiente de validación</StatusChip>,
    };
  }
  return { enrollment, student, initial: null, locked: false, status: null };
}

// Notas de una sección de apoyo (E6-08): el Ayudante o Corrector elige una evaluación e ingresa
// las notas de sus alumnos. Quedan pendientes hasta que el profesor las aprueba; la hoja muestra
// las que esta persona ya ingresó con su estado (pendiente o rechazada, que puede reingresar) y
// bloquea las que ya son oficiales o que ingresó otra persona. Si la universidad no usa roles de apoyo (E1-09) o la sección
// está desactivada, solo se consulta.
export default function SupportGradesPage() {
  const { sectionId } = useParams();
  const url = `/api/grades/my-support-sections/${sectionId}/grades/`;
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [selected, setSelected] = useState(null);
  const [saved, setSaved] = useState(0);
  const [success, setSuccess] = useState(null);
  const [reloadError, setReloadError] = useState(null);
  const successRef = useRef(null);

  usePageTitle("Notas de la sección", [
    { label: "Inicio", to: "/inicio" },
    { label: "Secciones de apoyo", to: "/secciones-de-apoyo" },
    { label: "Notas" },
  ]);

  useEffect(() => {
    apiFetch(url)
      .then((loaded) => {
        setData(loaded);
        setLoadError(null);
      })
      .catch((err) =>
        setLoadError({ notFound: err.status === 404, message: err.data?.detail ?? "La sección no existe." }),
      );
  }, [url, attempt]);

  useEffect(() => {
    if (saved > 0) successRef.current?.focus();
  }, [saved]);

  const back = (
    <PageActions>
      <Button variant="secondary" size="lg" icon="arrow-left" to="/secciones-de-apoyo">
        Volver a secciones de apoyo
      </Button>
    </PageActions>
  );

  if (loadError) {
    return (
      <div className="sga-page">
        {loadError.notFound ? (
          <Notice tone="danger">{loadError.message}</Notice>
        ) : (
          <ErrorBlock
            message="No se pudieron cargar las notas."
            onRetry={() => {
              setLoadError(null);
              setAttempt((n) => n + 1);
            }}
          />
        )}
        {back}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Notas">
          <LoadingRows rows={4} columns={3} />
        </Card>
      </div>
    );
  }

  const { enabled, section, scale, evaluations, students, grades } = data;
  const editable = enabled && isEditable(section);
  // La evaluación elegida, o la primera si no hay elección (o ya no existe).
  const evaluation = evaluations.find((item) => item.id === selected) ?? evaluations[0] ?? null;

  async function handleSave(entries) {
    setSuccess(null);
    setReloadError(null);
    try {
      await apiFetch(`/api/grades/my-support-sections/${sectionId}/evaluations/${evaluation.id}/grades/`, {
        method: "PUT",
        body: { grades: entries },
      });
    } catch (err) {
      // 409: una nota se validó o la sección cambió mientras tanto; la recarga lo muestra.
      if (err.status === 409) apiFetch(url).then(setData, () => {});
      throw err;
    }
    setSuccess(
      `Se ${entries.length === 1 ? "envió 1 nota" : `enviaron ${entries.length} notas`} de «${evaluation.name}» al profesor para su validación.`,
    );
    try {
      setData(await apiFetch(url));
    } catch {
      setReloadError("Las notas se guardaron, pero no se pudo recargar la hoja. Recarga la página para ver su estado.");
    }
    setSaved((n) => n + 1);
  }

  const mine = evaluation ? grades.filter((grade) => grade.evaluation === evaluation.id) : [];
  const byEnrollment = new Map(mine.map((grade) => [grade.enrollment, grade]));
  const rows = students.map((item) => sheetRow(item, byEnrollment.get(item.enrollment)));
  const rejected = rows.filter((row) => row.rejected).length;
  const heading = `${section.course.code} · sección ${section.number}`;

  return (
    <div className="sga-page">
      {!enabled && (
        <Notice tone="warning" title="Tu universidad no usa ayudantes ni correctores para ingresar notas.">
          Puedes consultar las notas que ingresaste, pero no ingresar ni cambiar notas.
        </Notice>
      )}
      {enabled && (
        <ReadOnlyNotice section={section}>Puedes consultar las notas que ingresaste, pero no ingresar ni cambiar notas.</ReadOnlyNotice>
      )}
      <Notice tone="info" title="Las notas quedan pendientes hasta que el profesor las apruebe.">
        Mientras tanto, los alumnos no las ven y no entran a su promedio.
      </Notice>
      <div aria-live="polite">
        {success && (
          <Notice ref={successRef} tabIndex={-1} tone="success">
            {success}
          </Notice>
        )}
        {reloadError && <Notice tone="warning">{reloadError}</Notice>}
      </div>
      {evaluations.length === 0 ? (
        <Card title={heading} meta={`${section.course.name} · período ${section.period.code}`}>
          <EmptyState>La sección todavía no tiene evaluaciones.</EmptyState>
        </Card>
      ) : (
        <>
          <Card title={heading} meta={`${section.course.name} · período ${section.period.code}`}>
            <Select
              className="sga-grade-picker"
              label="Evaluación"
              value={String(evaluation.id)}
              onChange={(event) => {
                setSelected(Number(event.target.value));
                setSuccess(null);
                setReloadError(null);
              }}
              options={evaluations.map((item) => ({ value: String(item.id), label: item.name }))}
            />
          </Card>
          {/* Destacado en rojo, pero como estado: no es un error que deba interrumpir al cargar. */}
          {rejected > 0 && (
            <Notice
              tone="danger"
              role="status"
              title={`El profesor rechazó ${rejected === 1 ? "1 nota tuya" : `${rejected} notas tuyas`} de «${evaluation.name}».`}
            >
              No se publican. Puedes ingresarlas de nuevo en la hoja.
            </Notice>
          )}
          <GradeSheet
            key={`${evaluation.id}-${saved}`}
            title={evaluation.name}
            meta={`${students.length} ${students.length === 1 ? "alumno" : "alumnos"}`}
            caption={`Notas de ${evaluation.name}`}
            rows={rows}
            scale={scale}
            readOnly={!editable}
            empty="Esta sección todavía no tiene alumnos inscritos."
            hint={`${scaleMessage(scale)} Puedes escribir 5,5 o 5.5. Solo se envían las notas nuevas o cambiadas.`}
            onSave={handleSave}
          />
        </>
      )}
      {back}
    </div>
  );
}
