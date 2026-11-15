// Escala, formato y errores al ingresar notas (E6-06 y E6-08). Las notas se comparan en décimas
// (enteros) para no arrastrar errores de coma flotante.

import { apiMessages } from "./format";

function tenths(text) {
  return Math.round(Number(String(text).replace(",", ".")) * 10);
}

// La nota de la API («5.5») como se lee en Chile: «5,5».
export function formatGrade(value) {
  return (tenths(value) / 10).toFixed(1).replace(".", ",");
}

// Lo escrito en un campo de nota, en décimas: vacío → null; NaN si no es una nota de la escala
// con a lo más un decimal. Acepta coma o punto.
export function parseGrade(text, scale) {
  const value = text.trim();
  if (!value) return null;
  if (!/^\d+([.,]\d)?$/.test(value)) return NaN;
  const grade = tenths(value);
  return grade >= tenths(scale.min) && grade <= tenths(scale.max) ? grade : NaN;
}

export function scaleMessage(scale) {
  return `La nota debe estar entre ${formatGrade(scale.min)} y ${formatGrade(scale.max)}, con un decimal.`;
}

// Las filas que se envían: las editables con una nota escrita distinta de la que ya tenían.
// Devuelve las notas para la API (con punto) y las inscripciones con una nota fuera de escala.
export function collectGrades(rows, draft, scale) {
  const grades = [];
  const invalid = [];
  for (const row of rows) {
    if (row.locked) continue;
    const grade = parseGrade(draft[row.enrollment] ?? "", scale);
    if (Number.isNaN(grade)) invalid.push(row.enrollment);
    else if (grade !== null && grade !== (row.initial ? tenths(row.initial) : null)) {
      grades.push({ enrollment: row.enrollment, value: grade / 10 });
    }
  }
  return { grades, invalid };
}

// El 400 de la API: `grades` es un objeto con el error de cada ítem por su ÍNDICE en la lista
// enviada («"1": { value: [...] }») o una lista de mensajes generales (alumno repetido o no
// inscrito). Devuelve los errores por inscripción y los generales.
export function gradeErrors(data, sent) {
  const byEnrollment = {};
  const general = [];
  const grades = data?.grades;
  if (grades && typeof grades === "object" && !Array.isArray(grades)) {
    for (const [index, error] of Object.entries(grades)) {
      const entry = sent[Number(index)];
      const messages = apiMessages(error);
      if (entry) byEnrollment[entry.enrollment] = messages.join(" ");
      else general.push(...messages);
    }
  } else {
    general.push(...apiMessages(grades ?? data?.detail));
  }
  return { byEnrollment, general };
}
