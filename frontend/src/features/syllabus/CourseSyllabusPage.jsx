import { useCallback, useEffect, useState } from "react";

import { FieldError } from "../academics/PeriodForm";
import OrgTopbar from "../organization/OrgTopbar";
import "../organization/organization.css";
import { getCurrentSyllabus, getSyllabusState, openSyllabus, saveSyllabus, submitSyllabus, syllabusFileUrl } from "./api";
import ConfirmBox from "./ConfirmBox";
import { EDITABLE_STATUSES, StatusBadge, formatDate } from "./statuses";
import "./syllabus.css";
import { useCourse } from "./useCourse";

// El backend acepta PDF de hasta 10 MB y revisa el contenido; aquí se avisa antes de subir.
const MAX_BYTES = 10 * 1024 * 1024;

function formatSize(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

// Tarjeta de un PDF (Figma J2 · 02): nombre, tamaño, cuándo se subió y, a la derecha, `action`.
function PdfCard({ name, size, url, detail, action }) {
  return (
    <div className="syl-file">
      <span className="syl-file-tag">PDF</span>
      <div className="syl-file-info">
        {url ? (
          <a className="syl-file-name" href={url} target="_blank" rel="noreferrer">
            {name}
          </a>
        ) : (
          <span className="syl-file-name">{name}</span>
        )}
        <span className="syl-file-meta">
          {formatSize(size)}
          {detail && ` · ${detail}`}
        </span>
      </div>
      {action}
    </div>
  );
}

// Datos del curso, solo para leer, como los campos del Figma (Sigla, Curso, Período, Sección).
function CourseFields({ section }) {
  const fields = [
    ["Sigla", section.course.code],
    ["Curso", section.course.name],
    ["Período", section.period.code],
    ["Sección", section.number],
  ];
  return (
    <div className="syl-fields">
      {fields.map(([label, value]) => (
        <div key={label} className="org-field">
          <span className="syl-field-label">{label}</span>
          <span className="syl-field-value">{value}</span>
        </div>
      ))}
    </div>
  );
}

// Syllabus del curso (E3-01, E3-02, E3-03, E3-12, y la parte del syllabus de E3-06, E3-10 y
// E3-11). Es un PDF estandarizado: el profesor lo sube y lo envía, y el Admin de Carrera lo
// revisa a mano. La propuesta es del curso, así que la comparten sus profesores. El alumno solo
// ve la versión vigente (E3-13).
export default function CourseSyllabusPage() {
  const { section, found, isProfessor } = useCourse();

  return (
    <section className="org-page">
      <OrgTopbar
        breadcrumb={[
          { label: "Inicio", to: "/inicio" },
          { label: "Mis cursos", to: "/mis-cursos" },
          { label: section ? section.course.code : "Curso" },
          { label: "Syllabus" },
        ]}
        title={isProfessor ? "Proponer syllabus" : "Syllabus"}
      />
      <div className="org-content">
        {found === null && <p className="org-empty">Cargando…</p>}
        {found === false && <p className="org-error">El curso no existe.</p>}
        {section && (
          <>
            <CourseFields section={section} />
            {isProfessor ? (
              <ProfessorSyllabus courseId={section.course.id} />
            ) : (
              <StudentSyllabus courseId={section.course.id} />
            )}
          </>
        )}
      </div>
    </section>
  );
}

function ProfessorSyllabus({ courseId }) {
  // { current, open }: la versión vigente y la propuesta abierta del curso, o null.
  const [state, setState] = useState(null);
  // PDF elegido y todavía sin guardar, y el motivo del cambio que se está escribiendo.
  const [staged, setStaged] = useState(null);
  const [reason, setReason] = useState("");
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
    }
  }

  const open = state?.open;
  // Hay algo que guardar: un PDF elegido o un motivo distinto del guardado.
  const dirty = Boolean(staged) || (Boolean(open) && reason !== (open.change_reason ?? ""));

  // Guarda el PDF elegido y el motivo, si cambiaron. Devuelve la propuesta guardada, o null si falló.
  async function save() {
    if (!dirty) return open;
    try {
      const saved = await saveSyllabus(open.id, { file: staged, changeReason: reason });
      setState((prev) => ({ ...prev, open: saved }));
      setStaged(null);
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
    return errors.detail ? <p className="org-error">{errors.detail}</p> : <p className="org-empty">Cargando…</p>;
  }

  const { current } = state;
  const header = (
    <>
      <h3 className="org-section-title">Syllabus del curso</h3>
      {errors.detail && <p className="org-error">{errors.detail}</p>}
      {message && <p className="syl-notice">{message}</p>}
    </>
  );

  // Sin propuesta abierta: la versión vigente, si hay, y el botón para abrir una propuesta.
  if (!open) {
    return (
      <>
        {header}
        {current ? (
          <PdfCard
            {...current.file}
            url={syllabusFileUrl(current.file)}
            detail={`vigente, aprobado el ${formatDate(current.reviewed_at)}`}
          />
        ) : (
          <p className="org-empty">Este curso todavía no tiene syllabus.</p>
        )}
        <div className="org-actions">
          <button className="org-btn-primary" type="button" disabled={sending} onClick={handleOpen}>
            {current ? "Proponer cambio" : "Crear syllabus"}
          </button>
        </div>
      </>
    );
  }

  const editable = EDITABLE_STATUSES.includes(open.status) && open.course.is_active;
  // Con versión vigente, la propuesta es un cambio y necesita su motivo para enviarse (E3-12).
  const isChange = Boolean(current);
  const picker = editable && (
    <label className="org-btn-secondary syl-file-pick">
      {staged || open.file ? "Reemplazar" : "Subir PDF"}
      {/* Oculto a la vista pero no con hidden, para que reciba el foco y se pueda elegir con el teclado. */}
      <input
        type="file"
        className="bo-sr-only"
        accept="application/pdf"
        aria-label="Archivo PDF del syllabus"
        onChange={handlePick}
      />
    </label>
  );

  return (
    <>
      {header}
      <div className="syl-summary">
        <StatusBadge status={open.status} />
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
      {open.rejection_reason && (
        <div className="syl-rejection">
          <strong>{open.status === "rejected" ? "Motivo del rechazo" : "Motivo del rechazo anterior"}</strong>
          {open.rejection_reason}
        </div>
      )}
      {open.status === "in_review" && (
        <p className="syl-notice">El syllabus está en revisión del Admin de Carrera. No se puede cambiar hasta que lo resuelva.</p>
      )}
      {!open.course.is_active && (
        <p className="syl-notice">El curso está desactivado: puedes consultar el syllabus, pero no cambiarlo.</p>
      )}
      {staged ? (
        <PdfCard name={staged.name} size={staged.size} detail="sin guardar" action={picker} />
      ) : open.file ? (
        <PdfCard
          {...open.file}
          url={syllabusFileUrl(open.file)}
          detail={`actualizado el ${formatDate(open.updated_at)}`}
          action={picker}
        />
      ) : (
        <div className="syl-file syl-file-empty">
          <span>Todavía no subes el syllabus. Sube el PDF.</span>
          {picker}
        </div>
      )}
      <FieldError messages={errors.file} />
      {isChange && (
        <div className="org-field">
          <label htmlFor="change_reason">Motivo del cambio</label>
          {editable ? (
            <textarea
              className="org-input"
              id="change_reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Qué cambia respecto del syllabus vigente y por qué. Es obligatorio para enviarlo."
            />
          ) : (
            <p className="syl-field-value">{open.change_reason || "—"}</p>
          )}
        </div>
      )}
      <FieldError messages={errors.change_reason} />
      {isChange && (
        <p className="syl-notice">
          Versión vigente:{" "}
          <a className="org-link" href={syllabusFileUrl(current.file)} target="_blank" rel="noreferrer">
            {current.file.name}
          </a>
          . Los alumnos la siguen viendo hasta que se apruebe la nueva.
        </p>
      )}
      {editable &&
        (confirming ? (
          <ConfirmBox
            id="syl-confirm-syllabus"
            text="¿Enviar el syllabus a aprobación? Se guardarán tus cambios y no podrás cambiarlo mientras el Admin de Carrera lo revisa."
            confirmLabel="Sí, enviar"
            onConfirm={handleSubmit}
            onCancel={() => setConfirming(false)}
          />
        ) : (
          // Textos y orden del Figma (J2 · 02 Proponer syllabus): la acción principal va primero.
          <div className="org-actions">
            <button className="org-btn-primary" type="button" disabled={sending} onClick={() => setConfirming(true)}>
              Enviar a aprobación
            </button>
            <button className="org-btn-secondary" type="button" disabled={sending || !dirty} onClick={handleSave}>
              Guardar borrador
            </button>
          </div>
        ))}
    </>
  );
}

// El syllabus vigente del curso, para el alumno: el PDF para verlo o descargarlo. La API no le
// manda quién lo envió ni quién lo aprobó.
function StudentSyllabus({ courseId }) {
  const [syllabus, setSyllabus] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    getCurrentSyllabus(courseId)
      .then(setSyllabus)
      .catch((err) => setError(err.data?.detail ?? "No se pudo cargar el syllabus."));
  }, [courseId]);

  return (
    <>
      <h3 className="org-section-title">Syllabus del curso</h3>
      {error && <p className="syl-notice">{error}</p>}
      {syllabus === null && !error && <p className="org-empty">Cargando…</p>}
      {syllabus && (
        <PdfCard
          {...syllabus.file}
          url={syllabusFileUrl(syllabus.file)}
          detail={`aprobado el ${formatDate(syllabus.reviewed_at)}`}
          action={
            <a className="org-btn-secondary syl-file-pick" href={syllabusFileUrl(syllabus.file)} target="_blank" rel="noreferrer">
              Ver PDF
            </a>
          }
        />
      )}
    </>
  );
}
