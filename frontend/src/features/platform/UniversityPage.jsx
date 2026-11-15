import { useNavigate, useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, DataTable, ErrorBlock, LoadingRows, Metric, MetricStrip, Notice, PageActions } from "../../components/ui";
import AdminDirectory from "./components/AdminDirectory";
import { adminError } from "./components/adminErrors";
import UniversityActionsMenu from "./components/UniversityActionsMenu";
import UniversityOperationDialog from "./components/UniversityOperationDialog";
import useUniversityOperations from "./hooks/useUniversityOperations";
import useUniversityResource from "./hooks/useUniversityResource";
import { paletteLabel } from "./palette";

const SUMMARY_COLUMNS = [
  { key: "field", label: "Campo", width: "40%", header: true },
  { key: "value", label: "Valor" },
];

// Contenido de la ficha una vez cargada la universidad: recién entonces se consultan sus cuentas.
function UniversityContent({ university, operations }) {
  const admins = useUniversityResource(`/api/institutions/universities/${university.id}/admins/`);
  const adminCount = admins.data?.length;

  return (
    <>
      {!university.is_active && (
        <Notice tone="warning">
          La universidad está desactivada. Sus usuarios no pueden acceder y no se pueden registrar ni reactivar administradores. Puedes
          reactivarla con «Reactivar universidad».
        </Notice>
      )}
      {operations.notice && <Notice tone="success">{operations.notice}</Notice>}

      <MetricStrip>
        <Metric label="Estado" value={university.is_active ? "Activa" : "Desactivada"} tone={university.is_active ? "success" : undefined} />
        <Metric
          label="Administradores"
          value={admins.error ? <span className="sga-dash">—</span> : adminCount}
          loading={!admins.data && !admins.error}
          caption="cuentas institucionales"
        />
        <Metric
          label="Ayudantes y correctores"
          value={university.uses_support_roles ? "Habilitados" : "Deshabilitados"}
          caption="Configuración de nuevas asignaciones"
        />
        <Metric label="Asistencia mínima" value={`${university.min_attendance ?? 70} %`} caption="Para la auditoría del curso" />
      </MetricStrip>

      <Card title="Resumen" flush>
        <DataTable
          columns={SUMMARY_COLUMNS}
          rows={[
            { id: "name", field: "Nombre", value: university.name },
            { id: "domain", field: "Dominio institucional", value: university.domain },
            { id: "palette", field: "Paleta de colores", value: paletteLabel(university.palette) },
          ]}
          caption={`Datos de ${university.name}`}
        />
      </Card>

      <AdminDirectory university={university} resource={admins} />

      <PageActions>
        {university.is_active && (
          <Button variant="secondary" icon="edit" to={`/superadmin/universidades/${university.id}/editar`}>
            Editar universidad
          </Button>
        )}
        <UniversityActionsMenu university={university} pending={operations.pending} onSelect={operations.selectOperation} />
      </PageActions>
    </>
  );
}

function UniversityDetail({ id }) {
  const navigate = useNavigate();
  const { data: university, error, retry, setData } = useUniversityResource(`/api/institutions/universities/${id}/`);
  const operations = useUniversityOperations(({ action, university: updated }) => {
    if (action === "remove") navigate("/superadmin/universidades", { replace: true });
    else setData(updated);
  });
  usePageTitle(university?.name ?? "Detalle de universidad", [
    { label: "Inicio", to: "/superadmin" },
    { label: "Universidades", to: "/superadmin/universidades" },
    { label: university?.name ?? "Detalle" },
  ]);

  return (
    <div className="sga-page">
      {error && (
        <Card>
          <ErrorBlock message={adminError(error, "No se pudo cargar la universidad.")} onRetry={retry} />
        </Card>
      )}
      {!university && !error && (
        <Card>
          <LoadingRows rows={3} columns={2} label="Cargando universidad…" />
        </Card>
      )}
      {university && <UniversityContent university={university} operations={operations} />}
      <UniversityOperationDialog {...operations} />
    </div>
  );
}

// Ficha de una universidad (E1-05 a E1-08): estado, configuración, administradores y operaciones.
export default function UniversityPage() {
  const { id } = useParams();
  return <UniversityDetail key={id} id={id} />;
}
