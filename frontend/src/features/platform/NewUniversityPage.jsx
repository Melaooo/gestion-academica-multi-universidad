import { useState } from "react";

import { usePageTitle } from "../../components/AppShell";
import UniversityEditor from "./components/UniversityEditor";
import UniversitySaved from "./components/UniversitySaved";
import "./platform.css";

// Registro de una universidad (E1-03).
export default function NewUniversityPage() {
  const [saved, setSaved] = useState(null);
  usePageTitle("Registrar universidad", [
    { label: "Inicio", to: "/superadmin" },
    { label: "Universidades", to: "/superadmin/universidades" },
    { label: "Nueva" },
  ]);
  return <div className="sga-page">{saved ? <UniversitySaved university={saved} /> : <UniversityEditor onSaved={setSaved} />}</div>;
}
