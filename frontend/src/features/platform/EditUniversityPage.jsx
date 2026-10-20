import { useState } from "react";
import { useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, ErrorBlock, LoadingRows } from "../../components/ui";
import { adminError } from "./components/adminErrors";
import UniversityEditor from "./components/UniversityEditor";
import UniversitySaved from "./components/UniversitySaved";
import useUniversityResource from "./hooks/useUniversityResource";
import "./platform.css";

function EditUniversity({ id }) {
  const { data: university, error, retry } = useUniversityResource(`/api/institutions/universities/${id}/`);
  const [saved, setSaved] = useState(null);
  usePageTitle("Editar universidad", [
    { label: "Inicio", to: "/superadmin" },
    { label: "Universidades", to: "/superadmin/universidades" },
    ...(university ? [{ label: university.name, to: `/superadmin/universidades/${id}` }] : []),
    { label: "Editar" },
  ]);

  let content;
  if (saved) {
    content = <UniversitySaved university={saved} editing />;
  } else if (error) {
    content = (
      <Card>
        <ErrorBlock message={error.status === 404 ? "La universidad no existe." : adminError(error, "No se pudo cargar la universidad.")} onRetry={retry} />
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
      <Card title="Esta universidad está desactivada">
        <div className="sga-platform-stack">
          <p className="sga-muted">Reactívala desde el listado antes de editar sus datos.</p>
          <Button size="lg" to="/superadmin/universidades">
            Volver al listado
          </Button>
        </div>
      </Card>
    );
  } else {
    content = <UniversityEditor university={university} onSaved={setSaved} />;
  }

  return <div className="sga-page">{content}</div>;
}

// Edición de una universidad por el SuperAdmin (E1-05).
export default function EditUniversityPage() {
  const { id } = useParams();
  return <EditUniversity key={id} id={id} />;
}
