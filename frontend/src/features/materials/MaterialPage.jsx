import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";

import { usePageTitle } from "../../components/AppShell";
import { Card, DataTable, ErrorBlock, Field, Icon, LoadingRows, Notice, StatusChip } from "../../components/ui";
import { getSectionMaterials, materialFileUrl, uploadMaterial } from "./api";
import { ACCEPT, checkFile, formatDateTime, formatSize, opensInBrowser, typeLabel } from "./files";
import "./materials.css";

// El breadcrumb según de dónde se llega: el profesor, desde el panel del curso; el ayudante,
// desde Secciones de apoyo, que no tiene una pantalla por sección.
function breadcrumb(from, sectionId, course) {
  if (from === "support") {
    return [{ label: "Inicio", to: "/inicio" }, { label: "Secciones de apoyo", to: "/secciones-de-apoyo" }, { label: "Material" }];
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
function uploadError(err) {
  return err.data?.file?.join(" ") ?? err.data?.detail ?? "No se pudo subir el archivo.";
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

const COLUMNS = [
  { key: "name", label: "Nombre", render: (material) => <MaterialLink material={material} /> },
  { key: "type", label: "Tipo", render: (material) => typeLabel(material.content_type) },
  {
    key: "size",
    label: "Tamaño",
    align: "right",
    render: (material) => <span className="sga-num">{formatSize(material.size)}</span>,
  },
  {
    key: "uploaded_by",
    label: "Subido por",
    render: (material) => material.uploaded_by.full_name || material.uploaded_by.email,
  },
  { key: "created_at", label: "Publicado", render: (material) => formatDateTime(material.created_at) },
];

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

// Material de una sección (E4-01 y E4-02): el profesor de la sección o su ayudante consultan lo
// publicado y suben archivos. Se eligen varios a la vez y se suben de a uno, en orden; cada uno
// muestra si quedó y, si no, por qué. Al terminar, la lista se vuelve a pedir a la API para
// mostrar lo que quedó guardado. Un archivo que no se subió se vuelve a elegir.
export default function MaterialPage({ from = "course" }) {
  const { sectionId } = useParams();
  // { section, can_upload, materials }, o null mientras carga.
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  // Archivos de la última vez que se eligieron: { key, name, file, status, message, savedAs }.
  const [queue, setQueue] = useState([]);
  const [uploading, setUploading] = useState(false);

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

  const { section, can_upload: canUpload, materials } = data;
  const finished = !uploading && queue.length > 0;
  const uploaded = queue.filter((item) => item.status === "done").length;

  const picker = canUpload && (
    <label className="sga-btn sga-btn--primary sga-btn--md sga-materials-pick" aria-disabled={uploading || undefined}>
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
        disabled={uploading}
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
      {!canUpload && (
        <Notice tone="info">
          Esta sección ya no recibe material nuevo. Puedes abrir y descargar el que está publicado.
        </Notice>
      )}
      {finished && (
        <Notice tone={uploaded === queue.length ? "success" : "warning"}>
          {uploaded === queue.length
            ? `Se ${uploaded === 1 ? "subió el archivo" : `subieron los ${uploaded} archivos`}.`
            : `Se ${uploaded === 1 ? "subió" : "subieron"} ${uploaded} de ${queue.length} archivos. Los que no se subieron hay que volver a elegirlos.`}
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
            columns={COLUMNS}
            rows={materials}
            caption="Material publicado en la sección"
            empty="Todavía no hay material publicado en esta sección."
          />
        </div>
      </Card>
    </div>
  );
}
