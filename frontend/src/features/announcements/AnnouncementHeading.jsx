const publicationDate = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Santiago",
});

export default function AnnouncementHeading({ announcement, section }) {
  const { title, created_at: createdAt, author } = announcement;

  return (
    <>
      <h3>{title}</h3>
      {section && (
        <p className="sga-announcement-meta">
          {section.course.code} · {section.course.name} · Sección {section.number} · Período {section.period.code}
        </p>
      )}
      <p className="sga-announcement-meta">
        <time dateTime={createdAt}>{publicationDate.format(new Date(createdAt))}</time>
        {" · "}Publicado por {author.full_name || author.email}
      </p>
    </>
  );
}
