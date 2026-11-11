// «Control 1 de Ana Pérez»: los botones se repiten en cada fila, así su nombre dice de cuál son.
export function gradeLabel(grade) {
  return `${grade.evaluation.name} de ${grade.student.full_name}`;
}
