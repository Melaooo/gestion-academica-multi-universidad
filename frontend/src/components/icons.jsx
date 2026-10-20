// Set único de íconos, dibujados en línea para no agregar dependencias: 20 px, outline, trazo 1.5,
// siempre en currentColor. Un ícono nunca va dentro de un cuadro ni un círculo de color.
const PATHS = {
  // Navegación del rail
  account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0",
  panel: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
  courses: "M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2V5Zm0 16a2 2 0 0 1 2-2h12v2",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  inbox: "M4 13l3-8h10l3 8v6H4zM4 13h5l1 2h4l1-2h5",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-11.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14m0 3h.01",
  logout: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
  university: "m3 9 9-5 9 5M4 9v11M20 9v11M3 20h18M8 12v8M12 12v8M16 12v8",
  users: "M16 20a4 4 0 0 0-8 0M12 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm6 8a3 3 0 0 0-3-3M18 11a2.5 2.5 0 1 0 0-5",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1l2-1.5-2-3.4-2.3.9a7.5 7.5 0 0 0-1.7-1L15 3H9l-.3 2.5a7.5 7.5 0 0 0-1.7 1L4.7 5.6l-2 3.4 2 1.5a7.4 7.4 0 0 0 0 2l-2 1.5 2 3.4 2.3-.9a7.5 7.5 0 0 0 1.7 1L9 21h6l.3-2.5a7.5 7.5 0 0 0 1.7-1l2.3.9 2-3.4-2-1.5c.1-.3.1-.7.1-1Z",
  reports: "M5 20V10M12 20V4M19 20v-7",
  // Acciones y estados
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "m6 6 12 12M6 18 18 6",
  search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm5-1.5L21 21",
  plus: "M12 5v14M5 12h14",
  check: "m5 12 4 4L19 6",
  chevron: "m6 9 6 6 6-6",
  "chevron-right": "m9 6 6 6-6 6",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  "arrow-left": "M20 12H4m6-6-6 6 6 6",
  edit: "M4 20h4l10.5-10.5a2 2 0 0 0 0-3L17 5a2 2 0 0 0-3 0L4 15.5V20ZM13 7l4 4",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  "eye-off": "m3 3 18 18M10.6 5.2A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.8 9.8 0 0 0 4.3-1M9.9 9.9a3 3 0 0 0 4.2 4.2",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-10v5m0-8v1",
  warning: "m12 3 10 18H2L12 3Zm0 7v4m0 3v1",
  refresh: "M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1",
  lock: "M5 10h14v11H5V10Zm3 0V7a4 4 0 0 1 8 0v3m-4 5v2",
  filter: "M4 5h16l-6 7v6l-4 2v-8L4 5Z",
  dash: "M6 12h12",
  download: "M12 4v12m-5-5 5 5 5-5M4 20h16",
  upload: "M12 16V4m-5 5 5-5 5 5M4 20h16",
  file: "M6 3h8l4 4v14H6V3Zm8 0v4h4",
  external: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v5l3 2",
  mail: "M4 6h16v12H4V6Zm0 1 8 6 8-6",
  swap: "M4 8h13l-3-3M20 16H7l3 3",
};

export const ICON_NAMES = Object.keys(PATHS);

export default function Icon({ name, size = 20, className, ...props }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export { Icon };
