import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, ErrorBlock, LoadingRows, Notice, PageActions, StatusChip } from "../../components/ui";
import { formatGrade, scaleMessage } from "./gradeEntry";
import GradeSheet from "./GradeSheet";
import ReadOnlyNotice, { isEditable } from "./ReadOnlyNotice";

const STATUS = {
  official: { tone: "success", label: "Oficial" },
  pending: { tone: "warning", label: "Pendiente" },
  rejected: { tone: "danger", label: "Rechazada" },
};

// El estado de la nota actual de un alumno. Una pendiente o rechazada dice qué nota y quién la
// ingresó: su valor no va en el campo, para que guardar no la apruebe sin querer.
function GradeStatus({ grade }) {
  const { tone, label } = STATUS[grade.status];
  return (
    <span className="sga-grade-stack">
      <StatusChip tone={tone}>{label}</StatusChip>
      {grade.status !== "official" && (
        <span className="sga-table__sub">
          <span className="sga-num">{formatGrade(grade.value)}</span> · ingresada por {grade.entered_by.full_name}
        </span>
      )}
    </span>
  );
}

// Notas de una evaluación del Profesor (E6-06): un campo por alumno inscrito. Lo que guarda
// queda oficial y reemplaza la nota pendiente o rechazada de un ayudante o corrector. En una
// sección desactivada o con el acta cerrada se consultan, pero no se cambian (la API responde 409).
// Cambiar una nota que ya era oficial pide un motivo en esa fila, que queda en su historial (E7-01). Si la sección
// o la evaluación no son suyas, la API responde 404.
export default function GradeEntryPage() {
  const { sectionId, evaluationId } = useParams();
  const url = `/api/grades/my-sections/${sectionId}/evaluations/${evaluationId}/grades/`;
  const evaluationsPath = `/mis-secciones/${sectionId}/evaluaciones`;
  const [data, setData] = useState(null);
  // { notFound, message } si la carga falla: lo que no existe no se reintenta.
  const [loadError, setLoadError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  // Cambia al guardar: la hoja se monta de nuevo con lo que quedó guardado.
  const [saved, setSaved] = useState(0);
  const [success, setSuccess] = useState(null);
  const successRef = useRef(null);

  usePageTitle("Ingresar notas", [
    { label: "Inicio", to: "/inicio" },
    { label: "Mis secciones", to: "/mis-secciones" },
    { label: "Evaluaciones", to: evaluationsPath },
    { label: "Notas" },
  ]);

  useEffect(() => {
    apiFetch(url)
      .then((loaded) => {
        setData(loaded);
        setLoadError(null);
      })
      .catch((err) =>
        setLoadError({ notFound: err.status === 404, message: err.data?.detail ?? "La evaluación no existe." }),
      );
  }, [url, attempt]);

  // Tras guardar, la hoja se monta de nuevo: el foco pasa al mensaje para no perderse.
  useEffect(() => {
    if (saved > 0) successRef.current?.focus();
  }, [saved]);

  async function handleSave(grades) {
    setSuccess(null);
    // La hoja pone el motivo solo en las notas oficiales que cambian de valor.
    const modified = grades.filter((grade) => grade.reason).length;
    try {
      const sheet = await apiFetch(url, { method: "PUT", body: { grades } });
      setData(sheet);
      const saved = grades.length === 1 ? "Se guardó 1 nota como oficial." : `Se guardaron ${grades.length} notas como oficiales.`;
      setSuccess(
        modified > 0
          ? `${saved} ${modified === 1 ? "La nota modificada quedó" : `Las ${modified} notas modificadas quedaron`} en el historial con su motivo.`
          : saved,
      );
      setSaved((n) => n + 1);
    } catch (err) {
      // 409: la sección se desactivó o el acta se cerró mientras tanto; la recarga la deja de solo lectura.
      if (err.status === 409) apiFetch(url).then(setData, () => {});
      throw err;
    }
  }

  const back = (
    <PageActions>
      <Button variant="secondary" size="lg" icon="arrow-left" to={evaluationsPath}>
        Volver a evaluaciones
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

  const { section, evaluation, scale, students } = data;
  const active = isEditable(section);
  const rows = students.map(({ enrollment, student, grade }) => ({
    enrollment,
    student,
    initial: grade?.status === "official" ? grade.value : null,
    official: grade?.status === "official",
    locked: false,
    status: grade ? <GradeStatus grade={grade} /> : null,
  }));
  const pendingPath = `/mis-secciones/${sectionId}/notas-pendientes`;

  return (
    <div className="sga-page">
      {active ? (
        <Notice
          tone="info"
          title="Las notas que guardas quedan oficiales."
          action={
            <Button variant="ghost" to={pendingPath}>
              Notas pendientes
            </Button>
          }
        />
      ) : (
        <ReadOnlyNotice section={section} />
      )}
      <div aria-live="polite">
        {success && (
          <Notice ref={successRef} tabIndex={-1} tone="success">
            {success}
          </Notice>
        )}
      </div>
      <GradeSheet
        key={saved}
        title={evaluation.name}
        meta={`${section.course.code} · sección ${section.number} · ${section.course.name} · período ${
          section.period.code
        } · ${students.length} ${students.length === 1 ? "alumno" : "alumnos"}`}
        caption={`Notas de ${evaluation.name}`}
        rows={rows}
        scale={scale}
        readOnly={!active}
        empty="Esta sección todavía no tiene alumnos inscritos."
        hint={`${scaleMessage(scale)} Puedes escribir 5,5 o 5.5. Solo se guardan las notas nuevas o cambiadas; un campo en blanco no borra la nota guardada.`}
        askReason
        onSave={handleSave}
      />
      {back}
    </div>
  );
}
