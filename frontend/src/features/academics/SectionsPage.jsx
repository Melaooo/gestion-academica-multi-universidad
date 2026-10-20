import { useEffect, useMemo, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import {
  Avatar,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorBlock,
  FilterChips,
  LoadingRows,
  Metric,
  MetricStrip,
  Notice,
  SearchBar,
  StatusChip,
} from "../../components/ui";
import SectionProfessorCell from "./SectionProfessorCell";
import useTeachingStaff from "./useTeachingStaff";

import "./academics.css";

const SECTIONS_URL = "/api/academics/sections/";
const PERIODS_URL = "/api/academics/periods/";
// Valor del chip «Todos» (en el estado de la pantalla, Todos es null).
const ALL = "all";

// Período en que parte la lista (E2-12): el vigente; si no hay, el próximo en comenzar y, si
// tampoco, el último que terminó. Devuelve el código y no el id, porque para el SuperAdmin un
// mismo código existe una vez por universidad. Sin ninguno parte en "Todos" (null). Los
// desactivados quedan fuera solos: la API les pone status "inactive".
function defaultPeriodCode(periods) {
  const current = periods.find((p) => p.status === "current");
  if (current) return current.code;
  const upcoming = periods.filter((p) => p.status === "upcoming");
  if (upcoming.length > 0) return upcoming.reduce((a, b) => (b.start_date < a.start_date ? b : a)).code;
  const finished = periods.filter((p) => p.status === "finished");
  if (finished.length > 0) return finished.reduce((a, b) => (b.end_date > a.end_date ? b : a)).code;
  return null;
}

// Chips de período: uno por cada código con secciones, más el de partida aunque no tenga,
// del más reciente al más antiguo. Se marca "vigente" si ese período lo está.
function periodChips(sections, periods) {
  const codes = new Set(sections.map((s) => s.academic_period.code));
  const startCode = defaultPeriodCode(periods);
  if (startCode) codes.add(startCode);
  const currentCodes = new Set(periods.filter((p) => p.status === "current").map((p) => p.code));
  return [...codes]
    .sort()
    .reverse()
    .map((code) => {
      const count = sections.filter((s) => s.academic_period.code === code).length;
      return { value: code, label: `${code}${currentCodes.has(code) ? " · vigente" : ""} (${count})` };
    });
}

// Mensaje cuando no queda ninguna sección que mostrar, según en qué filtro se vaciaron.
function emptyMessage(sections, inPeriod) {
  if (sections.length === 0) return "No hay secciones registradas.";
  if (inPeriod.length === 0) return "No hay secciones en este período.";
  return "Ninguna sección coincide con la búsqueda.";
}

// Secciones de la carrera (E2-12) con el patrón «directorio» del Figma (J1-01) y la tira de
// métricas de J1-02. Se cargan una vez y se filtran en el navegador: primero por período (parte
// en el vigente) y después por la búsqueda. El SuperAdmin ve las de todas las carreras, con la
// carrera y la universidad. Las desactivadas van aparte, al final.
export default function SectionsPage() {
  const { session } = useOutletContext();
  const isSuperadmin = session.user.roles.includes("superadmin");
  const program = session.user.program;
  const [sections, setSections] = useState(null);
  const [periods, setPeriods] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [periodCode, setPeriodCode] = useState(null);
  const [query, setQuery] = useState("");
  // La planta docente para asignar profesores (E2-15) es solo del Admin de Carrera.
  const { staff, error: staffError } = useTeachingStaff(!isSuperadmin);

  usePageTitle(!isSuperadmin && program ? `Secciones · ${program.name}` : "Secciones", [
    { label: "Inicio", to: "/inicio" },
    { label: "Secciones" },
  ]);

  useEffect(() => {
    Promise.all([apiFetch(SECTIONS_URL), apiFetch(PERIODS_URL)])
      .then(([loadedSections, loadedPeriods]) => {
        setSections(loadedSections);
        setPeriods(loadedPeriods);
        setPeriodCode(defaultPeriodCode(loadedPeriods));
        setError(null);
      })
      .catch(() => setError("No se pudieron cargar las secciones."));
  }, [attempt]);

  // Después de asignar, la fila muestra al profesor nuevo sin volver a pedir la lista.
  function handleAssigned(sectionId, professor) {
    setSections((current) => current.map((s) => (s.id === sectionId ? { ...s, professor } : s)));
  }

  const chips = useMemo(() => (sections && periods ? periodChips(sections, periods) : []), [sections, periods]);

  // Primero el período elegido; las métricas cuentan sobre esto, sin la búsqueda.
  const inPeriod = useMemo(() => {
    if (!sections || periodCode === null) return sections;
    return sections.filter((s) => s.academic_period.code === periodCode);
  }, [sections, periodCode]);

  // Después la búsqueda por sigla o nombre del curso; el orden ya viene de la API.
  const visible = useMemo(() => {
    if (!inPeriod) return inPeriod;
    const q = query.trim().toLowerCase();
    if (!q) return inPeriod;
    return inPeriod.filter((s) => {
      return s.course.code.toLowerCase().includes(q) || s.course.name.toLowerCase().includes(q);
    });
  }, [inPeriod, query]);

  const active = visible?.filter((s) => s.is_active) ?? [];
  const inactive = visible?.filter((s) => !s.is_active) ?? [];
  const activeInPeriod = inPeriod?.filter((s) => s.is_active) ?? [];
  const withoutProfessor = activeInPeriod.filter((s) => !s.professor).length;
  const inactiveCount = (inPeriod?.length ?? 0) - activeInPeriod.length;
  // Con "Todos" se mezclan períodos, así que la tabla muestra de cuál es cada sección.
  const showPeriod = periodCode === null;
  const loading = !inPeriod && !error;

  const tableProps = { isSuperadmin, showPeriod, staff, onAssigned: handleAssigned };

  return (
    <div className="sga-page">
      <MetricStrip>
        <Metric label="Secciones" value={activeInPeriod.length} caption="activas" loading={loading} />
        <Metric
          label="Sin profesor"
          value={withoutProfessor}
          caption="por asignar"
          tone={withoutProfessor > 0 ? "warning" : undefined}
          loading={loading}
        />
        <Metric label="Desactivadas" value={inactiveCount} caption="fuera de la oferta" loading={loading} />
      </MetricStrip>
      <SearchBar
        label="Buscar secciones"
        placeholder="Buscar por sigla o nombre del curso…"
        value={query}
        onChange={setQuery}
      />
      {sections && (
        <FilterChips
          label="Período"
          value={periodCode ?? ALL}
          onChange={(value) => setPeriodCode(value === ALL ? null : value)}
          options={[{ value: ALL, label: `Todos (${sections.length})` }, ...chips]}
        />
      )}
      {staffError && <Notice tone="danger">{staffError}</Notice>}
      {error && (
        <ErrorBlock
          message={error}
          onRetry={() => {
            setError(null);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {loading && (
        <Card>
          <LoadingRows rows={4} columns={5} />
        </Card>
      )}
      {visible?.length === 0 && <EmptyState>{emptyMessage(sections, inPeriod)}</EmptyState>}
      {visible?.length > 0 && active.length === 0 && <EmptyState>No hay secciones activas que mostrar.</EmptyState>}
      {active.length > 0 && (
        <Card flush title="Secciones activas" meta={`${active.length} de ${activeInPeriod.length} secciones`}>
          <SectionsTable sections={active} {...tableProps} />
        </Card>
      )}
      {inactive.length > 0 && (
        <Card flush title="Desactivadas" meta={`${inactive.length} de ${inactiveCount} secciones`} className="sga-academics-inactive">
          <SectionsTable sections={inactive} {...tableProps} />
        </Card>
      )}
    </div>
  );
}

// Una tabla de secciones. El Admin de Carrera tiene al final la columna Acciones, con el botón
// "Asignar" o "Cambiar" profesor (E2-15) y el enlace a los alumnos de la sección (E2-16 y E2-17);
// el SuperAdmin no la ve, porque la planta docente y las inscripciones son de cada Admin de Carrera.
// Los cupos no limitan la inscripción (E2-16), así que la lista no cuenta los inscritos.
function SectionsTable({ sections, isSuperadmin, showPeriod, staff, onAssigned }) {
  const columns = [
    {
      key: "code",
      label: "Sigla",
      render: (section) => (
        <Link className="sga-link" to={`/cursos/${section.course.id}`}>
          {section.course.code}
        </Link>
      ),
    },
    { key: "course", label: "Curso", render: (section) => section.course.name },
    { key: "number", label: "Sección", render: (section) => section.number },
    ...(showPeriod ? [{ key: "period", label: "Período", render: (section) => section.academic_period.code }] : []),
    ...(isSuperadmin
      ? [
          { key: "program", label: "Carrera", render: (section) => section.program.name },
          { key: "university", label: "Universidad", render: (section) => section.university.name },
        ]
      : []),
    {
      key: "professor",
      label: "Profesor",
      render: (section) =>
        section.professor ? (
          <span className="sga-table__cell-main">
            <Avatar name={section.professor.full_name} size="sm" />
            {section.professor.full_name}
          </span>
        ) : (
          <span className="sga-table__sub">Sin asignar</span>
        ),
    },
    { key: "capacity", label: "Cupos", align: "right", render: (section) => section.capacity },
    {
      key: "status",
      label: "Estado",
      render: (section) => (
        <span className="sga-academics-inline">
          <StatusChip tone={section.is_active ? "success" : "neutral"}>{section.is_active ? "Activa" : "Desactivada"}</StatusChip>
          {!section.course.is_active && <StatusChip tone="warning">Curso desactivado</StatusChip>}
        </span>
      ),
    },
    ...(isSuperadmin
      ? []
      : [
          {
            key: "actions",
            label: "Acciones",
            align: "right",
            render: (section) => (
              <div className="sga-table__actions">
                <SectionProfessorCell
                  section={section}
                  staff={staff}
                  onAssigned={(professor) => onAssigned(section.id, professor)}
                />
                <Button
                  variant="ghost"
                  to={`/secciones/${section.id}/alumnos`}
                  aria-label={`Alumnos de ${section.course.code} · sección ${section.number}`}
                >
                  Alumnos
                </Button>
              </div>
            ),
          },
        ]),
  ];

  return <DataTable columns={columns} rows={sections} caption="Secciones" />;
}
