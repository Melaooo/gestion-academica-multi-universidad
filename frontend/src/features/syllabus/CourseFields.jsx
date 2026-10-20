import { Field } from "../../components/ui";

// Datos del curso, solo para leer, como los tres campos de arriba del Figma (J2 · 02).
// `fields` es [[etiqueta, valor], ...] con datos reales de la sección.
export default function CourseFields({ fields }) {
  return (
    <div className="sga-syllabus-fields">
      {fields.map(([label, value]) => (
        <Field key={label} label={label} value={value} readOnly />
      ))}
    </div>
  );
}
