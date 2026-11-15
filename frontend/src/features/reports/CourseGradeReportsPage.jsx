import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import {
  Card,
  DataTable,
  EmptyState,
  ErrorBlock,
  LoadingRows,
  SearchBar,
} from "../../components/ui";
import ScopeFilters from "./ScopeFilters";
import { usePeriodFilter } from "./usePeriodFilter";

const COURSES_URL = "/api/reports/faculty/courses/";

// Cursos de la facultad del Admin de Facultad para elegir cuál reportar (E10-04). Se acota al período
// elegido (punto 17): solo salen los cursos con alguna sección en él, y el período viaja en la URL
// para que el reporte del curso lo conserve.
export default function CourseGradeReportsPage() {
  const { periods, period, setPeriod, apiQuery, linkQuery, loadError, retry, attempt } = usePeriodFilter("faculty");
  const [courses, setCourses] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState("");

  usePageTitle("Reportes de notas", [
    { label: "Inicio", to: "/inicio" },
    { label: "Reportes de notas" },
  ]);

  useEffect(() => {
    // Sin saber el período (los períodos aún no llegan) no se piden datos: serían los del período equivocado.
    if (period === null) return undefined;

    // Si el usuario cambia el período antes de que llegue la respuesta, la anterior se descarta.
    let current = true;
    apiFetch(`${COURSES_URL}${apiQuery}`)
      .then((data) => {
        if (!current) return;
        setCourses(data);
        setError(null);
      })
      .catch((failure) => {
        if (current) setError(failure);
      });
    return () => {
      current = false;
    };
  }, [period, apiQuery, attempt]);

  const visibleCourses = useMemo(() => {
    if (!courses) return [];

    const normalizedQuery = query.trim().toLowerCase();

    if (!normalizedQuery) return courses;

    return courses.filter(
      (course) =>
        course.code.toLowerCase().includes(normalizedQuery) ||
        course.name.toLowerCase().includes(normalizedQuery) ||
        course.program.name.toLowerCase().includes(normalizedQuery),
    );
  }, [courses, query]);

  function reload() {
    setError(null);
    retry();
  }

  const failure = loadError ?? error;
  const reportLink = (course) => `/reportes/notas/cursos/${course.id}${linkQuery}`;

  const columns = [
    {
      key: "code",
      label: "Sigla",
      render: (course) => (
        <Link className="sga-link" to={reportLink(course)}>
          {course.code}
        </Link>
      ),
    },
    {
      key: "name",
      label: "Curso",
    },
    {
      key: "program",
      label: "Carrera",
      render: (course) => course.program.name,
    },
    {
      key: "actions",
      label: "Acciones",
      render: (course) => (
        <div className="sga-table__actions">
          <Link className="sga-button sga-button--ghost" to={reportLink(course)}>
            Ver reporte
          </Link>
        </div>
      ),
    },
  ];

  return (
    <div className="sga-page">
      <ScopeFilters periods={periods} period={period ?? ""} onPeriodChange={setPeriod} allowAll={false} />
      <SearchBar
        label="Buscar cursos"
        placeholder="Buscar por sigla, nombre o carrera…"
        value={query}
        onChange={setQuery}
      />

      {failure && (
        <Card>
          <ErrorBlock
            message={
              failure.status === 403
                ? "No tienes autorización para consultar reportes de notas."
                : "No se pudieron cargar los cursos."
            }
            onRetry={failure.status === 403 ? undefined : reload}
          />
        </Card>
      )}

      {!courses && !failure && (
        <Card>
          <LoadingRows rows={4} columns={4} label="Cargando cursos" />
        </Card>
      )}

      {courses && !failure && visibleCourses.length === 0 && (
        <EmptyState>
          {courses.length === 0
            ? period
              ? "No hay cursos con secciones en el período elegido."
              : "No hay cursos disponibles para reportar."
            : "Ningún curso coincide con la búsqueda."}
        </EmptyState>
      )}

      {courses && !failure && visibleCourses.length > 0 && (
        <Card
          flush
          title="Cursos"
          meta={`${visibleCourses.length} de ${courses.length}`}
        >
          <DataTable
            columns={columns}
            rows={visibleCourses}
            caption="Cursos disponibles para reportes de notas"
          />
        </Card>
      )}
    </div>
  );
}
