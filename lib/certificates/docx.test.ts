import test from "node:test";
import assert from "node:assert/strict";

import PizZip from "pizzip";

import { fillDocx, hasEmbeddedFonts, listFonts, listPlaceholders } from "./docx.ts";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

/** Minimal .docx whose {{studentName}} is split across two runs with a custom font. */
function sampleDocx(): Uint8Array {
  const zip = new PizZip();
  zip.file(
    "[Content_Types].xml",
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      "</Types>",
  );
  zip.file(
    "_rels/.rels",
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      "</Relationships>",
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>` +
      '<w:p><w:r><w:rPr><w:rFonts w:ascii="Great Vibes" w:hAnsi="Great Vibes"/></w:rPr><w:t>{{student</w:t></w:r>' +
      '<w:r><w:rPr><w:rFonts w:ascii="Great Vibes" w:hAnsi="Great Vibes"/></w:rPr><w:t>Name}}</w:t></w:r></w:p>' +
      '<w:p><w:r><w:rPr><w:rFonts w:ascii="Cinzel" w:hAnsi="+mj-lt"/></w:rPr><w:t>No. {{certificateNo}}</w:t></w:r></w:p>' +
      "</w:body></w:document>",
  );
  return zip.generate({ type: "uint8array" });
}

function documentXml(docx: Uint8Array): string {
  return new PizZip(docx).file("word/document.xml")!.asText();
}

test("finds placeholders even when Word splits them across runs", () => {
  assert.deepEqual(listPlaceholders(sampleDocx()), ["certificateNo", "studentName"]);
});

test("lists the fonts the template asks for, without theme references", () => {
  assert.deepEqual(listFonts(sampleDocx()), ["Cinzel", "Great Vibes"]);
  assert.equal(hasEmbeddedFonts(sampleDocx()), false);
});

test("fills values and keeps each run's font", () => {
  const xml = documentXml(fillDocx(sampleDocx(), { studentName: "Tan Mei Ling", certificateNo: "DCG-40-S1234567A-01" }));
  assert.match(xml, /<w:rFonts w:ascii="Great Vibes" w:hAnsi="Great Vibes"\/><\/w:rPr><w:t[^>]*>Tan Mei Ling<\/w:t>/);
  assert.match(xml, /No\. DCG-40-S1234567A-01/);
  assert.doesNotMatch(xml, /\{\{|\}\}/);
});

test("refuses to produce a document with a blank field", () => {
  assert.throws(() => fillDocx(sampleDocx(), { studentName: "Tan Mei Ling" }), /needs values for: certificateNo/);
});

test("rejects files that are not .docx", () => {
  assert.throws(() => listPlaceholders(new TextEncoder().encode("hello")), /not a valid Word document/);
});

test("prints values longer than their limit in a smaller size", () => {
  const zip = new PizZip(sampleDocx());
  const run = (text: string) => `<w:p><w:r><w:rPr><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr><w:t>${text}</w:t></w:r></w:p>`;
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${run("{{courseSubject}}")}${run("{{studentName}}")}</w:body></w:document>`,
  );
  const template = zip.generate({ type: "uint8array" });
  const data = { courseSubject: "x".repeat(50), studentName: "Tan Mei Ling" };
  const xml = documentXml(fillDocx(template, data, { courseSubject: 40, studentName: 30 }));
  assert.match(xml, /<w:sz w:val="32"\/><w:szCs w:val="32"\/><\/w:rPr><w:t[^>]*>x{50}</);
  assert.match(xml, /<w:sz w:val="40"\/><w:szCs w:val="40"\/><\/w:rPr><w:t[^>]*>Tan Mei Ling</);
});

test("keeps E-Learning on one line and leaves certificate numbers alone", () => {
  const xml = documentXml(
    fillDocx(sampleDocx(), { studentName: "Business (E-Learning)", certificateNo: "DBA-EL-40-E-1" }),
  );
  assert.match(xml, /Business \(E<\/w:t><w:noBreakHyphen\/><w:t xml:space="preserve">Learning\)<\/w:t>/);
  assert.match(xml, /No\. DBA-EL-40-E-1/);
});
