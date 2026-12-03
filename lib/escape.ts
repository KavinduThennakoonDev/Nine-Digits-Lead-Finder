const MAP: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escapes untrusted text (e.g. business names from OSM) for HTML strings. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => MAP[c]);
}
