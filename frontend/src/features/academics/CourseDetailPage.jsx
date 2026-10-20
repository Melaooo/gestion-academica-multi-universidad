import { useEffect, useId, useState } from "react";
import { useLocation, useNavigate, useOutletContext, useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import {
  Button,
  Card,
  EmptyState,
  ErrorBlock,
  LoadingRows,
  Metric,
  MetricStrip,
  Notice,
  PageActions,
} from "../../components/ui";
import SectionsTable, { AddSectionControl } from "./SectionsTable";
import useConfirmation from "./useConfirmation";

import "./academics.css";

// Mes de una fecha de la API (AAAA-MM-DD), con mayúscula inicial como en el Figma. La fecha se
// lee en UTC, que es como la interpreta Date, para no correrla de mes por la zona horaria.
const MONTH = new Intl.DateTimeFormat("es-CL", { month: "long", timeZone: "UTC" });

function monthName(date) {
  const name = MONTH.format(new Date(date));
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// Período como en el Figma: "2026-20 · Agosto – Diciembre 2026".
function formatPeriod({ code, start_date, end_date }) {
  const startYear = start_date.slice(0, 4);
  const endYear = end_date.slice(0, 4);
  const start = monthName(start_date);
  const end = `${monthName(end_date)} ${endYear}`;
  const range = startYear === endYear ? `${start} – ${end}` : `${start} ${startYear} – ${end}`;
  return `${code} · ${range}`;
}

// Aviso posterior a crear el curso: cuántas secciones se crearon y en qué período (E2-11).
function sectionsSummary(sections) {
  if (sections.length === 0) {
    return "El curso no tiene secciones.";
  }
  const created = sections.length === 1 ? "Se creó 1 sección" : `Se crearon ${sections.length} secciones`;
  return `${created} en el período ${sections[0].academic_period.code}.`;
}

// Un valor que falta se escribe con un guion gris (DESIGN.md §7).
function orDash(value) {
  return value ?? <span className="sga-dash">—</span>;
}

// Detalle de un curso (E2-05) con el patrón «ficha» del Figma (J1-05 «Curso creado y asignado»):
// aviso, métricas, «Resumen del curso» campo/valor y las secciones. Si se llega recién creado
// (nota `created`), muestra el aviso de éxito y el botón para crear otro; si se vuelve de
// editarlo (nota `edited`, E2-07), el aviso de que se editó. "Editar" solo aparece si el curso
// está activo. Junto a él, el curso se desactiva, se reactiva o se elimina (E2-08); eliminar solo
// se puede con el curso desactivado y, si la API lo rechaza, se muestra su mensaje.
// Las métricas y el período muestran la sección 1, que es a la que se llega después de crear
// un curso con sus secciones (E2-11).
export default function CourseDetailPage() {
  const { id } = useParams();
  const courseUrl = `/api/academics/courses/${id}/`;
  const [course, setCourse] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  // El mensaje de la API si falla desactivar, reactivar o eliminar; aparte del error de carga.
  const [actionError, setActionError] = useState(null);
  // Mientras una acción está en curso, sus botones se deshabilitan para evitar el doble clic.
  const [busy, setBusy] = useState(false);
  const [confirmation, ask] = useConfirmation();
  const deleteHintId = useId();
  const location = useLocation();
  const navigate = useNavigate();
  const { session } = useOutletContext();
  // El traspaso es del Admin de Carrera: la API responde 403 al SuperAdmin, que sí puede ver el curso.
  const canTransfer = session.user.roles.includes("program_admin");
  // Editar y agregar secciones (E2-13) también lo puede el SuperAdmin.
  const canEdit = canTransfer || session.user.roles.includes("superadmin");
  const justCreated = location.state?.created;
  const justEdited = location.state?.edited;
  const firstSection = course?.sections.find((section) => section.number === 1);
  // Activo si el curso y su sección 1 lo están; un curso sin secciones depende solo de sí mismo.
  const isActive = course?.is_active && (!firstSection || firstSection.is_active);

  usePageTitle(course ? `${course.code} · ${course.name}` : "Curso", [
    { label: "Inicio", to: "/inicio" },
    { label: "Cursos", to: "/cursos" },
    { label: course ? course.code : "…" },
  ]);

  useEffect(() => {
    apiFetch(courseUrl)
      .then((data) => {
        setCourse(data);
        setError(null);
      })
      .catch((err) => setError({ notFound: err.status === 404 }));
  }, [courseUrl, attempt]);

  // Al editar o agregar una sección, la API la responde tal como viene en `sections`.
  function handleEdited(section) {
    setCourse((current) => ({
      ...current,
      sections: current.sections.map((s) => (s.id === section.id ? section : s)),
    }));
  }

  function handleAdded(section) {
    setCourse((current) => ({ ...current, sections: [...current.sections, section] }));
  }

  function handleDeleted(sectionId) {
    setCourse((current) => ({ ...current, sections: current.sections.filter((s) => s.id !== sectionId) }));
  }

  // Después de traspasar una sección, solo cambia su profesor: lo demás del curso sigue igual.
  function handleTransferred(sectionId, professor) {
    setCourse((current) => ({
      ...current,
      sections: current.sections.map((s) => (s.id === sectionId ? { ...s, professor } : s)),
    }));
  }

  // Muestra el detail de la API si la acción falla.
  async function run(action) {
    setActionError(null);
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setActionError(err.data?.detail ?? "No se pudo completar la acción.");
    } finally {
      setBusy(false);
    }
  }

  // Desactivar y reactivar responden el curso con sus secciones: se reemplaza tal cual.
  function deactivate() {
    ask({
      title: `Desactivar ${course.code}`,
      description: `¿Desactivar ${course.code} · ${course.name}? No se podrán crear secciones nuevas; las que ya tiene siguen activas.`,
      confirmLabel: "Desactivar curso",
      onConfirm: () =>
        run(async () => {
          setCourse(await apiFetch(`${courseUrl}deactivate/`, { method: "POST" }));
        }),
    });
  }

  function activate() {
    run(async () => {
      setCourse(await apiFetch(`${courseUrl}activate/`, { method: "POST" }));
    });
  }

  // Un curso con secciones o syllabus no se puede eliminar: la API responde 409 y su
  // mensaje queda en la página.
  function remove() {
    ask({
      title: `Eliminar ${course.code}`,
      description: `¿Eliminar ${course.code} · ${course.name}? Esta acción no se puede deshacer.`,
      confirmLabel: "Eliminar curso",
      onConfirm: () =>
        run(async () => {
          await apiFetch(courseUrl, { method: "DELETE" });
          navigate("/cursos", { state: { deleted: true } });
        }),
    });
  }

  // Un curso que no existe no se reintenta; un fallo de red o del servidor, sí.
  if (error) {
    return (
      <div className="sga-page">
        {error.notFound ? (
          <Notice tone="danger">El curso no existe.</Notice>
        ) : (
          <ErrorBlock
            message="No se pudo cargar el curso."
            onRetry={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
          />
        )}
      </div>
    );
  }

  if (!course) {
    return (
      <div className="sga-page">
        <MetricStrip>
          <Metric label="Sigla" loading />
          <Metric label="Cupos" loading />
          <Metric label="Estado" loading />
        </MetricStrip>
        <Card title="Resumen del curso">
          <LoadingRows rows={5} columns={2} />
        </Card>
      </div>
    );
  }

  // El profesor asignado es el de la sección 1.
  const summary = [
    { id: "name", field: "Nombre", value: course.name },
    { id: "program", field: "Carrera", value: course.program.name },
    { id: "faculty", field: "Facultad", value: course.faculty.name },
    { id: "professor", field: "Profesor asignado", value: firstSection?.professor?.full_name },
    { id: "period", field: "Período", value: firstSection ? formatPeriod(firstSection.academic_period) : null },
  ];

  return (
    <div className="sga-page">
      {justCreated && <Notice tone="success" title="Curso creado correctamente">{sectionsSummary(course.sections)}</Notice>}
      {justEdited && <Notice tone="success" title="Curso editado." />}
      <MetricStrip>
        <Metric label="Sigla" value={course.code} caption={firstSection ? `Sección ${firstSection.number}` : "Sin secciones"} />
        <Metric
          label="Cupos"
          value={orDash(firstSection?.capacity)}
          caption={firstSection ? `de la sección ${firstSection.number}` : undefined}
        />
        <Metric
          label="Estado"
          value={isActive ? "Activo" : "Desactivado"}
          tone={isActive ? "success" : undefined}
          caption={firstSection?.academic_period.code}
        />
      </MetricStrip>
      {actionError && <Notice tone="danger">{actionError}</Notice>}
      <Card
        title="Resumen del curso"
        actions={
          <>
            {course.is_active && (
              <Button variant="secondary" icon="edit" to={`/cursos/${id}/editar`}>
                Editar
              </Button>
            )}
            {course.is_active ? (
              <Button variant="secondary" disabled={busy} onClick={deactivate}>
                Desactivar
              </Button>
            ) : (
              <Button variant="secondary" disabled={busy} onClick={activate}>
                Reactivar
              </Button>
            )}
            <Button
              variant="danger"
              disabled={busy || course.is_active}
              title={course.is_active ? "Primero desactívalo para poder eliminarlo." : undefined}
              aria-describedby={course.is_active ? deleteHintId : undefined}
              onClick={remove}
            >
              Eliminar
            </Button>
            {course.is_active && (
              <span className="sga-sr-only" id={deleteHintId}>
                Primero desactívalo para poder eliminarlo.
              </span>
            )}
          </>
        }
      >
        {/* Tabla campo/valor: cada campo es el encabezado de su fila. */}
        <div className="sga-table-wrap">
          <table className="sga-table sga-academics-summary">
            <caption className="sga-sr-only">Resumen del curso</caption>
            <thead>
              <tr>
                <th scope="col" style={{ width: "40%" }}>
                  Campo
                </th>
                <th scope="col">Valor</th>
              </tr>
            </thead>
            <tbody>
              {summary.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.field}</th>
                  <td>{orDash(row.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card
        title="Secciones"
        meta={course.sections.length > 0 ? `${course.sections.length} en el curso` : undefined}
      >
        {course.sections.length > 0 ? (
          <div className="sga-page__section">
            <SectionsTable
              sections={course.sections}
              canTransfer={canTransfer}
              onTransferred={handleTransferred}
              canEdit={canEdit}
              onEdited={handleEdited}
              onDeleted={handleDeleted}
            />
            {/* Un curso desactivado no admite secciones nuevas: la API respondería 409. */}
            {canEdit && course.is_active && (
              <div>
                <AddSectionControl courseId={course.id} defaultCapacity={firstSection?.capacity} onAdded={handleAdded} />
              </div>
            )}
          </div>
        ) : (
          // Sin sección 1 la API no sabe en qué período agregar una sección (409).
          <EmptyState>
            El curso no tiene secciones. Ya no se le pueden agregar; si se creó por error, se puede eliminar.
          </EmptyState>
        )}
      </Card>
      {justCreated && (
        <PageActions>
          <Button size="lg" to="/cursos">
            Ir a cursos
          </Button>
          <Button variant="secondary" size="lg" to="/cursos/nuevo">
            Crear otro curso
          </Button>
        </PageActions>
      )}
      {confirmation}
    </div>
  );
}
