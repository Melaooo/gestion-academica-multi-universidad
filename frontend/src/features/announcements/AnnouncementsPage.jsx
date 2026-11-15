import { useEffect, useId, useRef, useState } from "react";
import { useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Button, Card, ConfirmDialog, EmptyState, ErrorBlock, Field, FormError, LoadingRows, Notice, PageActions, TextArea } from "../../components/ui";
import { deleteAnnouncement, getSectionAnnouncements, publishAnnouncement, updateAnnouncement } from "./api";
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

function AnnouncementForm({ announcement, save, onSaved, onCancel, onInaccessible }) {
  const editing = Boolean(announcement);
  const [title, setTitle] = useState(announcement?.title ?? "");
  const [body, setBody] = useState(announcement?.body ?? "");
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const [published, setPublished] = useState(false);
  const editTitleId = useId();

  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    setPublished(false);
    const payload = { title: title.trim(), body: body.trim() };
    const titleError = validate(payload.title, "un título", TITLE_LIMIT);
    const bodyError = validate(payload.body, "un mensaje", BODY_LIMIT);
    setErrors({ title: titleError, body: bodyError });
    if (titleError || bodyError) return;

    submitting.current = true;
    setSaving(true);
    try {
      const saved = await save(payload);
      onSaved(saved);
      if (!editing) {
        setTitle("");
        setBody("");
        setPublished(true);
      }
    } catch (err) {
      if (err.status === 404 && onInaccessible) {
        onInaccessible(err);
      } else {
        const titleError = err.data?.title?.[0];
        const bodyError = err.data?.body?.[0];
        setErrors({
          title: titleError,
          body: bodyError,
          detail: err.data?.detail ?? (titleError || bodyError ? null
            : editing ? "No se pudo guardar el anuncio." : "No se pudo publicar el anuncio. Inténtalo de nuevo."),
        });
      }
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  const form = (
    <form className="sga-announcement-form" onSubmit={submit} noValidate aria-labelledby={editing ? editTitleId : undefined}>
      {editing && <h4 id={editTitleId}>Editar anuncio</h4>}
      <Field
        label="Título"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        hint={`Hasta ${TITLE_LIMIT} caracteres`}
        error={errors.title}
        required
        disabled={saving}
        autoFocus={editing}
      />
      <TextArea
        label="Mensaje"
        value={body}
        onChange={(event) => setBody(event.target.value)}
        hint={`Hasta ${BODY_LIMIT} caracteres`}
        error={errors.body}
        rows={5}
        required
        disabled={saving}
      />
      <FormError>{errors.detail}</FormError>
      {published && <Notice tone="success">El anuncio se publicó para toda la sección.</Notice>}
      <PageActions>
        <Button type="submit" pending={saving}>
          {editing ? (saving ? "Guardando…" : "Guardar cambios") : (saving ? "Publicando…" : "Publicar anuncio")}
        </Button>
        {editing && <Button variant="secondary" onClick={onCancel} disabled={saving}>Cancelar</Button>}
      </PageActions>
    </form>
  );
  return editing ? form : <Card title="Publicar anuncio">{form}</Card>;
}

export default function AnnouncementsPage() {
  const { sectionId } = useParams();
  return <SectionAnnouncements key={sectionId} sectionId={sectionId} />;
}

function SectionAnnouncements({ sectionId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [editingId, setEditingId] = useState(null);
  const [removal, setRemoval] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState(null);
  const [managementNotice, setManagementNotice] = useState(null);
  const removalPending = useRef(false);

  async function confirmRemoval() {
    if (!removal || removalPending.current) return;
    removalPending.current = true;
    setRemoving(true);
    setRemoveError(null);
    try {
      await deleteAnnouncement(removal.id);
      setData((current) => current && ({
        ...current,
        announcements: current.announcements.filter(({ id }) => id !== removal.id),
      }));
      setRemoval(null);
      setManagementNotice("El anuncio se retiró de la sección.");
    } catch (err) {
      setRemoveError(err.data?.detail ?? "No se pudo eliminar el anuncio. Inténtalo de nuevo.");
    } finally {
      removalPending.current = false;
      setRemoving(false);
    }
  }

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
        <div hidden={editingId !== null}>
          <AnnouncementForm
            save={(payload) => publishAnnouncement(sectionId, payload)}
            onSaved={(announcement) => setData((current) => current && ({
              ...current,
              announcements: [announcement, ...current.announcements],
            }))}
            onInaccessible={(err) => { setData(null); setError(err); }}
          />
        </div>
      ) : (
        <Notice tone="info" title="No se pueden publicar anuncios en esta sección.">{data.publish_blocker}</Notice>
      ))}
      {managementNotice && <Notice tone="success">{managementNotice}</Notice>}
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
                  {editingId === announcement.id ? (
                    <AnnouncementForm
                      announcement={announcement}
                      save={(payload) => updateAnnouncement(announcement.id, payload)}
                      onSaved={(updated) => {
                        setData((current) => current && ({
                          ...current,
                          announcements: current.announcements.map((item) => item.id === updated.id ? updated : item),
                        }));
                        setEditingId(null);
                        setManagementNotice("Se guardaron los cambios del anuncio.");
                      }}
                      onCancel={() => setEditingId(null)}
                    />
                  ) : (
                    <p className="sga-announcement-body">{announcement.body}</p>
                  )}
                  {data.viewer === "staff" && data.can_publish && announcement.can_manage && editingId === null && (
                    <div className="sga-announcement-actions">
                      <Button variant="secondary" onClick={() => {
                        setEditingId(announcement.id);
                        setManagementNotice(null);
                      }} aria-label={`Editar: ${announcement.title}`}>Editar</Button>
                      <Button variant="danger" onClick={() => {
                        setRemoval(announcement);
                        setRemoveError(null);
                        setManagementNotice(null);
                      }} aria-label={`Eliminar: ${announcement.title}`}>Eliminar</Button>
                    </div>
                  )}
                </article>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <ConfirmDialog
        open={removal !== null}
        title="Eliminar anuncio"
        description={removal && `«${removal.title}» dejará de aparecer para el profesor y los alumnos de esta sección.`}
        tone="danger"
        confirmLabel="Eliminar anuncio"
        pending={removing}
        error={removeError}
        onConfirm={confirmRemoval}
        onCancel={() => { if (!removalPending.current) setRemoval(null); }}
      />
    </div>
  );
}
