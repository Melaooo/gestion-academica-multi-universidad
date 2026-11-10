// Datos de ejemplo de la API del reporte de notas por curso (E10-04), para las pruebas de las
// pantallas y componentes de esta feature. No es un archivo de pruebas: lo importan los *.test.jsx.

export function indicator(value, reason = null) {
  return { value, reason };
}

// El resumen de un grupo con promedios (la forma de `indicators.group_summary`).
export function summaryOf({
  average = "4.3",
  passingRate = "66.7",
  min = "3.0",
  max = "6.0",
  progress = "80.0",
  total = 3,
  withAverage = 3,
  noGrades = 0,
  invalidWeights = 0,
} = {}) {
  return {
    average: indicator(average),
    passing_rate: indicator(passingRate),
    min: indicator(min),
    max: indicator(max),
    average_progress: indicator(progress),
    enrollments: {
      total,
      with_average: withAverage,
      without_average: { no_grades: noGrades, invalid_weights: invalidWeights },
    },
  };
}

// Un resumen sin ninguna métrica: los cinco indicadores sin valor y con la misma razón.
export function emptySummaryOf(reason, { total = 2, noGrades = 0, invalidWeights = 0 } = {}) {
  return {
    average: indicator(null, reason),
    passing_rate: indicator(null, reason),
    min: indicator(null, reason),
    max: indicator(null, reason),
    average_progress: indicator(null, reason),
    enrollments: {
      total,
      with_average: 0,
      without_average: { no_grades: noGrades, invalid_weights: invalidWeights },
    },
  };
}

// Los indicadores de una evaluación (la forma de `indicators.evaluation_indicators`).
export function evaluationItem({
  id = 1,
  name = "Control 1",
  date = null,
  weight = "40.00",
  average = "5.0",
  min = "4.0",
  max = "6.0",
  officialRate = "100.0",
  pendingRate = "0.0",
  counts = { enrollments: 2, official: 2, pending: 0 },
} = {}) {
  return {
    evaluation: { id, name, date, weight },
    average: indicator(average, average === null ? "no_grades" : null),
    min: indicator(min, min === null ? "no_grades" : null),
    max: indicator(max, max === null ? "no_grades" : null),
    official_rate: indicator(officialRate),
    pending_rate: indicator(pendingRate),
    counts,
  };
}

export const COURSE = {
  id: 7,
  code: "ICC4204",
  name: "Ingeniería de Software",
  program: { id: 3, name: "Ingeniería Civil en Computación" },
  faculty: { id: 1, name: "Facultad de Ingeniería" },
};

// La tarjeta de una sección: sus datos, ponderaciones, resumen e indicadores por evaluación.
export function overviewOf({
  id = 5,
  number = 1,
  isActive = true,
  periodCode = "2026-20",
  evaluations = [
    evaluationItem({ id: 1, name: "Control 1", weight: "40.00" }),
    evaluationItem({ id: 2, name: "Examen", weight: "60.00", average: "4.0", min: "3.0", max: "5.0" }),
  ],
  weights = { total: "100.00", valid: true },
  summary = summaryOf(),
} = {}) {
  return {
    section: {
      id,
      number,
      is_active: isActive,
      course: { code: COURSE.code, name: COURSE.name },
      period: { code: periodCode },
    },
    weights,
    summary,
    evaluations,
  };
}
