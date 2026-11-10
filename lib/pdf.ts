/**
 * Client-side PDF builder (Phase 0.4 step 3). jsPDF's built-in fonts have no peso sign,
 * so amounts are written as "PHP 1,234.50". The library is loaded on demand so it never
 * slows the first page load.
 */
export type PdfBlock =
  | { kind: "kpis"; items: [label: string, value: string, note?: string][] }
  | { kind: "table"; title?: string; head: string[]; rows: (string | number)[][]; right?: number[] }
  | { kind: "note"; text: string };

export type PdfDoc = { business: string; title: string; subtitle?: string; fileName: string; blocks: PdfBlock[] };

/** "PHP 1,234.50" — plain ASCII, safe in every PDF font. */
export const pdfMoney = (n: number) =>
  "PHP " + new Intl.NumberFormat("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0);

export const safeName = (s: string) => s.replace(/[^\w-]+/g, "_");

export async function buildPdf(doc: PdfDoc): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const pdf = new jsPDF({ unit: "pt", format: "a4" });
  const W = pdf.internal.pageSize.getWidth();
  const M = 40;
  let y = M;

  pdf.setFont("helvetica", "bold"); pdf.setFontSize(18); pdf.setTextColor(15, 23, 42);
  pdf.text(doc.title, M, y + 14); y += 22;
  pdf.setFont("helvetica", "normal"); pdf.setFontSize(10); pdf.setTextColor(100, 116, 139);
  pdf.text(doc.business, M, y + 10); y += 14;
  if (doc.subtitle) { pdf.text(doc.subtitle, M, y + 10); y += 14; }
  y += 10;

  const need = (h: number) => { if (y + h > pdf.internal.pageSize.getHeight() - M) { pdf.addPage(); y = M; } };

  for (const b of doc.blocks) {
    if (b.kind === "note") {
      pdf.setFont("helvetica", "normal"); pdf.setFontSize(9); pdf.setTextColor(100, 116, 139);
      const lines = pdf.splitTextToSize(b.text, W - 2 * M) as string[];
      need(lines.length * 12 + 6); pdf.text(lines, M, y + 9); y += lines.length * 12 + 8;
    } else if (b.kind === "kpis") {
      const cols = 3, gap = 10, w = (W - 2 * M - gap * (cols - 1)) / cols, h = 50;
      for (let i = 0; i < b.items.length; i += cols) {
        need(h + gap);
        b.items.slice(i, i + cols).forEach(([label, value, note], j) => {
          const x = M + j * (w + gap);
          pdf.setDrawColor(226, 232, 240); pdf.roundedRect(x, y, w, h, 6, 6);
          pdf.setFont("helvetica", "normal"); pdf.setFontSize(8); pdf.setTextColor(100, 116, 139); pdf.text(label, x + 8, y + 14);
          pdf.setFont("helvetica", "bold"); pdf.setFontSize(12); pdf.setTextColor(15, 23, 42); pdf.text(value, x + 8, y + 32);
          if (note) { pdf.setFont("helvetica", "normal"); pdf.setFontSize(7); pdf.setTextColor(148, 163, 184); pdf.text(pdf.splitTextToSize(note, w - 16)[0], x + 8, y + 44); }
        });
        y += h + gap;
      }
      y += 4;
    } else {
      if (b.title) { need(40); pdf.setFont("helvetica", "bold"); pdf.setFontSize(11); pdf.setTextColor(15, 23, 42); pdf.text(b.title, M, y + 10); y += 16; }
      const columnStyles: Record<number, { halign: "right" }> = {};
      const headStyles2: Record<number, { halign: "right" }> = {};
      (b.right ?? []).forEach((c) => { columnStyles[c] = { halign: "right" }; headStyles2[c] = { halign: "right" }; });
      autoTable(pdf, {
        startY: y, head: [b.head], body: b.rows.length ? b.rows.map((r) => r.map(String)) : [["Nothing to show", ...b.head.slice(1).map(() => "")]],
        margin: { left: M, right: M }, theme: "striped",
        styles: { fontSize: 8, cellPadding: 4, textColor: [30, 41, 59] },
        headStyles: { fillColor: [37, 99, 235], textColor: 255, fontStyle: "bold" },
        columnStyles,
        didParseCell: (h) => { if (h.section === "head" && headStyles2[h.column.index]) h.cell.styles.halign = "right"; },
      });
      y = ((pdf as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 16;
    }
  }

  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p); pdf.setFont("helvetica", "normal"); pdf.setFontSize(8); pdf.setTextColor(148, 163, 184);
    const H = pdf.internal.pageSize.getHeight();
    pdf.text(`BizPilot · generated ${new Date().toLocaleString("en-PH")}`, M, H - 20);
    pdf.text(`Page ${p} of ${pages}`, W - M, H - 20, { align: "right" });
  }
  return pdf.output("blob");
}

export async function downloadPdf(doc: PdfDoc) {
  const blob = await buildPdf(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = doc.fileName.endsWith(".pdf") ? doc.fileName : `${doc.fileName}.pdf`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
