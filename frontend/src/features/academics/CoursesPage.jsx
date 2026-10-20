import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useOutletContext } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorBlock,
  LoadingRows,
  Metric,
  MetricStrip,
  Notice,
  SearchBar,
  StatusChip,
} from "../../components/ui";

import "./academics.css";

const COURSES_URL = "/api/academics/courses/";

// Cursos (E2-06), con el patrón «directorio» del Figma (J1-01) y la tira de métricas de J1-02.
// El SuperAdmin ve los de todas las universidades, así que además ve la carrera, la
// facultad y la universidad de cada uno; el Admin de Carrera ve solo los de su carrera.
// Los desactivados van aparte, al final, para no confundirlos con la oferta vigente.
// Si se llega después de eliminar un curso (nota `deleted`, E2-08), muestra el aviso.
export default function CoursesPage() {
  const { session } = useOutletContext();
  const justDeleted = useLocation().state?.deleted;
  const isSuperadmin = session.user.roles.includes("superadmin");
  const program = session.user.program;
  const [courses, setCourses] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");

  usePageTitle(!isSuperadmin && program ? `Cursos · ${program.name}` : "Cursos", [
    { label: "Inicio", to: "/inicio" },
    { label: "Cursos" },
  ]);

  useEffect(() => {
    apiFetch(COURSES_URL)
      .then((data) => {
        setCourses(data);
        setError(null);
      })
      .catch(() => setError("No se pudieron cargar los cursos."));
  }, [attempt]);

  // La búsqueda compara la sigla y el nombre; el orden por sigla ya viene de la API.
  const visible = useMemo(() => {
    if (!courses) return courses;
    const q = query.trim().toLowerCase();
    if (!q) return courses;
    return courses.filter((c) => c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q));
  }, [courses, query]);

  const active = visible?.filter((c) => c.is_active) ?? [];
  const inactive = visible?.filter((c) => !c.is_active) ?? [];
  // Las métricas cuentan sobre todos los cursos, no sobre los que deja la búsqueda.
  const inactiveCount = courses ? courses.filter((c) => !c.is_active).length : 0;

  return (
    <div className="sga-page">
      {justDeleted && <Notice tone="success" title="Curso eliminado." />}
      <MetricStrip>
        <Metric label="Cursos" value={courses ? courses.length - inactiveCount : null} caption="activos" loading={!courses} />
        <Metric label="Desactivados" value={courses ? inactiveCount : null} caption="fuera de la oferta" loading={!courses} />
      </MetricStrip>
      <SearchBar
        label="Buscar cursos"
        placeholder="Buscar por sigla o nombre…"
        value={query}
        onChange={setQuery}
        actions={
          <Button to="/cursos/nuevo" icon="plus">
            Nuevo curso
          </Button>
        }
      />
      {error && (
        <ErrorBlock
          message={error}
          onRetry={() => {
            setError(null);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {visible === null && !error && (
        <Card>
          <LoadingRows rows={4} columns={4} />
        </Card>
      )}
      {visible?.length === 0 && (
        <EmptyState>{courses.length === 0 ? "No hay cursos registrados." : "Ningún curso coincide con la búsqueda."}</EmptyState>
      )}
      {visible?.length > 0 && active.length === 0 && <EmptyState>No hay cursos activos que mostrar.</EmptyState>}
      {active.length > 0 && (
        <Card flush title="Cursos activos" meta={`${active.length} de ${courses.length - inactiveCount} cursos`}>
          <CoursesTable courses={active} isSuperadmin={isSuperadmin} />
        </Card>
      )}
      {inactive.length > 0 && (
        <Card flush title="Desactivados" meta={`${inactive.length} de ${inactiveCount} cursos`} className="sga-academics-inactive">
          <CoursesTable courses={inactive} isSuperadmin={isSuperadmin} />
        </Card>
      )}
    </div>
  );
}

// Una tabla de cursos. Las secciones de cada curso no vienen en esta lista: se ven en su detalle.
function CoursesTable({ courses, isSuperadmin }) {
  const columns = [
    {
      key: "code",
      label: "Sigla",
      render: (course) => (
        <Link className="sga-link" to={`/cursos/${course.id}`}>
          {course.code}
        </Link>
      ),
    },
    { key: "name", label: "Nombre", render: (course) => <span className="sga-table__cell-main">{course.name}</span> },
    ...(isSuperadmin
      ? [
          { key: "program", label: "Carrera", render: (course) => course.program.name },
          { key: "faculty", label: "Facultad", render: (course) => course.faculty.name },
          { key: "university", label: "Universidad", render: (course) => course.university.name },
        ]
      : []),
    {
      key: "status",
      label: "Estado",
      render: (course) => (
        <StatusChip tone={course.is_active ? "success" : "neutral"}>{course.is_active ? "Activo" : "Desactivado"}</StatusChip>
      ),
    },
    {
      key: "actions",
      label: "Acciones",
      align: "right",
      render: (course) => (
        <div className="sga-table__actions">
          <Button variant="ghost" to={`/cursos/${course.id}`} aria-label={`Ver ${course.code}`}>
            Ver
          </Button>
          {course.is_active && (
            <Button variant="ghost" to={`/cursos/${course.id}/editar`} aria-label={`Editar ${course.code}`}>
              Editar
            </Button>
          )}
        </div>
      ),
    },
  ];

  return <DataTable columns={columns} rows={courses} caption="Cursos" />;
}
