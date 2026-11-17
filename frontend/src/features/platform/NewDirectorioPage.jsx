import { usePageTitle } from "../../components/AppShell";
import { Card, ErrorBlock, LoadingRows } from "../../components/ui";
import { adminError } from "./components/adminErrors";
import DirectorioForm, { DIRECTORIO_LIST } from "./components/DirectorioForm";
import useUniversityResource from "./hooks/useUniversityResource";
import "./platform.css";

// Registro de una cuenta del Directorio por el SuperAdmin: correo, contraseña inicial y
// universidades a las que tiene acceso.
export default function NewDirectorioPage() {
  usePageTitle("Nuevo Directorio", [
    { label: "Inicio", to: "/superadmin" },
    { label: "Directorio", to: DIRECTORIO_LIST },
    { label: "Nuevo Directorio" },
  ]);
  const { data: universities, error, retry } = useUniversityResource("/api/institutions/universities/");

  let content;
  if (error) {
    content = (
      <Card>
        <ErrorBlock message={adminError(error, "No se pudieron cargar las universidades.")} onRetry={retry} />
      </Card>
    );
  } else if (!universities) {
    content = (
      <Card>
        <LoadingRows rows={3} columns={2} label="Cargando universidades…" />
      </Card>
    );
  } else {
    content = (
      <>
        <Card title="Cuenta del Directorio">
          <p className="sga-muted">
            La cuenta recibirá el rol Directorio. Entrará por su propio inicio de sesión y verá los indicadores consolidados de las universidades que
            marques, sin permisos de administración. La contraseña no se mostrará en la lista.
          </p>
        </Card>
        <DirectorioForm universities={universities} />
      </>
    );
  }

  return <div className="sga-page">{content}</div>;
}
