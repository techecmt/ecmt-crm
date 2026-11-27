export type RecordingFile = {
  object: string;
  name: string;
  size: number;
};

export type RecordingDateFolder = {
  date: string;
  files: RecordingFile[];
};

export type RecordingCourseFolder = {
  code: string;
  fileCount: number;
  latestDate: string;
  dates: RecordingDateFolder[];
};

const COURSE = /^(?:[A-Z][A-Z0-9]{1,7}|Other)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Turn bucket object names into course → date → file folders. */
export function libraryFromObjects(
  items: Array<{ name: string; size: number }>,
): RecordingCourseFolder[] {
  const courses = new Map<string, Map<string, RecordingFile[]>>();

  for (const item of items) {
    const parts = item.name.split("/");
    if (parts.length !== 3) continue;
    const [code, date, file] = parts;
    if (!COURSE.test(code) || !DATE.test(date) || !file.toLowerCase().endsWith(".mp4")) {
      continue;
    }
    const dates = courses.get(code) ?? new Map<string, RecordingFile[]>();
    const files = dates.get(date) ?? [];
    files.push({
      object: item.name,
      name: file.replace(/\.mp4$/i, ""),
      size: item.size,
    });
    dates.set(date, files);
    courses.set(code, dates);
  }

  return [...courses.entries()]
    .map(([code, dates]) => {
      const dateFolders = [...dates.entries()]
        .map(([date, files]) => ({
          date,
          files: files.sort((a, b) => a.name.localeCompare(b.name)),
        }))
        .sort((a, b) => b.date.localeCompare(a.date));
      const fileCount = dateFolders.reduce((sum, folder) => sum + folder.files.length, 0);
      return {
        code,
        fileCount,
        latestDate: dateFolders[0]?.date ?? "",
        dates: dateFolders,
      };
    })
    .sort((a, b) => {
      if (a.code === "Other") return 1;
      if (b.code === "Other") return -1;
      return a.code.localeCompare(b.code);
    });
}

export function courseOfObject(object: string): string | null {
  const [code, date, file] = object.split("/");
  if (!code || !date || !file) return null;
  if (!COURSE.test(code) || !DATE.test(date) || !file.toLowerCase().endsWith(".mp4")) {
    return null;
  }
  if (object.split("/").length !== 3) return null;
  return code;
}
