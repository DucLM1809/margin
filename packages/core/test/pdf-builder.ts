/** Octal codes in the built PDFs' font: a ligature, and what its other codes don't hold as in Unicode. */
const CODES = new Map([
  ["\ufb01", "\\001"],
  ["\u2019", "\\222"],
  ["(", "\\("],
  [")", "\\)"],
]);

/**
 * Build a minimal PDF in memory, so a test can state exactly what lines of text
 * each Page holds (none for a Page without text). It has no cross-reference
 * table: pdf.js, like other readers, finds the objects itself.
 */
export function buildPdf(pages: string[][]): File {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${4 + index * 2} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /BaseEncoding /WinAnsiEncoding /Differences [1 /fi] >> >>",
    ...pages.flatMap((lines, index) => {
      const shown = lines
        .map((line) => `(${Array.from(line, (char) => CODES.get(char) ?? char).join("")}) Tj T*`)
        .join("\n");
      const content = `BT /F1 12 Tf 16 TL 72 700 Td\n${shown}\nET`;
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + index * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      ];
    }),
  ];
  const body = objects.map((object, index) => `${index + 1} 0 obj\n${object}\nendobj\n`).join("");
  const file = `%PDF-1.7\n${body}trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\n%%EOF\n`;
  // One byte a character, as the font reads them.
  const bytes = Uint8Array.from(file, (char) => char.charCodeAt(0));
  return new File([bytes], "built.pdf", { type: "application/pdf" });
}
