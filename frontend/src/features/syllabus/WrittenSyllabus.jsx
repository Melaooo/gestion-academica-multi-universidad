import DownloadPdfButton from "./DownloadPdfButton";
import SyllabusText from "./SyllabusText";

// Un syllabus redactado en la plataforma (E3-14), de solo lectura: el texto en un recuadro y
// «Descargar PDF». `course` es { code, name } y `detail`, de qué versión se trata y su fecha
// («vigente, aprobado el 02-08-2026»).
export default function WrittenSyllabus({ course, content, detail }) {
  return (
    <div className="sga-syllabus-stack">
      <div className="sga-syllabus-text-head">
        <span>Texto redactado{detail && ` · ${detail}`}</span>
        <DownloadPdfButton course={course} content={content} detail={detail} />
      </div>
      <SyllabusText content={content} className="sga-syllabus-text--boxed" />
    </div>
  );
}
