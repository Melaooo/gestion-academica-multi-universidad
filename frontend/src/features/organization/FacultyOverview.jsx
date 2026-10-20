import { useState } from "react";

import { Metric, MetricStrip, Notice, StatusChip } from "../../components/ui";
import ProgramAdminsSection from "./ProgramAdminsSection";
import ProgramsSection from "./ProgramsSection";
import SummaryCard from "./SummaryCard";

// Valor y caption de una métrica de conteo: cargando, sin dato (guion) o el total con
// cuántos están activos. `active` es [singular, plural].
function countMetric(list, [one, many]) {
  if (list === undefined) return { loading: true };
  if (list === null) return { value: <span className="sga-dash">—</span> };
  const activeCount = list.filter((item) => item.is_active).length;
  return { value: list.length, caption: `${activeCount} ${activeCount === 1 ? one : many}` };
}

// Ficha de una facultad (FacultyPage y MyFacultyPage): aviso, métricas, resumen y las
// tablas de carreras y de administradores de carrera. Las métricas salen de las mismas
// listas que cargan las tablas. `actions` va en la cabecera del resumen.
export default function FacultyOverview({ faculty, message, actions }) {
  // undefined mientras cargan; null si no se pudieron cargar.
  const [programs, setPrograms] = useState(undefined);
  const [admins, setAdmins] = useState(undefined);

  const rows = [
    { field: "Nombre", value: faculty.name },
    ...(faculty.university ? [{ field: "Universidad", value: faculty.university.name }] : []),
    {
      field: "Estado",
      value: (
        <StatusChip tone={faculty.is_active ? "success" : "neutral"}>
          {faculty.is_active ? "Activa" : "Desactivada"}
        </StatusChip>
      ),
    },
  ];

  return (
    <>
      {message && <Notice tone="success">{message}</Notice>}
      {!faculty.is_active && (
        <Notice tone="warning" title="Facultad desactivada">
          No se pueden crear carreras ni registrar administradores hasta reactivarla.
        </Notice>
      )}
      <MetricStrip>
        <Metric
          label="Estado"
          value={faculty.is_active ? "Activa" : "Desactivada"}
          tone={faculty.is_active ? "success" : "warning"}
          caption="facultad"
        />
        <Metric label="Carreras" {...countMetric(programs, ["activa", "activas"])} />
        <Metric label="Administradores de carrera" {...countMetric(admins, ["activo", "activos"])} />
      </MetricStrip>
      <SummaryCard title={faculty.name} meta="Resumen de la facultad" actions={actions} rows={rows} />
      <ProgramsSection
        facultyId={faculty.id}
        facultyName={faculty.name}
        facultyIsActive={faculty.is_active}
        onProgramsChange={setPrograms}
      />
      <ProgramAdminsSection facultyId={faculty.id} onAdminsChange={setAdmins} />
    </>
  );
}
