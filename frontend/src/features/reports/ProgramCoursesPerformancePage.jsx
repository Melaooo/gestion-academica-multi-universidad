import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, EmptyState, ErrorBlock, LoadingRows, Notice, PageActions } from "../../components/ui";
import PerformanceTable from "./PerformanceTable";
import ScopeFilters from "./ScopeFilters";
import { usePeriodFilter } from "./usePeriodFilter";

// Reporte de rendimiento por curso de una carrera, para el Admin de Universidad (E10-06): una fila por
// curso de la carrera con alguna sección en el período, con los mismos indicadores que la tabla de
// carreras. No lleva columna de carrera porque todos los cursos son de la misma. El período elegido en
// la pantalla anterior viaja en la URL y se conserva, igual que la universidad del SuperAdmin, que aquí
// no se puede cambiar: la carrera es de una sola.
export default function ProgramCoursesPerformancePage() {
  const { programId } = useParams();
  const { needsUniversity, periods, period, setPeriod, apiQuery, linkQuery, loadError, retry, attempt } =
    usePeriodFilter();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  usePageTitle(data ? `Rendimiento · ${data.program.name}` : "Rendimiento por carrera", [
    { label: "Inicio", to: "/inicio" },
    { label: "Rendimiento por carrera", to: `/reportes/carreras${linkQuery}` },
    { label: data?.program.name ?? "Carrera" },
  ]);

  useEffect(() => {
    // Sin saber el período (los períodos aún no llegan) no se piden datos: serían los del período equivocado.
    if (period === null) return undefined;

    let current = true;
    apiFetch(`/api/reports/university/programs/${programId}/courses/performance/${apiQuery}`)
      .then((loaded) => {
        if (!current) return;
        setData(loaded);
        setError(null);
      })
      .catch((failure) => {
        if (current) setError(failure);
      });
    return () => {
      current = false;
    };
  }, [programId, period, apiQuery, attempt]);

  function reload() {
    setError(null);
    retry();
  }

  const failure = loadError ?? error;
  const backButton = (
    <PageActions>
      <Button variant="secondary" size="lg" icon="arrow-left" to={`/reportes/carreras${linkQuery}`}>
        Volver a las carreras
      </Button>
    </PageActions>
  );

  if (failure) {
    const notAllowed = failure.status === 403;
    const notFound = failure.status === 404;
    return (
      <div className="sga-page">
        <Card>
          <ErrorBlock
            message={
              notAllowed
                ? "No tienes autorización para consultar este reporte."
                : notFound
                  ? "La carrera no existe, está desactivada o no pertenece a tu universidad."
                  : "No se pudo cargar el reporte de rendimiento."
            }
            onRetry={notAllowed || notFound ? undefined : reload}
          />
        </Card>
        {backButton}
      </div>
    );
  }

  // El SuperAdmin llegó sin universidad (por ejemplo, con un enlace sin `?university=`): se elige en la lista.
  if (needsUniversity) {
    return (
      <div className="sga-page">
        <EmptyState>Elige primero una universidad en el reporte de rendimiento por carrera.</EmptyState>
        {backButton}
      </div>
    );
  }

  // Los datos de otra carrera (se llegó aquí desde otra, con el componente aún montado) no se muestran.
  if (!data || String(data.program.id) !== programId) {
    return (
      <div className="sga-page">
        <Card title="Rendimiento por curso">
          <LoadingRows rows={4} columns={4} label="Cargando rendimiento por curso" />
        </Card>
      </div>
    );
  }

  const rows = data.courses.map(({ course, summary }) => ({
    id: course.id,
    name: course.code,
    course,
    summary,
  }));
  const leadColumns = [
    { key: "code", label: "Sigla", render: (row) => row.course.code },
    { key: "course", label: "Curso", render: (row) => row.course.name },
  ];
  const meta = [
    data.program.name,
    data.program.faculty.name,
    data.period ? `período ${data.period.code}` : "todos los períodos",
    `${rows.length} ${rows.length === 1 ? "curso" : "cursos"}`,
  ].join(" · ");

  return (
    <div className="sga-page">
      <ScopeFilters periods={periods} period={period ?? ""} onPeriodChange={setPeriod} />
      <Notice title="Cursos con secciones en el período">
        Solo aparecen los cursos que tienen alguna sección en el período elegido. Los promedios y la
        aprobación son a la fecha y cuentan solo las notas oficiales ya registradas.
      </Notice>
      <PerformanceTable
        rows={rows}
        leadColumns={leadColumns}
        nameLabel="Sigla"
        caption={`Rendimiento por curso de ${data.program.name}`}
        title="Cursos"
        meta={meta}
        empty="Esta carrera no tiene cursos con secciones en el período elegido."
      />
      {backButton}
    </div>
  );
}
