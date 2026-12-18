/**
 * Parses a pasted student list, one student per line:
 *
 *   Name, ID number[, passport | nric | fin]
 *
 * Tabs (copied from Excel) or commas separate the columns. A header row is
 * skipped. Lines without a type use the default type.
 */

export type ParsedIdType = "passport" | "nric" | "fin";

export interface ParsedStudent {
  line: number;
  fullName: string;
  idNumber: string;
  idType: ParsedIdType;
}

export interface ParseResult {
  students: ParsedStudent[];
  errors: { line: number; text: string; error: string }[];
}

const TYPE_WORDS: Record<string, ParsedIdType> = {
  passport: "passport",
  pp: "passport",
  nric: "nric",
  ic: "nric",
  fin: "fin",
  "work permit": "fin",
  wp: "fin",
};

const HEADER = /^(student\s*)?name\b/i;

export function parseStudentLines(text: string, defaultType: ParsedIdType): ParseResult {
  const result: ParseResult = { students: [], errors: [] };
  const seen = new Set<string>();

  text.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (line === 1 && HEADER.test(trimmed)) return;

    const columns = (trimmed.includes("\t") ? trimmed.split("\t") : trimmed.split(","))
      .map((part) => part.trim())
      .filter((part, i) => part || i < 2);

    const [fullName = "", rawId = "", rawType = ""] = columns;
    const idNumber = rawId.replace(/\s+/g, "").toUpperCase();
    const idType = rawType ? TYPE_WORDS[rawType.toLowerCase()] : defaultType;

    if (!fullName) return result.errors.push({ line, text: trimmed, error: "Name is missing" });
    if (!idNumber) return result.errors.push({ line, text: trimmed, error: "ID number is missing" });
    if (!idType) {
      return result.errors.push({ line, text: trimmed, error: `Unknown ID type "${rawType}"` });
    }
    if (seen.has(idNumber)) {
      return result.errors.push({ line, text: trimmed, error: "Same ID appears twice in the list" });
    }
    seen.add(idNumber);
    result.students.push({ line, fullName: fullName.replace(/\s+/g, " "), idNumber, idType });
  });

  return result;
}
