import { createBrowserRouter } from "react-router-dom";

import App from "./App";
import { academicsRoutes } from "./features/academics/routes";
import { assignmentsRoutes } from "./features/assignments/routes";
import { announcementsRoutes } from "./features/announcements/routes";
import { attendanceRoutes } from "./features/attendance/routes";
import { exceptionsRoutes } from "./features/exceptions/routes";
import { gradesRoutes } from "./features/grades/routes";
import { materialsRoutes } from "./features/materials/routes";
import { organizationRoutes } from "./features/organization/routes";
import { platformRoutes } from "./features/platform/routes";
import { reportsRoutes } from "./features/reports/routes";
import { syllabusRoutes } from "./features/syllabus/routes";
import { usersRoutes } from "./features/users/routes";

// Cada feature declara sus rutas en su propio routes.jsx, así nadie necesita
// editar este archivo para agregar pantallas.
export const router = createBrowserRouter([
  {
    path: "/",
    element: <App />,
    children: [
      ...platformRoutes,
      ...organizationRoutes,
      ...usersRoutes,
      ...academicsRoutes,
      ...assignmentsRoutes,
      ...syllabusRoutes,
      ...gradesRoutes,
      ...materialsRoutes,
      ...attendanceRoutes,
      ...announcementsRoutes,
      ...reportsRoutes,
      ...exceptionsRoutes,
    ],
  },
]);
