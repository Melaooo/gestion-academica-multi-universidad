import { apiFetch } from "../../api/client";

function sectionUrl(sectionId) {
  return `/api/announcements/sections/${sectionId}/`;
}

export function getSectionAnnouncements(sectionId) {
  return apiFetch(sectionUrl(sectionId));
}

export function getMyAnnouncements() {
  return apiFetch("/api/announcements/my-announcements/");
}

export function publishAnnouncement(sectionId, body) {
  return apiFetch(sectionUrl(sectionId), { method: "POST", body });
}

export function updateAnnouncement(id, body) {
  return apiFetch(`/api/announcements/${id}/`, { method: "PATCH", body });
}

export function deleteAnnouncement(id) {
  return apiFetch(`/api/announcements/${id}/`, { method: "DELETE" });
}
