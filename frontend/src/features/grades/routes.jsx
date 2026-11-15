import OrgGuard from "../organization/OrgGuard";
import AuditPage from "./AuditPage";
import GradeEntryPage from "./GradeEntryPage";
import GradebookPage from "./GradebookPage";
import MyGradesPage from "./MyGradesPage";
import PendingGradesPage from "./PendingGradesPage";
import RecordsPage from "./RecordsPage";
import SectionAuditPage from "./SectionAuditPage";
import SectionEvaluationsPage from "./SectionEvaluationsPage";
import SupportGradesPage from "./SupportGradesPage";

// Rutas de evaluaciones y notas. Se agregan al router en src/router.jsx. Las evaluaciones y
// ponderaciones de una sección (E6-01 a E6-05) son del Profesor que la tiene asignada, como el
// resto de «Mis secciones».
// Las notas de una evaluación (E6-06) y las pendientes de validación (E6-09 a E6-11), también
// del Profesor; las que ingresan el Ayudante y el Corrector (E6-08), dentro de sus secciones de apoyo.
export const gradesRoutes = [
  {
    element: <OrgGuard roles={["professor"]} allowSuperadmin={false} />,
    children: [
      { path: "mis-secciones/:sectionId/evaluaciones", element: <SectionEvaluationsPage /> },
      { path: "mis-secciones/:sectionId/libro-de-notas", element: <GradebookPage /> },
      { path: "mis-secciones/:sectionId/evaluaciones/:evaluationId/notas", element: <GradeEntryPage /> },
      { path: "mis-secciones/:sectionId/notas-pendientes", element: <PendingGradesPage /> },
    ],
  },
  {
    element: <OrgGuard roles={["teaching_assistant", "grader"]} allowSuperadmin={false} />,
    children: [{ path: "secciones-de-apoyo/:sectionId/notas", element: <SupportGradesPage /> }],
  },
  // Las notas propias del Alumno (E6-12), como /mis-cursos: la API responde 403 a otro rol.
  {
    element: <OrgGuard roles={["student"]} allowSuperadmin={false} />,
    children: [{ path: "mis-notas", element: <MyGradesPage /> }],
  },
  // El estado de las actas de su facultad (E7-04), y la revisión de cada sección (E7-03) con su historial
  // de cambios de notas (E7-02), solo del Admin de Facultad.
  {
    element: <OrgGuard roles={["faculty_admin"]} allowSuperadmin={false} />,
    children: [
      { path: "actas", element: <RecordsPage /> },
      { path: "auditoria", element: <AuditPage /> },
      { path: "auditoria/:sectionId", element: <SectionAuditPage /> },
    ],
  },
];
