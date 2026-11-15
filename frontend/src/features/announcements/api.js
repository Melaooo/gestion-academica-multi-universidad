import { apiFetch } from "../../api/client";

function sectionUrl(sectionId) {
  return `/api/announcements/sections/${sectionId}/`;
}

export function getSectionAnnouncements(sectionId) {
  return apiFetch(sectionUrl(sectionId));
}

export function publishAnnouncement(sectionId, body) {
  return apiFetch(sectionUrl(sectionId), { method: "POST", body });
}
