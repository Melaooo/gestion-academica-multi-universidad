import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Card, EmptyState, ErrorBlock, LoadingRows } from "../../components/ui";
import AnnouncementHeading from "./AnnouncementHeading";
import { getMyAnnouncements } from "./api";
import "./announcements.css";

export default function MyAnnouncementsPage() {
  const [announcements, setAnnouncements] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  usePageTitle("Anuncios", [{ label: "Inicio", to: "/inicio" }, { label: "Anuncios" }]);

  useEffect(() => {
    let current = true;
    getMyAnnouncements()
      .then((data) => { if (current) setAnnouncements(data); })
      .catch((failure) => { if (current) setError(failure); });
    return () => { current = false; };
  }, [attempt]);

  return (
    <div className="sga-page">
      <Card title="Anuncios de mis cursos">
        {error && (
          <ErrorBlock
            message={error.status === 403 ? "No tienes acceso a estos anuncios." : "No se pudieron cargar los anuncios."}
            onRetry={() => {
              setError(null);
              setAttempt((value) => value + 1);
            }}
          />
        )}
        {!error && announcements === null && <LoadingRows rows={3} columns={1} label="Cargando anuncios…" />}
        {announcements !== null && (
          // La lista deja fuera las secciones con el acta cerrada; sus anuncios no se pierden.
          <p className="sga-muted">
            Los anuncios de semestres anteriores siguen en cada curso, en{" "}
            <Link className="sga-link" to="/mis-cursos">Mis cursos</Link>.
          </p>
        )}
        {announcements?.length === 0 && <EmptyState title="Todavía no hay anuncios en tus cursos." />}
        {announcements?.length > 0 && (
          <ul className="sga-announcement-list" role="list">
            {announcements.map((announcement) => (
              <li key={announcement.id}>
                <article>
                  <AnnouncementHeading announcement={announcement} section={announcement.section} />
                  <p className="sga-announcement-body">{announcement.body}</p>
                </article>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
