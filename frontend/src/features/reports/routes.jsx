import DirectorioArea from "./DirectorioArea";
import DirectorioLoginPage from "./DirectorioLoginPage";
import ProfessorReportPage from "./ProfessorReportPage";
import SummaryPage from "./SummaryPage";

// Rutas del Directorio: login propio y sus reportes (E10). El índice del área es el resumen
// consolidado (E10-01 a E10-03); el de desempeño docente (E10-07) va en su propia ruta.
export const reportsRoutes = [
  { path: "directorio/login", element: <DirectorioLoginPage />, handle: { standaloneLayout: true } },
  {
    path: "directorio",
    element: <DirectorioArea />,
    children: [
      { index: true, element: <SummaryPage /> },
      { path: "profesores", element: <ProfessorReportPage /> },
    ],
  },
];
