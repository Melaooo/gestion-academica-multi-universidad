import { useCallback, useEffect, useRef, useState } from "react";
import { useOutletContext, useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  ErrorBlock,
  Field,
  Icon,
  LoadingRows,
  Notice,
  StatusChip,
} from "../../components/ui";
import { deleteMaterial, getSectionMaterials, materialFileUrl, replaceMaterial, uploadMaterial } from "./api";
import { ACCEPT, checkFile, formatDateTime, formatSize, opensInBrowser, typeLabel } from "./files";
import "./materials.css";

// El breadcrumb según de dónde se llega: el profesor, desde el panel del curso; el ayudante,
// desde Secciones de apoyo, que no tiene una pantalla por sección.
function breadcrumb(from, sectionId, course) {
  if (from === "support") {
    return [{ label: "Inicio", to: "/inicio" }, { label: "Secciones de apoyo", to: "/secciones-de-apoyo" }, { label: "Material" }];
  }
  if (from === "history") {
    // Desde el historial (E9-04): se vuelve al historial, no a Mis cursos.
    return [
      { label: "Inicio", to: "/inicio" },
      { label: "Historial académico", to: "/mi-historial" },
      { label: course ? course.code : "Curso" },
      { label: "Material" },
    ];
  }
  return [
    { label: "Inicio", to: "/inicio" },
    { label: "Mis cursos", to: "/mis-cursos" },
    { label: course ? course.code : "Curso", to: `/mis-cursos/${sectionId}` },
    { label: "Material" },
  ];
}

// Estado de cada archivo de la cola de subida: etiqueta del chip y su tono.
const QUEUE_STATUS = {
  waiting: { label: "En espera", tone: "neutral" },
  uploading: { label: "Subiendo", tone: "info" },
  done: { label: "Subido", tone: "success" },
  failed: { label: "No subido", tone: "danger" },
};

// Por qué la API no guardó un archivo: el error del campo (400), el de la sección (404 o 409)
// o, si no responde, uno genérico.
function uploadError(err, fallback = "No se pudo subir el archivo.") {
  return err.data?.file?.join(" ") ?? err.data?.detail ?? fallback;
}

function personName(user) {
  return user.full_name || user.email;
}

// Nombre del material: abre en otra pestaña si es PDF o imagen; si no, lo descarga.
function MaterialLink({ material }) {
  const href = materialFileUrl(material);
  if (opensInBrowser(material.content_type)) {
    return (
      <a className="sga-link sga-materials-link" href={href} target="_blank" rel="noreferrer">
        {material.name} <Icon name="external" size={14} />
        <span className="sga-sr-only">(abre en otra pestaña)</span>
      </a>
    );
  }
  return (
    <a className="sga-link sga-materials-link" href={href}>
      {material.name} <Icon name="download" size={14} />
      <span className="sga-sr-only">(descarga el archivo)</span>
    </a>
  );
}

// Fecha de publicación y, si el archivo se reemplazó (E4-03), cuándo y, para el profesor y el
// ayudante, quién lo hizo. Al alumno la API no le manda quién (E4-05).
function Published({ material }) {
  return (
    <>
      {formatDateTime(material.created_at)}
      {material.replaced_at &&
        (material.replaced_by ? (
          <span className="sga-materials-replaced">
            Reemplazado el {formatDateTime(material.replaced_at)} por {personName(material.replaced_by)}
          </span>
        ) : (
          <span className="sga-materials-replaced">Actualizado el {formatDateTime(material.replaced_at)}</span>
        ))}
    </>
  );
}

const NAME = { key: "name", label: "Nombre", render: (material) => <MaterialLink material={material} /> };
const TYPE = { key: "type", label: "Tipo", render: (material) => typeLabel(material.content_type) };
const SIZE = {
  key: "size",
  label: "Tamaño",
  align: "right",
  render: (material) => <span className="sga-num">{formatSize(material.size)}</span>,
};
const PUBLISHED = { key: "created_at", label: "Publicado", render: (material) => <Published material={material} /> };

// El profesor y el ayudante ven quién subió cada archivo; el alumno no (E4-05).
const STAFF_COLUMNS = [
  NAME,
  TYPE,
  SIZE,
  { key: "uploaded_by", label: "Subido por", render: (material) => personName(material.uploaded_by) },
  PUBLISHED,
];
const STUDENT_COLUMNS = [NAME, TYPE, SIZE, PUBLISHED];

// Lo que pasó con cada archivo elegido. Se anuncia a los lectores de pantalla a medida que avanza.
function UploadQueue({ items }) {
  return (
    <ul className="sga-materials-queue" aria-label="Archivos elegidos" aria-live="polite">
      {items.map((item) => {
        const status = QUEUE_STATUS[item.status];
        return (
          <li key={item.key} className="sga-materials-queue__item">
            <StatusChip tone={status.tone}>{status.label}</StatusChip>
            <span className="sga-materials-queue__name">{item.name}</span>
            {item.status === "done" && item.savedAs !== item.name && (
              <span className="sga-materials-queue__detail">quedó como {item.savedAs}</span>
            )}
            {item.status === "failed" && <span className="sga-materials-queue__detail">{item.message}</span>}
          </li>
        );
      })}
    </ul>
  );
}

// Material de una sección (E4-01 a E4-06): el profesor de la sección o su ayudante consultan lo
// publicado, suben archivos y reemplazan o eliminan cada uno; el alumno inscrito lo consulta y lo
// descarga. Qué ve cada uno lo dice la API en `viewer`, porque una cuenta puede ser profesor en
// una sección y alumno en otra. Se eligen varios a la vez y se
// suben de a uno, en orden; cada uno muestra si quedó y, si no, por qué. Al terminar, la lista se
// vuelve a pedir a la API para mostrar lo que quedó guardado. Un archivo que no se subió se
// vuelve a elegir. Reemplazar no pide confirmación, porque elegir el archivo ya es la acción;
// eliminar sí, nombrando el archivo.
export default function MaterialPage({ from = "course" }) {
  const { sectionId } = useParams();
  const { session } = useOutletContext();
  // { section, can_upload, materials }, o null mientras carga.
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  // Archivos de la última vez que se eligieron: { key, name, file, status, message, savedAs }.
  const [queue, setQueue] = useState([]);
  const [uploading, setUploading] = useState(false);
  // Resultado de reemplazar o eliminar: { tone, text, focus }. Con `focus`, el aviso recibe el foco.
  const [notice, setNotice] = useState(null);
  const noticeRef = useRef(null);
  // El material que se está reemplazando, y el que espera confirmación para eliminarse.
  const [replacingId, setReplacingId] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);

  const load = useCallback(
    () =>
      getSectionMaterials(sectionId)
        .then((result) => {
          setData(result);
          setError(null);
        })
        .catch((err) => setError(err)),
    [sectionId],
  );

  useEffect(() => {
    load();
  }, [load]);

  // Después de eliminar, la fila del botón que abrió el diálogo desaparece: el foco pasa al aviso,
  // que el lector de pantalla anuncia, en vez de perderse en <body>. Corre después de que el
  // diálogo devuelve el foco a ese botón.
  useEffect(() => {
    if (notice?.focus) noticeRef.current?.focus();
  }, [notice]);

  usePageTitle("Material", breadcrumb(from, sectionId, data?.section.course));

  function updateItem(key, fields) {
    setQueue((items) => items.map((item) => (item.key === key ? { ...item, ...fields } : item)));
  }

  async function handlePick(event) {
    const files = Array.from(event.target.files);
    event.target.value = "";
    if (files.length === 0) return;
    // Lo que no tiene una extensión aceptada o pesa más de 10 MB no se envía.
    const items = files.map((file, index) => {
      const problem = checkFile(file);
      return { key: `${Date.now()}-${index}`, name: file.name, file, status: problem ? "failed" : "waiting", message: problem };
    });
    setQueue(items);
    setNotice(null);
    setUploading(true);
    for (const item of items) {
      if (item.status === "failed") continue;
      updateItem(item.key, { status: "uploading" });
      try {
        const material = await uploadMaterial(sectionId, item.file);
        updateItem(item.key, { status: "done", savedAs: material.name });
      } catch (err) {
        updateItem(item.key, { status: "failed", message: uploadError(err) });
      }
    }
    await load();
    setUploading(false);
  }

  async function handleReplace(material, event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    setQueue([]);
    const problem = checkFile(file);
    if (problem) {
      setNotice({ tone: "danger", text: `No se reemplazó ${material.name}: ${problem}` });
      return;
    }
    setNotice(null);
    setReplacingId(material.id);
    try {
      const saved = await replaceMaterial(material.id, file);
      setNotice({
        tone: "success",
        text:
          saved.name === material.name
            ? `Se reemplazó ${material.name}.`
            : `Se reemplazó ${material.name}; ahora se llama ${saved.name}.`,
      });
    } catch (err) {
      const reason = uploadError(err, "no se pudo subir el archivo.");
      setNotice({ tone: "danger", text: `No se reemplazó ${material.name}: ${reason}` });
    }
    await load();
    setReplacingId(null);
  }

  function closeDelete() {
    setToDelete(null);
    setDeleteError(null);
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteMaterial(toDelete.id);
      setQueue([]);
      setNotice({ tone: "success", text: `Se eliminó ${toDelete.name}.`, focus: true });
      setToDelete(null);
      await load();
    } catch (err) {
      if (err.status === 404 || err.status === 409) {
        // Ya no está, o la sección dejó de recibir cambios: reintentar daría lo mismo, así que el
        // diálogo se cierra, el motivo queda en un aviso y la lista se actualiza.
        const reason = err.data?.detail ?? "ya no se puede eliminar.";
        setNotice({ tone: "danger", text: `No se eliminó ${toDelete.name}: ${reason}`, focus: true });
        setToDelete(null);
        await load();
      } else {
        // Cualquier otro error (por ejemplo, sin conexión) deja el diálogo abierto para reintentar.
        setDeleteError(err.data?.detail ?? "No se pudo eliminar el material.");
      }
    }
    setDeleting(false);
  }

  if (error && !data) {
    return (
      <div className="sga-page">
        {error.status === 404 ? (
          <Notice tone="danger">{error.data?.detail ?? "La sección no existe."}</Notice>
        ) : (
          <ErrorBlock message={error.data?.detail ?? "No se pudo cargar el material."} onRetry={load} />
        )}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sga-page">
        <Card title="Material publicado">
          <LoadingRows rows={3} columns={5} />
        </Card>
      </div>
    );
  }

  const { section, viewer, can_upload: canUpload, materials } = data;
  const staff = viewer === "staff";
  const finished = !uploading && queue.length > 0;
  const uploaded = queue.filter((item) => item.status === "done").length;
  // Mientras se sube, se reemplaza o se elimina, no se empieza otra operación.
  const busy = uploading || replacingId !== null || deleting;
  // El ayudante de una universidad que no usa roles de apoyo (E1-09) solo consulta, como en las notas.
  const supportRolesOff = from === "support" && session.user.university?.uses_support_roles === false;

  // Reemplazar y Eliminar, solo si la sección recibe cambios. Sus nombres accesibles empiezan por
  // el texto visible y nombran el archivo.
  const columns = !staff
    ? STUDENT_COLUMNS
    : canUpload
    ? [
        ...STAFF_COLUMNS,
        {
          key: "actions",
          label: "",
          srLabel: "Acciones",
          render: (material) => (
            <div className="sga-materials-row-actions">
              <label className="sga-btn sga-btn--ghost sga-btn--md sga-materials-pick" aria-disabled={busy || undefined}>
                {replacingId === material.id ? (
                  <span className="sga-spinner" aria-hidden="true" />
                ) : (
                  <Icon name="swap" size={16} />
                )}
                <span>{replacingId === material.id ? "Reemplazando…" : "Reemplazar"}</span>
                <input
                  type="file"
                  className="sga-sr-only"
                  accept={ACCEPT}
                  aria-label={`Reemplazar ${material.name}`}
                  disabled={busy}
                  onChange={(event) => handleReplace(material, event)}
                />
              </label>
              <Button
                variant="ghost"
                icon="trash"
                aria-label={`Eliminar ${material.name}`}
                disabled={busy}
                onClick={() => setToDelete(material)}
              >
                Eliminar
              </Button>
            </div>
          ),
        },
      ]
    : STAFF_COLUMNS;

  const picker = canUpload && (
    <label className="sga-btn sga-btn--primary sga-btn--md sga-materials-pick" aria-disabled={busy || undefined}>
      {uploading ? <span className="sga-spinner" aria-hidden="true" /> : <Icon name="upload" size={16} />}
      <span>{uploading ? "Subiendo…" : "Subir archivos"}</span>
      {/* Oculto a la vista pero no con hidden, para que reciba el foco y se pueda elegir con el teclado. */}
      <input
        type="file"
        multiple
        className="sga-sr-only"
        accept={ACCEPT}
        aria-label="Subir archivos de material"
        aria-describedby="materials-hint"
        disabled={busy}
        onChange={handlePick}
      />
    </label>
  );

  return (
    <div className="sga-page">
      <div className="sga-materials-fields">
        <Field label="Sigla" value={section.course.code} readOnly />
        <Field label="Curso" value={section.course.name} readOnly />
        <Field label="Período" value={section.period.code} readOnly />
        <Field label="Sección" value={String(section.number)} readOnly />
      </div>
      {staff && !canUpload && (
        <Notice tone="info">
          {supportRolesOff
            ? "Esta universidad no usa ayudantes ni correctores: puedes abrir y descargar el material, pero no subir, reemplazar ni eliminar."
            : "Esta sección ya no recibe material nuevo. Puedes abrir y descargar el que está publicado."}
        </Notice>
      )}
      {finished && (
        <Notice tone={uploaded === queue.length ? "success" : "warning"}>
          {uploaded === queue.length
            ? `Se ${uploaded === 1 ? "subió el archivo" : `subieron los ${uploaded} archivos`}.`
            : `Se ${uploaded === 1 ? "subió" : "subieron"} ${uploaded} de ${queue.length} archivos. Los que no se subieron hay que volver a elegirlos.`}
        </Notice>
      )}
      {notice && (
        <Notice ref={noticeRef} tabIndex={-1} tone={notice.tone}>
          <span className="sga-materials-wrap">{notice.text}</span>
        </Notice>
      )}
      {error && <Notice tone="danger">{error.data?.detail ?? "No se pudo actualizar la lista de material."}</Notice>}
      <Card
        title="Material publicado"
        meta={materials.length === 1 ? "1 archivo" : `${materials.length} archivos`}
        actions={picker}
      >
        <div className="sga-materials-stack">
          {canUpload && (
            <p className="sga-materials-hint" id="materials-hint">
              PDF, Word, PowerPoint, Excel, CSV, PNG, JPG, WEBP o ZIP, de hasta 10 MB cada uno. Se pueden elegir varios.
            </p>
          )}
          {queue.length > 0 && <UploadQueue items={queue} />}
          <DataTable
            columns={columns}
            rows={materials}
            caption="Material publicado en la sección"
            empty="Todavía no hay material publicado en esta sección."
          />
        </div>
      </Card>
      <ConfirmDialog
        open={toDelete !== null}
        title={toDelete && <span className="sga-materials-wrap">{`¿Eliminar ${toDelete.name}?`}</span>}
        description="Deja de estar disponible en la sección y no se puede recuperar."
        confirmLabel="Sí, eliminar"
        tone="danger"
        pending={deleting}
        error={deleteError}
        onConfirm={handleDelete}
        onCancel={closeDelete}
      />
    </div>
  );
}
