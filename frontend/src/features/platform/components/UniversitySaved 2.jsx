import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Icon } from "./ui";

export default function UniversitySaved({ university, editing = false }) {
  const heading = useRef(null);
  useEffect(() => { heading.current.focus(); }, []);
  return (
    <section className="sa-saved bo-form-card bo-saved">
      <span className="sa-success-icon"><Icon name="check" /></span>
      <h1 ref={heading} tabIndex={-1}>{editing ? "Cambios guardados" : "Universidad registrada"}</h1>
      <p role="status">{editing ? "Los datos de la universidad se actualizaron correctamente." : "La universidad se registró correctamente."}</p>
      <dl className="sa-saved-details">
        <div><dt>Universidad</dt><dd>{university.name}</dd></div>
        <div><dt>Dominio institucional</dt><dd>{university.domain}</dd></div>
      </dl>
      <div className="sa-form-actions">
        <Link className="bo-btn bo-btn--primary" to="/superadmin/universidades">Volver al listado</Link>
        <Link className="bo-btn bo-btn--soft" to={`/superadmin/universidades/${university.id}`}>Ver universidad</Link>
      </div>
    </section>
  );
}
