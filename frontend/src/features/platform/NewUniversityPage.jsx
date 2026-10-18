import { useState } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "./components/ui";
import UniversityEditor from "./components/UniversityEditor";
import UniversitySaved from "./components/UniversitySaved";

export default function NewUniversityPage() {
  const [saved, setSaved] = useState(null);
  return (
    <section className="sa-universities bo-editor-page">
      <title>Registrar universidad · Berliné</title>
      <Link className="bo-back" to="/superadmin/universidades">← Universidades</Link>
      {saved ? <UniversitySaved university={saved} /> : (
        <>
          <PageHeader eyebrow="Gestión institucional" title="Registrar universidad">
            Incorpora una nueva institución a Berliné con su nombre y dominio.
          </PageHeader>
          <UniversityEditor onSaved={setSaved} />
        </>
      )}
    </section>
  );
}
