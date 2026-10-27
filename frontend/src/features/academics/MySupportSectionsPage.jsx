import { useEffect, useState } from "react";

import { apiFetch } from "../../api/client";
import { usePageTitle } from "../../components/AppShell";
import { Button, Card, EmptyState, ErrorBlock, LoadingRows, StatusChip } from "../../components/ui";
import { ROLE_NAMES } from "../platform/session";

import "./academics.css";

// Secciones de apoyo (E2-18): las secciones donde un profesor asignó al Ayudante o Corrector,
// con su rol en cada una. Es el acceso de ese usuario a la sección dentro de su rol. Las mismas
// tarjetas de curso que «Mis secciones» (Figma J2-01), con un chip por cada rol.
export default function MySupportSectionsPage() {
  const [sections, setSections] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  usePageTitle("Secciones de apoyo", [{ label: "Inicio", to: "/inicio" }, { label: "Secciones de apoyo" }]);

  useEffect(() => {
    apiFetch("/api/academics/my-support-sections/")
      .then((data) => {
        setSections(data);
        setError(null);
      })
      .catch(() => setError("No se pudieron cargar tus secciones de apoyo."));
  }, [attempt]);

  return (
    <div className="sga-page">
      {error && (
        <ErrorBlock
          message={error}
          onRetry={() => {
            setError(null);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {sections === null && !error && (
        <Card>
          <LoadingRows rows={3} columns={3} />
        </Card>
      )}
      {sections?.length === 0 && <EmptyState>Todavía no te asignan a ninguna sección.</EmptyState>}
      {sections?.length > 0 && (
        <div className="sga-academics-grid">
          {sections.map((section) => (
            <Card
              key={section.id}
              as="article"
              className={`sga-academics-course${section.is_active ? "" : " sga-academics-course--inactive"}`}
            >
              <div className="sga-academics-person__chips">
                <StatusChip tone={section.is_active ? "success" : "neutral"}>
                  {section.is_active ? "Activa" : "Desactivada"}
                </StatusChip>
                {section.roles.map((role) => (
                  <StatusChip key={role} tone="info">
                    {ROLE_NAMES[role]}
                  </StatusChip>
                ))}
              </div>
              <h2 className="sga-academics-course__title">
                {section.course.code} · {section.course.name}
              </h2>
              <p className="sga-academics-course__meta">
                Sección {section.number} · {section.period.code} · {section.program.name}
              </p>
              <p className="sga-academics-course__meta">
                Profesor: {section.professor ? section.professor.full_name : <span className="sga-dash">—</span>}
              </p>
              <div className="sga-academics-course__links">
                <Button
                  variant="ghost"
                  to={`/secciones-de-apoyo/${section.id}/notas`}
                  aria-label={`Notas de ${section.course.code} · sección ${section.number}`}
                >
                  Notas
                </Button>
                {/* El material de la sección es del ayudante (E4-01 y E4-02), no del corrector. */}
                {section.roles.includes("teaching_assistant") && (
                  <Button
                    variant="ghost"
                    to={`/secciones-de-apoyo/${section.id}/material`}
                    aria-label={`Material de ${section.course.code} · sección ${section.number}`}
                  >
                    Material
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
