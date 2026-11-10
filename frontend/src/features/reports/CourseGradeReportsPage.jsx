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

const COURSES_URL = "/api/reports/faculty/courses/";

export default function CourseGradeReportsPage() {
  const [courses, setCourses] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");

  usePageTitle("Reportes de notas", [
    { label: "Inicio", to: "/inicio" },
    { label: "Reportes de notas" },
  ]);

  useEffect(() => {
    apiFetch(COURSES_URL)
      .then((data) => {
        setCourses(data);
        setError(null);
      })
      .catch(setError);
  }, [attempt]);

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

  function retry() {
    setError(null);
    setAttempt((current) => current + 1);
  }

  const columns = [
    {
      key: "code",
      label: "Sigla",
      render: (course) => (
        <Link
          className="sga-link"
          to={`/reportes/notas/cursos/${course.id}`}
        >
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
          <Link
            className="sga-button sga-button--ghost"
            to={`/reportes/notas/cursos/${course.id}`}
          >
            Ver reporte
          </Link>
        </div>
      ),
    },
  ];

  return (
    <div className="sga-page">
      <SearchBar
        label="Buscar cursos"
        placeholder="Buscar por sigla, nombre o carrera…"
        value={query}
        onChange={setQuery}
      />

      {error && (
        <Card>
          <ErrorBlock
            message={
              error.status === 403
                ? "No tienes autorización para consultar reportes de notas."
                : "No se pudieron cargar los cursos."
            }
            onRetry={error.status === 403 ? undefined : retry}
          />
        </Card>
      )}

      {!courses && !error && (
        <Card>
          <LoadingRows rows={4} columns={4} label="Cargando cursos" />
        </Card>
      )}

      {courses && visibleCourses.length === 0 && (
        <EmptyState>
          {courses.length === 0
            ? "No hay cursos disponibles para reportar."
            : "Ningún curso coincide con la búsqueda."}
        </EmptyState>
      )}

      {courses && visibleCourses.length > 0 && (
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
