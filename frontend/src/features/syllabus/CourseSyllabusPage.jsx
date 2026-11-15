import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorBlock,
  FilterChips,
  LoadingRows,
  Notice,
  PageActions,
  TextArea,
} from "../../components/ui";
import { getCurrentSyllabus, getSyllabusState, openSyllabus, saveSyllabus, submitSyllabus, syllabusFileUrl } from "./api";
import CourseFields from "./CourseFields";
import DownloadPdfButton from "./DownloadPdfButton";
import ExternalLink from "./ExternalLink";
import { EDITABLE_STATUSES, ProposalStatus, formatDate } from "./statuses";
import SyllabusEditor from "./SyllabusEditor";
import "./syllabus.css";
import { useCourse } from "./useCourse";
import { UnsavedChangesDialog, useUnsavedChanges } from "./useUnsavedChanges";
import WrittenSyllabus from "./WrittenSyllabus";

// Un syllabus es un PDF o un texto redactado en la plataforma, no los dos (E3-14).
const FORMATS = [
  { value: "pdf", label: "Subir PDF" },
  { value: "text", label: "Redactar en la plataforma" },
];

// El backend acepta PDF de hasta 10 MB y revisa el contenido; aquí se avisa antes de subir.
const MAX_BYTES = 10 * 1024 * 1024;

const SIZE_FORMAT = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 });

function formatSize(bytes) {
  return bytes >= 1024 * 1024
    ? `${SIZE_FORMAT.format(bytes / 1024 / 1024)} MB`
    : `${SIZE_FORMAT.format(Math.max(1, Math.round(bytes / 1024)))} KB`;
}

// Fila de un PDF (Figma J2 · 02): etiqueta «PDF», nombre, tamaño, cuándo se subió y, a la derecha, `action`.
function PdfFile({ name, size, url, detail, action }) {
  return (
    <div className="sga-syllabus-file">
      <span className="sga-syllabus-file__tag" aria-hidden="true">
        PDF
      </span>
      <div className="sga-syllabus-file__info">
        {url ? (
          <ExternalLink className="sga-link sga-syllabus-file__name" href={url}>
            {name}
          </ExternalLink>
        ) : (
          <span className="sga-syllabus-file__name">{name}</span>
        )}
        <span className="sga-syllabus-file__meta">
          <span className="sga-num">{formatSize(size)}</span>
          {detail && ` · ${detail}`}
        </span>
      </div>
      {action}
    </div>
  );
}

// Errores de la API para un campo (lista de textos). `id` lo enlaza al campo (aria-describedby).
function Errors({ messages, id }) {
  return messages ? (
    <p className="sga-field__error" id={id} role="alert">
      {messages.join(" ")}
    </p>
  ) : null;
}

// Syllabus del curso (E3-01, E3-02, E3-03, E3-12, E3-14, y la parte del syllabus de E3-06, E3-10
// y E3-11). Es un PDF que el profesor sube o un texto en Markdown que redacta aquí (E3-14), y el
// Admin de Carrera lo revisa a mano. La propuesta es del curso, así que la comparten sus
// profesores. El alumno solo ve la versión vigente (E3-13).
export default function CourseSyllabusPage() {
  const { sectionId } = useParams();
  const { section, found, isProfessor } = useCourse();

  usePageTitle(isProfessor ? "Proponer syllabus" : "Syllabus", [
    { label: "Inicio", to: "/inicio" },
    { label: "Mis cursos", to: "/mis-cursos" },
    { label: section ? section.course.code : "Curso", to: `/mis-cursos/${sectionId}` },
    { label: "Syllabus" },
  ]);

  // El cronograma de la sección tiene su propia pantalla; se llega desde la tarjeta del syllabus.
  const scheduleLink = (
    <Button variant="ghost" icon="calendar" to={`/mis-cursos/${sectionId}/cronograma`}>
      Ver cronograma
    </Button>
  );

  return (
    <div className="sga-page">
      {found === null && (
        <Card title="Syllabus del curso">
          <LoadingRows rows={2} columns={3} />
        </Card>
      )}
      {found === false && <Notice tone="danger">El curso no existe.</Notice>}
      {section && (
        <>
          <CourseFields
            fields={[
              ["Sigla", section.course.code],
              ["Curso", section.course.name],
              ["Período", section.period.code],
            ]}
          />
          {isProfessor ? (
            <ProfessorSyllabus courseId={section.course.id} actions={scheduleLink} />
          ) : (
            <StudentSyllabus courseId={section.course.id} actions={scheduleLink} />
          )}
        </>
      )}
    </div>
  );
}

function ProfessorSyllabus({ courseId, actions }) {
  // { current, open }: la versión vigente y la propuesta abierta del curso, o null.
  const [state, setState] = useState(null);
  // PDF elegido y todavía sin guardar, y el motivo del cambio que se está escribiendo.
  const [staged, setStaged] = useState(null);
  const [reason, setReason] = useState("");
  // Formato de la propuesta («pdf» o «text») y el texto redactado que se está escribiendo (E3-14).
  const [format, setFormat] = useState("pdf");
  const [text, setText] = useState("");
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(
    () =>
      getSyllabusState(courseId)
        .then((data) => {
          setState(data);
          setReason(data.open?.change_reason ?? "");
          setStaged(null);
          setText(data.open?.content ?? "");
          setFormat(data.open?.content ? "text" : "pdf");
        })
        .catch((err) => setErrors({ detail: err.data?.detail ?? "No se pudo cargar el syllabus." })),
    [courseId],
  );

  useEffect(() => {
    load();
  }, [load]);

  // 400: errores junto al archivo o al motivo. 409: la propuesta cambió de estado, así que se
  // muestra el detail y se vuelve a cargar. 403 (no dicta el curso) y 404: el detail tal cual.
  function handleError(err, fallback) {
    if (err.status === 400 && err.data) {
      setErrors(err.data);
      return;
    }
    setErrors({ detail: err.data?.detail ?? fallback });
    if (err.status === 409) load();
  }

  async function handleOpen() {
    setSending(true);
    setErrors({});
    setMessage(null);
    try {
      await openSyllabus(courseId);
      await load();
    } catch (err) {
      handleError(err, "No se pudo crear la propuesta.");
    }
    setSending(false);
  }

  function handlePick(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    setMessage(null);
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setErrors({ file: ["El archivo debe ser un PDF."] });
    } else if (file.size > MAX_BYTES) {
      setErrors({ file: ["El archivo no puede pesar más de 10 MB."] });
    } else {
      setErrors({});
      setStaged(file);
      refocusPicker.current = true;
    }
  }

  // Cambiar de formato no guarda nada: el PDF elegido se descarta y el texto escrito se conserva
  // por si se vuelve a «Redactar». Lo guardado cambia recién al guardar.
  function changeFormat(next) {
    setFormat(next);
    setStaged(null);
    setErrors({});
    setMessage(null);
  }

  const open = state?.open;
  // Hay algo que guardar: un PDF elegido, un texto distinto del guardado (según el formato
  // elegido) o un motivo distinto del guardado.
  const dirty =
    Boolean(open) &&
    ((format === "pdf" && Boolean(staged)) ||
      (format === "text" && text !== (open.content ?? "")) ||
      reason !== (open.change_reason ?? ""));
  // Con cambios sin guardar, salir de la pantalla pide confirmación.
  const blocker = useUnsavedChanges(dirty);

  // El selector de archivo cambia de lugar al elegir el primer PDF; el foco lo sigue.
  const picker = useRef(null);
  const refocusPicker = useRef(false);
  useEffect(() => {
    if (!refocusPicker.current) return;
    refocusPicker.current = false;
    picker.current?.focus();
  }, [staged]);

  // Guarda el PDF elegido y el motivo, si cambiaron. Devuelve la propuesta guardada, o null si falló.
  async function save() {
    if (!dirty) return open;
    try {
      const content = format === "pdf" ? { file: staged } : { content: text };
      const saved = await saveSyllabus(open.id, { ...content, changeReason: reason });
      setState((prev) => ({ ...prev, open: saved }));
      setStaged(null);
      setText(saved.content ?? "");
      return saved;
    } catch (err) {
      handleError(err, "No se pudo guardar el syllabus.");
      return null;
    }
  }

  async function handleSave() {
    setSending(true);
    setErrors({});
    setMessage(null);
    if (await save()) setMessage("Borrador guardado.");
    setSending(false);
  }

  // Enviar guarda primero, para que se revise lo que el profesor ve en pantalla.
  async function handleSubmit() {
    setConfirming(false);
    setSending(true);
    setErrors({});
    setMessage(null);
    const saved = await save();
    if (saved) {
      try {
        const submitted = await submitSyllabus(saved.id);
        setState((prev) => ({ ...prev, open: submitted }));
        setMessage("Syllabus enviado a aprobación.");
      } catch (err) {
        handleError(err, "No se pudo enviar el syllabus.");
      }
    }
    setSending(false);
  }

  if (state === null) {
    return errors.detail ? (
      <ErrorBlock message={errors.detail} onRetry={load} />
    ) : (
      <Card title="Syllabus del curso" actions={actions}>
        <LoadingRows rows={2} columns={3} />
      </Card>
    );
  }

  const { current } = state;
  const notices = (
    <>
      {errors.detail && <Notice tone="danger">{errors.detail}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}
    </>
  );

  // Sin propuesta abierta: la versión vigente, si hay, y el botón para abrir una propuesta.
  if (!open) {
    return (
      <>
        {notices}
        <Card title="Syllabus del curso" actions={actions}>
          {current?.content ? (
            <WrittenSyllabus
              course={current.course}
              content={current.content}
              detail={`vigente, aprobado el ${formatDate(current.reviewed_at)}`}
            />
          ) : current ? (
            <PdfFile
              {...current.file}
              url={syllabusFileUrl(current.file)}
              detail={`vigente, aprobado el ${formatDate(current.reviewed_at)}`}
            />
          ) : (
            <EmptyState>Este curso todavía no tiene syllabus.</EmptyState>
          )}
        </Card>
        <PageActions>
          <Button size="lg" pending={sending} onClick={handleOpen}>
            {current ? "Proponer cambio" : "Crear syllabus"}
          </Button>
        </PageActions>
      </>
    );
  }

  const editable = EDITABLE_STATUSES.includes(open.status) && open.course.is_active;
  // Con versión vigente, la propuesta es un cambio y necesita su motivo para enviarse (E3-12).
  const isChange = Boolean(current);
  const writing = editable && format === "text";
  // Guardar un formato borra el otro (E3-14): se avisa antes.
  const replacesPdf = writing && Boolean(open.file) && text.trim() !== "";
  const replacesText = editable && format === "pdf" && Boolean(staged) && Boolean(open.content);
  const pickLabel = staged || open.file ? "Reemplazar" : "Subir PDF";
  const pickerField = editable && (
    <label className="sga-btn sga-btn--secondary sga-btn--md sga-syllabus-pick">
      <span>{pickLabel}</span>
      {/* Oculto a la vista pero no con hidden, para que reciba el foco y se pueda elegir con el teclado.
          Su nombre empieza por el texto visible del botón, para quien lo dicta por voz. */}
      <input
        ref={picker}
        type="file"
        className="sga-sr-only"
        accept="application/pdf"
        aria-label={`${pickLabel} ${pickLabel === "Subir PDF" ? "del" : "el PDF del"} syllabus`}
        aria-invalid={errors.file ? true : undefined}
        aria-describedby={errors.file ? "syllabus-file-error" : undefined}
        onChange={handlePick}
      />
    </label>
  );

  return (
    <>
      {notices}
      {open.rejection_reason && (
        <Notice tone="warning" title={open.status === "rejected" ? "Motivo del rechazo" : "Motivo del rechazo anterior"}>
          {open.rejection_reason}
        </Notice>
      )}
      {open.status === "in_review" && (
        <Notice tone="info">El syllabus está en revisión del Admin de Carrera. No se puede cambiar hasta que lo resuelva.</Notice>
      )}
      {!open.course.is_active && (
        <Notice tone="warning">El curso está desactivado: puedes consultar el syllabus, pero no cambiarlo.</Notice>
      )}
      <Card title="Syllabus del curso" actions={actions}>
        <div className="sga-syllabus-stack">
          <div className="sga-syllabus-summary">
            <ProposalStatus status={open.status} />
            {open.submitted_at && (
              <span>
                Enviado el {formatDate(open.submitted_at)} por {open.submitted_by}
              </span>
            )}
            {open.status === "rejected" && (
              <span>
                Rechazado el {formatDate(open.reviewed_at)} por {open.reviewed_by}
              </span>
            )}
          </div>
          {editable && (
            <div className="sga-syllabus-format">
              <p className="sga-syllabus-label">Formato del syllabus</p>
              <FilterChips label="Formato del syllabus" options={FORMATS} value={format} onChange={changeFormat} />
            </div>
          )}
          {replacesPdf && (
            <Notice tone="warning">
              Al guardar, el texto redactado reemplazará al PDF de la propuesta ({open.file.name}). Un syllabus es un PDF o un
              texto, no los dos.
            </Notice>
          )}
          {replacesText && (
            <Notice tone="warning">
              Al guardar, el PDF reemplazará al texto redactado de la propuesta. Un syllabus es un PDF o un texto, no los dos.
            </Notice>
          )}
          {writing ? (
            <>
              {text.trim() && (
                <div className="sga-syllabus-text-head">
                  <span>Puedes descargar lo que llevas escrito, aunque no esté guardado.</span>
                  <DownloadPdfButton course={open.course} content={text} detail="propuesta en borrador" />
                </div>
              )}
              <SyllabusEditor value={text} onChange={setText} error={errors.content?.join(" ")} />
            </>
          ) : !editable && open.content ? (
            <WrittenSyllabus
              course={open.course}
              content={open.content}
              detail={`propuesta actualizada el ${formatDate(open.updated_at)}`}
            />
          ) : staged ? (
            <PdfFile name={staged.name} size={staged.size} detail="sin guardar" action={pickerField} />
          ) : open.file ? (
            <PdfFile
              {...open.file}
              url={syllabusFileUrl(open.file)}
              detail={`actualizado el ${formatDate(open.updated_at)}`}
              action={pickerField}
            />
          ) : (
            <div className="sga-syllabus-file sga-syllabus-file--empty">
              <span className="sga-syllabus-file__info">Todavía no subes el syllabus. Sube el PDF.</span>
              {pickerField}
            </div>
          )}
          <Errors messages={errors.file} id="syllabus-file-error" />
          {isChange &&
            (editable ? (
              <TextArea
                label="Motivo del cambio"
                id="change_reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                hint="Qué cambia respecto del syllabus vigente y por qué. Es obligatorio para enviarlo."
                error={errors.change_reason?.join(" ")}
              />
            ) : (
              <div>
                <p className="sga-syllabus-label">Motivo del cambio</p>
                <p>
                  {open.change_reason || (
                    <span className="sga-dash">
                      —<span className="sga-sr-only"> sin motivo</span>
                    </span>
                  )}
                </p>
              </div>
            ))}
          {!(isChange && editable) && <Errors messages={errors.change_reason} />}
          {isChange && (
            <Notice tone="info">
              Versión vigente:{" "}
              {current.file ? (
                <ExternalLink href={syllabusFileUrl(current.file)}>{current.file.name}</ExternalLink>
              ) : (
                `texto redactado, aprobado el ${formatDate(current.reviewed_at)}`
              )}
              . Los alumnos la siguen viendo hasta que se apruebe la nueva.
            </Notice>
          )}
        </div>
      </Card>
      {editable && (
        // Textos y orden del Figma (J2 · 02 Proponer syllabus): la acción principal va primero.
        <PageActions>
          <Button size="lg" disabled={sending} onClick={() => setConfirming(true)}>
            Enviar a aprobación
          </Button>
          <Button size="lg" variant="secondary" disabled={sending || !dirty} onClick={handleSave}>
            Guardar borrador
          </Button>
        </PageActions>
      )}
      <ConfirmDialog
        open={confirming}
        title="¿Enviar el syllabus a aprobación?"
        description="Se guardarán tus cambios y no podrás cambiarlo mientras el Admin de Carrera lo revisa."
        confirmLabel="Sí, enviar"
        pending={sending}
        onConfirm={handleSubmit}
        onCancel={() => setConfirming(false)}
      />
      <UnsavedChangesDialog blocker={blocker} />
    </>
  );
}

// El syllabus vigente del curso, para el alumno: el PDF para verlo o descargarlo, o el texto
// redactado con «Descargar PDF» (E3-14). La API no le manda quién lo envió ni quién lo aprobó.
function StudentSyllabus({ courseId, actions }) {
  const [syllabus, setSyllabus] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    setError(null);
    getCurrentSyllabus(courseId)
      .then(setSyllabus)
      .catch((err) => setError(err));
  }, [courseId]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <Card title="Syllabus del curso" actions={actions}>
      {error ? (
        // 404: todavía no hay syllabus aprobado; cualquier otro error se muestra tal cual.
        error.status === 404 ? (
          <EmptyState>{error.data?.detail ?? "El curso todavía no tiene un syllabus aprobado."}</EmptyState>
        ) : (
          <ErrorBlock message={error.data?.detail ?? "No se pudo cargar el syllabus."} onRetry={load} />
        )
      ) : syllabus?.content ? (
        <WrittenSyllabus course={syllabus.course} content={syllabus.content} detail={`aprobado el ${formatDate(syllabus.reviewed_at)}`} />
      ) : syllabus ? (
        <PdfFile
          {...syllabus.file}
          url={syllabusFileUrl(syllabus.file)}
          detail={`aprobado el ${formatDate(syllabus.reviewed_at)}`}
          action={
            <ExternalLink className="sga-btn sga-btn--secondary sga-btn--md" href={syllabusFileUrl(syllabus.file)}>
              <span>Ver PDF</span>
            </ExternalLink>
          }
        />
      ) : (
        <LoadingRows rows={2} columns={3} />
      )}
    </Card>
  );
}
