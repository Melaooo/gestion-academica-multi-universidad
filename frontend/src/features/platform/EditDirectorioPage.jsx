import { useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Card, ErrorBlock, LoadingRows } from "../../components/ui";
import { adminError } from "./components/adminErrors";
import DirectorioForm, { DIRECTORIO_LIST } from "./components/DirectorioForm";
import useUniversityResource from "./hooks/useUniversityResource";
import "./platform.css";

function Edition({ id }) {
  const account = useUniversityResource(`/api/accounts/directorio/${id}/`);
  const universities = useUniversityResource("/api/institutions/universities/");
  usePageTitle("Editar Directorio", [
    { label: "Inicio", to: "/superadmin" },
    { label: "Directorio", to: DIRECTORIO_LIST },
    { label: account.data?.email ?? "Editar" },
  ]);

  const error = account.error || universities.error;
  let content;
  if (error) {
    const retry = () => {
      if (account.error) account.retry();
      if (universities.error) universities.retry();
    };
    const message = account.error?.status === 404 ? "La cuenta de Directorio no existe." : "No se pudo cargar la cuenta.";
    content = (
      <Card>
        <ErrorBlock message={adminError(error, message)} onRetry={account.error?.status === 404 ? undefined : retry} />
      </Card>
    );
  } else if (!account.data || !universities.data) {
    content = (
      <Card>
        <LoadingRows rows={3} columns={2} label="Cargando cuenta…" />
      </Card>
    );
  } else {
    content = <DirectorioForm key={account.data.id} account={account.data} universities={universities.data} />;
  }

  return <div className="sga-page">{content}</div>;
}

// Edición de las universidades de una cuenta del Directorio. El correo y la contraseña no cambian aquí.
export default function EditDirectorioPage() {
  const { id } = useParams();
  return <Edition key={id} id={id} />;
}
