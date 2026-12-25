/**
 * Fills a Word (.docx) template with docxtemplater.
 *
 * Only the text inside {{placeholders}} is replaced. Every run keeps its own
 * formatting (font, size, colour, spacing), so the template's look and fonts
 * carry through unchanged. Placeholders split across runs by Word are joined
 * by docxtemplater before replacement.
 */
import Docxtemplater from "docxtemplater";
import PizZip from "pizzip";

const DELIMITERS = { start: "{{", end: "}}" };

function toZip(template: Uint8Array): PizZip {
  try {
    return new PizZip(template);
  } catch {
    throw new Error("This file is not a valid Word document (.docx)");
  }
}

/**
 * Placeholder names used anywhere in the document (body, headers, footers).
 * Found by rendering with no data: every placeholder then asks for a value.
 */
export function listPlaceholders(template: Uint8Array): string[] {
  const names = new Set<string>();
  const doc = new Docxtemplater(toZip(template), {
    delimiters: DELIMITERS,
    paragraphLoop: true,
    linebreaks: true,
    nullGetter(part) {
      if (part.value) names.add(String(part.value).trim());
      return "";
    },
  });
  doc.render({});
  return [...names].sort();
}

/**
 * Font family names the document asks for. The PDF renderer must have every
 * one of these installed, or LibreOffice substitutes another font.
 */
export function listFonts(template: Uint8Array): string[] {
  const zip = toZip(template);
  const fonts = new Set<string>();
  const parts = Object.keys(zip.files).filter((name) =>
    /^word\/(document|styles|header\d*|footer\d*|numbering)\.xml$/.test(name),
  );
  const attr = /w:(?:ascii|hAnsi|cs|eastAsia)="([^"]+)"/g;
  for (const part of parts) {
    const xml = zip.file(part)?.asText() ?? "";
    for (const run of xml.matchAll(/<w:rFonts\b[^>]*>/g)) {
      for (const match of run[0].matchAll(attr)) fonts.add(match[1]);
    }
  }
  // Theme font references (+mj-lt etc.) are not real family names.
  return [...fonts].filter((font) => !font.startsWith("+")).sort();
}

/** Whether the .docx carries its own font files (File > Options > Save > Embed fonts). */
export function hasEmbeddedFonts(template: Uint8Array): boolean {
  const zip = toZip(template);
  return Object.keys(zip.files).some((name) => name.startsWith("word/fonts/"));
}

/**
 * Makes the font smaller in runs whose placeholder gets a value longer than
 * its limit. Only runs that hold the whole {{placeholder}} and set their own
 * size are changed.
 */
function shrinkLongValues(zip: PizZip, data: Record<string, string>, fit: Record<string, number>) {
  const scales = Object.entries(fit)
    .filter(([name, limit]) => (data[name]?.length ?? 0) > limit)
    .map(([name, limit]) => ({ tag: `{{${name}}}`, scale: limit / data[name].length }));
  if (scales.length === 0) return;
  for (const part of Object.keys(zip.files)) {
    if (!/^word\/(document|header\d*|footer\d*)\.xml$/.test(part)) continue;
    const xml = zip.file(part)!.asText();
    const next = xml.replace(/<w:r(?: [^>]*)?><w:rPr>(?:(?!<w:r[ >]|<\/w:r>)[\s\S])*<\/w:r>/g, (run) => {
      const hit = scales.find(({ tag }) => run.includes(tag));
      if (!hit) return run;
      return run.replace(/(<w:szC?s? w:val=")(\d+)(")/g, (_, open: string, size: string, close: string) => {
        return `${open}${Math.max(1, Math.floor(Number(size) * hit.scale))}${close}`;
      });
    });
    if (next !== xml) zip.file(part, next);
  }
}

/** Uses Word's non-breaking hyphen in "E-Learning" and "E-Commerce", so a line never ends in "E-". */
function keepEWordsWhole(zip: PizZip) {
  const part = "word/document.xml";
  const xml = zip.file(part)?.asText();
  if (!xml) return;
  const next = xml.replace(/<w:t(?: [^>]*)?>[^<]*<\/w:t>/g, (text) =>
    text.replace(/\bE-(?=[A-Z][a-z])/g, 'E</w:t><w:noBreakHyphen/><w:t xml:space="preserve">'),
  );
  if (next !== xml) zip.file(part, next);
}

/**
 * Returns the filled document. Throws when a placeholder has no value, so a
 * certificate is never produced with a blank field.
 */
export function fillDocx(
  template: Uint8Array,
  data: Record<string, string>,
  fit: Record<string, number> = {},
): Uint8Array {
  const missing = new Set<string>();
  const zip = toZip(template);
  shrinkLongValues(zip, data, fit);
  const doc = new Docxtemplater(zip, {
    delimiters: DELIMITERS,
    paragraphLoop: true,
    linebreaks: true,
    nullGetter(part) {
      if (part.value) missing.add(String(part.value));
      return "";
    },
  });
  doc.render(data);
  if (missing.size > 0) {
    throw new Error(`The template needs values for: ${[...missing].join(", ")}`);
  }
  keepEWordsWhole(doc.getZip());
  return doc.getZip().generate({ type: "uint8array", compression: "DEFLATE" });
}
