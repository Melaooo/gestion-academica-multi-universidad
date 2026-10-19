import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";
import { approveStructure, getStructureForReview, rejectStructure } from "./api";
import ReviewActions, { useReview } from "./ReviewActions";
import StructureSummary from "./StructureSummary";
import StructureView from "./StructureView";
import "./syllabus.css";

// Detalle completo de un cronograma para el Admin de Carrera (E3-08 y E3-09): todas sus
// unidades y actividades, para aprobarlo o rechazarlo con motivo. Se llega desde "Syllabus por aprobar".
export default function ReviewStructurePage() {
  const { id } = useParams();
  const [structure, setStructure] = useState(null);
  const [loadError, setLoadError] = useState(null);

  const load = useCallback(
    () =>
      getStructureForReview(id)
        .then(setStructure)
        .catch((err) => setLoadError(err.data?.detail ?? "No se pudo cargar la propuesta.")),
    [id],
  );
  const review = useReview({ onResolved: setStructure, onConflict: load });

  useEffect(() => {
    load();
  }, [load]);

  const section = structure?.section;
  const detail = loadError ?? review.errors.detail;

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[
          { label: "Inicio", to: "/inicio" },
          { label: "Cursos", to: "/cursos" },
          { label: "Syllabus", to: "/coordinacion/por-aprobar" },
          { label: "Cronograma" },
        ]}
        title={section ? `${section.course.code} · Sección ${section.number}` : "Revisión de cronograma"}
      />
      <div className="org-content">
        <div className="org-toolbar">
          <Link className="org-btn-secondary" to="/coordinacion/por-aprobar">
            ← Volver
          </Link>
        </div>
        {detail && <p className="org-error">{detail}</p>}
        {review.message && <p className="syl-notice">{review.message}</p>}
        {structure === null && !detail && <p className="org-empty">Cargando…</p>}
        {structure && (
          <>
            <StructureSummary structure={structure} />
            {structure.rejection_reason && (
              <div className="syl-rejection">
                <strong>{structure.status === "rejected" ? "Motivo del rechazo" : "Motivo del rechazo anterior"}</strong>
                {structure.rejection_reason}
              </div>
            )}
            <StructureView structure={structure} />
            {structure.status === "in_review" && (
              <ReviewActions
                review={review}
                approveText="¿Aprobar la propuesta? Pasará a ser la versión vigente y la verán los alumnos de la sección."
                onApprove={() =>
                  review.run(() => approveStructure(id), "Propuesta aprobada. Ya es la versión vigente de la sección.")
                }
                onReject={() =>
                  review.reject((reason) => rejectStructure(id, reason), "Propuesta rechazada. El profesor verá el motivo.")
                }
              />
            )}
          </>
        )}
      </div>
    </section>
  );
}
