import { EmptyState } from "../../components/ui";
import { formatPercent } from "../grades/format";
import { formatAverage, formatGrade } from "../grades/gradeFormat";
import Dash from "./Dash";

import "../grades/grades.css";

// La tabla de alumnos de una sección (E10-04): su nota oficial en cada evaluación, su promedio y
// cuánto de la nota ya está evaluado. Solo muestra notas oficiales: las pendientes y las rechazadas
// no aparecen. El promedio sale con dos decimales, igual que el libro de notas del profesor.
export default function StudentGradesTable({ section, evaluations, weights, students }) {
  if (students.length === 0) {
    return <EmptyState>Esta sección todavía no tiene alumnos inscritos.</EmptyState>;
  }

  return (
    <div
      className="sga-table-wrap sga-gradebook"
      role="region"
      aria-label={`Notas de la sección ${section.number}`}
      tabIndex={0}
    >
      <table className="sga-table">
        <caption className="sga-sr-only">Notas por alumno y evaluación</caption>

        <thead>
          <tr>
            <th scope="col">Alumno</th>
            {evaluations.map(({ evaluation }) => (
              <th key={evaluation.id} scope="col" className="sga-table__num">
                {evaluation.name}
                <span className="sga-table__sub">
                  {evaluation.weight === null ? "Sin ponderación" : formatPercent(evaluation.weight)}
                </span>
              </th>
            ))}
            <th scope="col" className="sga-table__num">
              Promedio
            </th>
            <th scope="col" className="sga-table__num">
              Evaluado
            </th>
          </tr>
        </thead>

        <tbody>
          {students.map((student) => (
            <tr key={student.enrollment}>
              <th scope="row">
                {student.student.full_name}
                <span className="sga-table__sub">{student.student.email}</span>
              </th>

              {evaluations.map(({ evaluation }) => {
                const grade = student.grades[String(evaluation.id)];
                return (
                  <td key={evaluation.id} className="sga-table__num">
                    {grade === null ? (
                      <Dash label="Sin nota oficial" />
                    ) : (
                      <span className="sga-num">{formatGrade(grade)}</span>
                    )}
                  </td>
                );
              })}

              <td className="sga-table__num">
                {student.average === null ? (
                  <Dash
                    label={weights.valid ? "sin notas oficiales" : "sin promedio por ponderaciones inválidas"}
                  />
                ) : (
                  <span className="sga-num sga-gradebook__average">{formatAverage(student.average)}</span>
                )}
              </td>

              <td className="sga-table__num sga-num">{formatPercent(student.evaluated_weight)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
