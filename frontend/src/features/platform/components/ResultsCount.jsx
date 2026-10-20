import { useEffect, useState } from "react";

// E1-04: el resultado visual es inmediato; el anuncio espera una pausa al escribir.
export default function ResultsCount({ count, total, query, filter }) {
  const message = `${count} de ${total} ${total === 1 ? "universidad" : "universidades"}`;
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAnnouncement(`Resultados: ${message}`), 500);
    return () => clearTimeout(timer);
  }, [message, query, filter]);
  return (
    <>
      <p className="sga-meta sga-num">{message}</p>
      <span className="sga-sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </span>
    </>
  );
}
