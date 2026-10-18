import { Link, useParams } from "react-router-dom";
import AdminRegistrationForm from "./components/AdminRegistrationForm";
import { adminError } from "./components/adminErrors";
import { Alert, Button, LoadingState, PageHeader } from "./components/ui";
import useUniversityResource from "./hooks/useUniversityResource";

function Registration({ id }) {
  const { data: university, error, retry } = useUniversityResource(`/api/institutions/universities/${id}/`);
  const back = `/superadmin/universidades/${id}`;
  return (
    <section className="sa-universities bo-editor-page">
      <title>Registrar administrador · Berliné</title>
      <Link className="bo-back" to={back}>← Detalle de universidad</Link>
      {!university && !error && <LoadingState>Cargando universidad…</LoadingState>}
      {error && <div className="bo-form-card sa-state-panel"><Alert>{adminError(error, "No se pudo cargar la universidad.")}</Alert><Button variant="quiet" onClick={retry}>Reintentar</Button></div>}
      {university && (university.is_active ? <AdminRegistrationForm university={university} /> : <>
        <PageHeader eyebrow="Gestión institucional" title="Registrar administrador" />
        <div className="bo-form-card sa-state-panel"><h2>{university.name} está desactivada</h2><p>Reactiva la universidad antes de registrar nuevos administradores.</p><Link className="bo-btn bo-btn--primary" to={back}>Volver al detalle</Link></div>
      </>)}
    </section>
  );
}

export default function NewUniversityAdminPage() {
  const { id } = useParams();
  return <Registration key={id} id={id} />;
}
