import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, EmptyState, ErrorBlock, Field, FormError, LoadingRows, Notice, PageActions, TextArea } from "../../components/ui";
import { getSectionAnnouncements, publishAnnouncement } from "./api";
import "./announcements.css";

const TITLE_LIMIT = 150;
const BODY_LIMIT = 5000;
const publicationDate = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Santiago",
});

// Quién publicó el anuncio: después de un traspaso, el profesor nuevo distingue los del anterior.
function personName(user) {
  return user.full_name || user.email;
}

function validate(value, label, limit) {
  if (!value) return `Ingresa ${label}.`;
  if (Array.from(value).length > limit) return `Usa como máximo ${limit} caracteres.`;
  return undefined;
}

function AnnouncementForm({ sectionId, onPublished, onInaccessible }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [errors, setErrors] = useState({});
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (publishing) return;
    setPublished(false);
    const payload = { title: title.trim(), body: body.trim() };
    const titleError = validate(payload.title, "un título", TITLE_LIMIT);
    const bodyError = validate(payload.body, "un mensaje", BODY_LIMIT);
    setErrors({ title: titleError, body: bodyError });
    if (titleError || bodyError) return;

    setPublishing(true);
    try {
      const announcement = await publishAnnouncement(sectionId, payload);
      onPublished(announcement);
      setTitle("");
      setBody("");
      setPublished(true);
    } catch (err) {
      if (err.status === 404) {
        onInaccessible(err);
      } else {
        const titleError = err.data?.title?.[0];
        const bodyError = err.data?.body?.[0];
        setErrors({
          title: titleError,
          body: bodyError,
          detail: err.data?.detail ?? (titleError || bodyError ? null : "No se pudo publicar el anuncio. Inténtalo de nuevo."),
        });
      }
    } finally {
      setPublishing(false);
    }
  }

  return (
    <Card title="Publicar anuncio">
      <form className="sga-announcement-form" onSubmit={submit} noValidate>
        <Field
          label="Título"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          hint={`Hasta ${TITLE_LIMIT} caracteres`}
          error={errors.title}
          required
          disabled={publishing}
        />
        <TextArea
          label="Mensaje"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          hint={`Hasta ${BODY_LIMIT} caracteres`}
          error={errors.body}
          rows={5}
          required
          disabled={publishing}
        />
        <FormError>{errors.detail}</FormError>
        {published && <Notice tone="success">El anuncio se publicó para toda la sección.</Notice>}
        <PageActions>
          <Button type="submit" pending={publishing}>
            {publishing ? "Publicando…" : "Publicar anuncio"}
          </Button>
        </PageActions>
      </form>
    </Card>
  );
}

export default function AnnouncementsPage() {
  const { sectionId } = useParams();
  return <SectionAnnouncements key={sectionId} sectionId={sectionId} />;
}

function SectionAnnouncements({ sectionId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    getSectionAnnouncements(sectionId)
      .then((result) => { if (current) setData(result); })
      .catch((err) => { if (current) setError(err); });
    return () => { current = false; };
  }, [sectionId, attempt]);

  const section = data?.section;
  usePageTitle("Anuncios", [
    { label: "Inicio", to: "/inicio" },
    { label: "Mis cursos", to: "/mis-cursos" },
    { label: section?.course.code ?? "Curso", to: `/mis-cursos/${sectionId}` },
    { label: "Anuncios" },
  ]);

  if (error || !data) {
    return (
      <div className="sga-page">
        <Card title="Anuncios publicados">
          {!error ? (
            <LoadingRows rows={3} columns={1} label="Cargando anuncios…" />
          ) : error.status === 403 || error.status === 404 ? (
            <Notice tone="danger" title="No puedes acceder a esta sección.">{error.data?.detail}</Notice>
          ) : (
            <ErrorBlock
              message={error.data?.detail ?? "No se pudieron cargar los anuncios."}
              onRetry={() => { setError(null); setAttempt((value) => value + 1); }}
            />
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="sga-page">
      <Card title={`${section.course.code} · ${section.course.name}`} meta={`Sección ${section.number} · Período ${section.period.code}`} />
      {data.viewer === "staff" && (data.can_publish ? (
        <AnnouncementForm
          sectionId={sectionId}
          onPublished={(announcement) => setData((current) => ({
            ...current,
            announcements: [announcement, ...current.announcements],
          }))}
          onInaccessible={(err) => { setData(null); setError(err); }}
        />
      ) : (
        <Notice tone="info" title="No se pueden publicar anuncios en esta sección.">{data.publish_blocker}</Notice>
      ))}
      <Card title="Anuncios publicados">
        {data.announcements.length === 0 ? (
          <EmptyState title="Todavía no hay anuncios en esta sección." />
        ) : (
          <ul className="sga-announcement-list">
            {data.announcements.map((announcement) => (
              <li key={announcement.id}>
                <article>
                  <h3>{announcement.title}</h3>
                  <p className="sga-announcement-meta">
                    <time dateTime={announcement.created_at}>{publicationDate.format(new Date(announcement.created_at))}</time>
                    {" · "}Publicado por {personName(announcement.author)}
                  </p>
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
