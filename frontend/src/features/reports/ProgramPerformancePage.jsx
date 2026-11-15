import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, ErrorBlock, LoadingRows, Notice } from "../../components/ui";
import PerformanceTable from "./PerformanceTable";
import ScopeFilters from "./ScopeFilters";
import { usePeriodFilter } from "./usePeriodFilter";

const PROGRAMS_URL = "/api/reports/university/programs/performance/";

// Reporte de rendimiento por carrera para el Admin de Universidad (E10-06): una fila por carrera activa
// de su universidad, con su facultad y los mismos indicadores de notas y asistencia que el reporte por
// facultad (E10-05), para compararlas. Cada carrera lleva a sus cursos, con los mismos indicadores. Se
// acota por período (punto 17), y el período se conserva al entrar a una carrera. El SuperAdmin elige
// además la universidad, y hasta que la elige solo ve los filtros.
export default function ProgramPerformancePage() {
  const {
    universities,
    university,
    setUniversity,
    needsUniversity,
    periods,
    period,
    setPeriod,
    apiQuery,
    linkQuery,
    loadError,
    retry,
    attempt,
  } = usePeriodFilter();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  usePageTitle("Rendimiento por carrera", [
    { label: "Inicio", to: "/inicio" },
    { label: "Rendimiento por carrera" },
  ]);

  useEffect(() => {
    // Sin saber el período (los períodos aún no llegan) no se piden datos: serían los del período equivocado.
    if (period === null) return undefined;

    // Si el usuario cambia el período antes de que llegue la respuesta, la anterior se descarta.
    let current = true;
    apiFetch(`${PROGRAMS_URL}${apiQuery}`)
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
  }, [period, apiQuery, attempt]);

  function reload() {
    setError(null);
    retry();
  }

  const failure = loadError ?? error;
  const filters = (
    <ScopeFilters
      periods={periods}
      period={period ?? ""}
      onPeriodChange={setPeriod}
      universities={universities}
      university={university}
      onUniversityChange={setUniversity}
    />
  );

  if (failure) {
    const notAllowed = failure.status === 403;
    return (
      <div className="sga-page">
        <Card>
          <ErrorBlock
            message={
              notAllowed
                ? "No tienes autorización para consultar este reporte."
                : "No se pudo cargar el reporte de rendimiento."
            }
            onRetry={notAllowed ? undefined : reload}
          />
        </Card>
      </div>
    );
  }

  // El SuperAdmin aún no elige universidad: no hay nada que mostrar fuera de los filtros.
  if (needsUniversity) {
    return <div className="sga-page">{filters}</div>;
  }

  // Los datos de otra universidad (el SuperAdmin la cambió y los nuevos aún no llegan) no se muestran.
  if (!data || (university && String(data.university.id) !== university)) {
    return (
      <div className="sga-page">
        <Card title="Rendimiento por carrera">
          <LoadingRows rows={4} columns={4} label="Cargando rendimiento por carrera" />
        </Card>
      </div>
    );
  }

  const rows = data.programs.map(({ program, summary }) => ({
    id: program.id,
    name: program.name,
    program,
    summary,
  }));
  const leadColumns = [
    {
      key: "name",
      label: "Carrera",
      render: (row) => (
        <Link className="sga-link" to={`/reportes/carreras/${row.id}${linkQuery}`}>
          {row.name}
        </Link>
      ),
    },
    { key: "faculty", label: "Facultad", render: (row) => row.program.faculty.name },
  ];
  const meta = [
    data.university.name,
    data.period ? `período ${data.period.code}` : "todos los períodos",
    `${rows.length} ${rows.length === 1 ? "carrera" : "carreras"}`,
  ].join(" · ");

  return (
    <div className="sga-page">
      {filters}
      <Notice title="Promedios a la fecha">
        Los promedios y la aprobación cuentan solo las notas oficiales ya registradas; las pendientes de
        validación no entran. Abre una carrera para comparar sus cursos.
      </Notice>
      <PerformanceTable
        rows={rows}
        leadColumns={leadColumns}
        nameLabel="Carrera"
        caption="Rendimiento por carrera"
        title="Carreras"
        meta={meta}
        empty="Esta universidad no tiene carreras activas."
      />
    </div>
  );
}
