import { Field } from "../../components/ui";

// Los datos de la sección, solo lectura, arriba de cada pantalla de asistencia.
export default function SectionFields({ section }) {
  return (
    <div className="sga-attendance-fields">
      <Field label="Sigla" value={section.course.code} readOnly />
      <Field label="Curso" value={section.course.name} readOnly />
      <Field label="Período" value={section.period.code} readOnly />
      <Field label="Sección" value={String(section.number)} readOnly />
    </div>
  );
}

// El breadcrumb de las pantallas de asistencia, desde el panel del curso. `last` es la pantalla
// dentro de la asistencia (registrar o una clase), o nada en la lista.
export function attendanceBreadcrumb(sectionId, course, last) {
  const crumbs = [
    { label: "Inicio", to: "/inicio" },
    { label: "Mis cursos", to: "/mis-cursos" },
    { label: course ? course.code : "Curso", to: `/mis-cursos/${sectionId}` },
  ];
  if (!last) return [...crumbs, { label: "Asistencia" }];
  return [...crumbs, { label: "Asistencia", to: `/mis-cursos/${sectionId}/asistencia` }, { label: last }];
}
