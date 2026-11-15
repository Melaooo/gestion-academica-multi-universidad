import OrgGuard from "../organization/OrgGuard";
import E3Layout from "../syllabus/E3Layout";
import AnnouncementsPage from "./AnnouncementsPage";

export const announcementsRoutes = [
  {
    element: <E3Layout />,
    children: [
      {
        element: <OrgGuard roles={["professor", "student"]} allowSuperadmin={false} />,
        children: [{ path: "mis-cursos/:sectionId/anuncios", element: <AnnouncementsPage /> }],
      },
    ],
  },
];
