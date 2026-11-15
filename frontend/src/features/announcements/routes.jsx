import OrgGuard from "../organization/OrgGuard";
import E3Layout from "../syllabus/E3Layout";
import AnnouncementsPage from "./AnnouncementsPage";
import MyAnnouncementsPage from "./MyAnnouncementsPage";

export const announcementsRoutes = [
  {
    element: <OrgGuard roles={["student"]} allowSuperadmin={false} />,
    children: [{ path: "mis-anuncios", element: <MyAnnouncementsPage /> }],
  },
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
