import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Card, ErrorBlock, LoadingRows, Notice } from "../../components/ui";
import PerformanceTable from "./PerformanceTable";
import ScopeFilters from "./ScopeFilters";
import { usePeriodFilter } from "./usePeriodFilter";

const FACULTIES_URL = "/api/reports/university/faculties/performance/";

// Reporte de rendimiento por facultad para el Admin de Universidad (E10-05): una fila por facultad
// activa de su universidad, con los mismos indicadores de notas y asistencia para compararlas. Cada
// facultad lleva a sus cursos, con los mismos indicadores. Se acota por período (punto 17). El
// SuperAdmin elige además la universidad, y hasta que la elige solo ve los filtros.
export default function FacultyPerformancePage() {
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

  usePageTitle("Rendimiento por facultad", [
    { label: "Inicio", to: "/inicio" },
    { label: "Rendimiento por facultad" },
  ]);

  useEffect(() => {
    // Sin saber el período (los períodos aún no llegan) no se piden datos: serían los del período equivocado.
    if (period === null) return undefined;

    // Si el usuario cambia el período antes de que llegue la respuesta, la anterior se descarta: no
    // debe pisar la nueva.
    let current = true;
    apiFetch(`${FACULTIES_URL}${apiQuery}`)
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
        <Card title="Rendimiento por facultad">
          <LoadingRows rows={4} columns={4} label="Cargando rendimiento por facultad" />
        </Card>
      </div>
    );
  }

  const rows = data.faculties.map(({ faculty, summary }) => ({ id: faculty.id, name: faculty.name, summary }));
  const leadColumns = [
    {
      key: "name",
      label: "Facultad",
      render: (row) => (
        <Link className="sga-link" to={`/reportes/rendimiento/facultades/${row.id}${linkQuery}`}>
          {row.name}
        </Link>
      ),
    },
  ];
  const meta = [
    data.university.name,
    data.period ? `período ${data.period.code}` : "todos los períodos",
    `${rows.length} ${rows.length === 1 ? "facultad" : "facultades"}`,
  ].join(" · ");

  return (
    <div className="sga-page">
      {filters}
      <Notice title="Promedios a la fecha">
        Los promedios y la aprobación cuentan solo las notas oficiales ya registradas; las pendientes de
        validación no entran. Abre una facultad para comparar sus cursos.
      </Notice>
      <PerformanceTable
        rows={rows}
        leadColumns={leadColumns}
        nameLabel="Facultad"
        caption="Rendimiento por facultad"
        title="Facultades"
        meta={meta}
        empty="Esta universidad no tiene facultades activas."
      />
    </div>
  );
}
