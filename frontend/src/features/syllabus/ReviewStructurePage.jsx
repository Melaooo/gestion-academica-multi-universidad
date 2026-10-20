import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, LoadingRows, Notice } from "../../components/ui";
import { approveStructure, getStructureForReview, rejectStructure } from "./api";
import ReviewActions, { useReview } from "./ReviewActions";
import StructureSummary from "./StructureSummary";
import StructureView from "./StructureView";
import "./syllabus.css";

// Detalle completo de un cronograma para el Admin de Carrera (E3-08 y E3-09): todas sus
// unidades y actividades, para aprobarlo o rechazarlo con motivo. Se llega desde "Syllabus por
// aprobar"; es la tarjeta de revisión del Figma (J2 · 03) a pantalla completa.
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

  usePageTitle(section ? `${section.course.code} · Sección ${section.number}` : "Revisión de cronograma", [
    { label: "Inicio", to: "/inicio" },
    { label: "Syllabus por aprobar", to: "/coordinacion/por-aprobar" },
    { label: "Cronograma" },
  ]);

  const back = (
    <Button variant="ghost" icon="arrow-left" to="/coordinacion/por-aprobar">
      Volver
    </Button>
  );

  return (
    <div className="sga-page">
      {detail && <Notice tone="danger">{detail}</Notice>}
      {review.message && <Notice tone="success">{review.message}</Notice>}
      {structure === null && !detail && (
        <Card title="Revisión de cronograma" actions={back}>
          <LoadingRows rows={4} columns={3} />
        </Card>
      )}
      {structure && (
        <>
          {structure.rejection_reason && (
            <Notice tone="warning" title={structure.status === "rejected" ? "Motivo del rechazo" : "Motivo del rechazo anterior"}>
              {structure.rejection_reason}
            </Notice>
          )}
          <Card title={`${section.course.code} · ${section.course.name}`} meta={`Sección ${section.number}`} actions={back}>
            <div className="sga-syllabus-stack">
              <StructureSummary structure={structure} />
              <StructureView structure={structure} />
              {structure.status === "in_review" && (
                <ReviewActions
                  review={review}
                  approveLabel="Aprobar cronograma"
                  approveTitle={`¿Aprobar el cronograma de ${section.course.code}, sección ${section.number}?`}
                  approveText="Pasará a ser la versión vigente y la verán los alumnos de la sección."
                  onApprove={() =>
                    review.run(() => approveStructure(id), "Propuesta aprobada. Ya es la versión vigente de la sección.")
                  }
                  onReject={() =>
                    review.reject((reason) => rejectStructure(id, reason), "Propuesta rechazada. El profesor verá el motivo.")
                  }
                />
              )}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
