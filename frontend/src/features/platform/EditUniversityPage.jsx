import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Alert, Button, LoadingState, PageHeader } from "./components/ui";
import { adminError } from "./components/adminErrors";
import UniversityEditor from "./components/UniversityEditor";
import UniversitySaved from "./components/UniversitySaved";
import useUniversityResource from "./hooks/useUniversityResource";

function EditUniversity({ id }) {
  const { data: university, error, retry } = useUniversityResource(`/api/institutions/universities/${id}/`);
  const [saved, setSaved] = useState(null);
  return (
    <section className="sa-universities bo-editor-page">
      <title>Editar universidad · Berliné</title>
      <Link className="bo-back" to="/superadmin/universidades">← Universidades</Link>
      {saved ? <UniversitySaved university={saved} editing /> : (
        <>
          <PageHeader eyebrow="Gestión institucional" title="Editar universidad">
            Actualiza los datos y la configuración de la institución.
          </PageHeader>
          {error && (
            <div className="bo-form-card sa-state-panel">
              <Alert>{error.status === 404 ? "La universidad no existe." : adminError(error, "No se pudo cargar la universidad.")}</Alert>
              <Button variant="quiet" onClick={retry}>Reintentar</Button>
            </div>
          )}
          {!university && !error && <LoadingState>Cargando universidad…</LoadingState>}
          {university && (university.is_active ? (
            <UniversityEditor university={university} onSaved={setSaved} />
          ) : (
            <div className="bo-form-card sa-state-panel">
              <h2>Esta universidad está desactivada</h2>
              <p>Reactívala desde el listado antes de editar sus datos.</p>
              <Link className="bo-btn bo-btn--primary" to="/superadmin/universidades">Volver al listado</Link>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

export default function EditUniversityPage() {
  const { id } = useParams();
  return <EditUniversity key={id} id={id} />;
}
