export function formatSize(bytes: number | null | undefined): string {
  if (!bytes) return "—";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

export function formatDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-SG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Singapore",
  }).format(date);
}

/** Date-named folders newest first; everything else A to Z. */
export function sortByName<T extends { name: string }>(a: T, b: T): number {
  const aTime = Date.parse(a.name);
  const bTime = Date.parse(b.name);
  if (!Number.isNaN(aTime) && !Number.isNaN(bTime)) return bTime - aTime;
  return a.name.localeCompare(b.name, undefined, { numeric: true });
}
