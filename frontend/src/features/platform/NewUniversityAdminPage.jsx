import { useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, ErrorBlock, LoadingRows } from "../../components/ui";
import AdminRegistrationForm from "./components/AdminRegistrationForm";
import { adminError } from "./components/adminErrors";
import useUniversityResource from "./hooks/useUniversityResource";
import "./platform.css";

function Registration({ id }) {
  const { data: university, error, retry } = useUniversityResource(`/api/institutions/universities/${id}/`);
  const back = `/superadmin/universidades/${id}`;
  usePageTitle("Registrar administrador", [
    { label: "Inicio", to: "/superadmin" },
    { label: "Universidades", to: "/superadmin/universidades" },
    { label: university?.name ?? "Detalle", to: back },
    { label: "Nuevo administrador" },
  ]);

  let content;
  if (error) {
    content = (
      <Card>
        <ErrorBlock message={adminError(error, "No se pudo cargar la universidad.")} onRetry={retry} />
      </Card>
    );
  } else if (!university) {
    content = (
      <Card>
        <LoadingRows rows={3} columns={2} label="Cargando universidad…" />
      </Card>
    );
  } else if (!university.is_active) {
    content = (
      <Card title={`${university.name} está desactivada`}>
        <div className="sga-platform-stack">
          <p className="sga-muted">Reactiva la universidad antes de registrar nuevos administradores.</p>
          <Button size="lg" to={back}>
            Volver al detalle
          </Button>
        </div>
      </Card>
    );
  } else {
    content = <AdminRegistrationForm university={university} />;
  }

  return <div className="sga-page">{content}</div>;
}

// Registro de un administrador de una universidad (E1-06).
export default function NewUniversityAdminPage() {
  const { id } = useParams();
  return <Registration key={id} id={id} />;
}
