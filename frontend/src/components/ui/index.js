// Componentes base del sistema de diseño (frontend/DESIGN.md §6). Importar desde "components/ui".
import "./ui.css";

export { default as Button } from "./Button";
export { default as StatusChip } from "./StatusChip";
export { default as Avatar, initialsOf } from "./Avatar";
export { Metric, MetricStrip } from "./Metric";
export { default as DataTable } from "./DataTable";
export { default as Notice } from "./Notice";
export { default as Card } from "./Card";
export { Field, PasswordField, TextArea, Select, FormGrid, FormError, focusFirstError } from "./Field";
export { default as Toggle } from "./Toggle";
export { default as FilterChips } from "./FilterChips";
export { default as SearchBar } from "./SearchBar";
export { default as PageActions } from "./PageActions";
export { EmptyState, LoadingRows, ErrorBlock } from "./states";
export { default as ConfirmDialog } from "./ConfirmDialog";
export { default as Icon } from "../icons";
