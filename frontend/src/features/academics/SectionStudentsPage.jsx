import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Avatar, Card, DataTable, EmptyState, ErrorBlock, LoadingRows, Notice } from "../../components/ui";

// Alumnos de una sección del Profesor (E2-21): los inscritos vigentes, sin quienes se
// desinscribieron, como la tabla de estudiantes del Figma (J3-01) sin la columna de nota.
// Si la sección no es suya, la API responde 404 y se avisa que no existe.
export default function SectionStudentsPage() {
  const { sectionId } = useParams();
  const [data, setData] = useState(null);
  // { notFound } si la carga falla: una sección que no existe no se reintenta.
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  usePageTitle("Alumnos de la sección", [
    { label: "Inicio", to: "/inicio" },
    { label: "Mis secciones", to: "/mis-secciones" },
    { label: "Alumnos" },
  ]);

  useEffect(() => {
    apiFetch(`/api/academics/my-sections/${sectionId}/students/`)
      .then((loaded) => {
        setData(loaded);
        setError(null);
      })
      .catch((err) => setError({ notFound: err.status === 404 }));
  }, [sectionId, attempt]);

  const section = data?.section;
  const columns = [
    {
      key: "name",
      label: "Alumno",
      render: ({ student }) => (
        <span className="sga-table__cell-main">
          <Avatar name={student.full_name} size="sm" />
          {student.full_name}
        </span>
      ),
    },
    { key: "email", label: "Correo", render: ({ student }) => student.email },
  ];

  if (error) {
    return (
      <div className="sga-page">
        {error.notFound ? (
          <Notice tone="danger">La sección no existe.</Notice>
        ) : (
          <ErrorBlock
            message="No se pudieron cargar los alumnos."
            onRetry={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="sga-page">
      {!data && (
        <Card title="Alumnos">
          <LoadingRows rows={4} columns={2} />
        </Card>
      )}
      {data && (
        <Card
          flush={data.students.length > 0}
          title={`${section.course.code} · sección ${section.number}`}
          meta={`${section.course.name} · período ${section.period.code} · ${data.students.length} ${
            data.students.length === 1 ? "alumno" : "alumnos"
          }`}
        >
          {data.students.length === 0 ? (
            <EmptyState>Esta sección todavía no tiene alumnos inscritos.</EmptyState>
          ) : (
            <DataTable columns={columns} rows={data.students} caption="Alumnos inscritos" />
          )}
        </Card>
      )}
    </div>
  );
}
