import { useMemo } from "react";

import { renderMarkdown } from "./markdown";

// El syllabus redactado (E3-14), ya convertido de Markdown a HTML seguro (ver markdown.js).
export default function SyllabusText({ content, className = "" }) {
  const html = useMemo(() => renderMarkdown(content), [content]);
  // eslint-disable-next-line react/no-danger -- el HTML sale de DOMPurify.
  return <div className={`sga-syllabus-text ${className}`.trim()} dangerouslySetInnerHTML={{ __html: html }} />;
}
