import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { ReportBlock } from "./evidence-report";

export async function reportToPdf(blocks: ReportBlock[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);
  const supported = new Map<PDFFont, Set<number>>();
  for (const font of [regular, bold, mono]) supported.set(font, new Set(font.getCharacterSet()));

  const W = 595.28, H = 841.89, M = 52;
  const width = W - M * 2;
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - 62;
  const ink = rgb(0.12, 0.14, 0.17);
  const green = rgb(0.04, 0.43, 0.31);
  const muted = rgb(0.4, 0.43, 0.47);

  const canEncode = (text: string, font: PDFFont) =>
    [...text].every((ch) => supported.get(font)!.has(ch.codePointAt(0)!));

  const canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
  const ctx = canvas?.getContext("2d") ?? null;

  function fontCss(font: PDFFont, size: number) {
    return (font === bold ? "bold " : "") + size + "px " +
      (font === mono ? "monospace" : "Helvetica, Arial, sans-serif");
  }

  function measure(text: string, font: PDFFont, size: number): number {
    if (canEncode(text, font)) return font.widthOfTextAtSize(text, size);
    if (ctx) {
      ctx.font = fontCss(font, size);
      return ctx.measureText(text).width;
    }
    return regular.widthOfTextAtSize([...text].map((ch) => canEncode(ch, font) ? ch : "?").join(""), size);
  }

  function wrap(text: string, font: PDFFont, size: number, max: number): string[] {
    const lines: string[] = [];
    const normalized = text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ")
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "");
    for (const paragraph of normalized.split("\n")) {
      let line = "";
      const tokens = paragraph.match(/\s+|[^\s]+/gu) ?? [];
      for (const token of tokens) {
        if (measure(line + token, font, size) <= max) {
          line += token;
          continue;
        }
        if (line.trim()) {
          lines.push(line.trimEnd());
          line = "";
        }
        if (!token.trim()) continue;
        for (const ch of token) {
          if (line && measure(line + ch, font, size) > max) {
            lines.push(line);
            line = "";
          }
          line += ch;
        }
      }
      lines.push(line.trimEnd());
    }
    return lines;
  }

  function newPage() {
    page = doc.addPage([W, H]);
    y = H - 62;
  }

  async function draw(text: string, x: number, font: PDFFont, size: number, color = ink) {
    if (canEncode(text, font)) {
      page.drawText(text, { x, y, size, font, color });
      return;
    }
    if (canvas && ctx) {
      const scale = 3;
      const w = Math.max(1, measure(text, font, size));
      canvas.width = Math.ceil((w + 4) * scale);
      canvas.height = Math.ceil(size * 1.6 * scale);
      ctx.scale(scale, scale);
      ctx.font = fontCss(font, size);
      ctx.fillStyle = "#1f242b";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(text, 0, size * 1.15);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (blob) {
        const image = await doc.embedPng(await blob.arrayBuffer());
        page.drawImage(image, {
          x, y: y - size * 0.45,
          width: canvas.width / scale, height: canvas.height / scale,
        });
        return;
      }
    }
    const fallback = [...text].map((ch) => canEncode(ch, font)
      ? ch : "[U+" + ch.codePointAt(0)!.toString(16).toUpperCase() + "]").join("");
    // Preserve unusual characters even when generating outside a browser.
    let remaining = fallback;
    const max = W - M - x;
    while (remaining) {
      let count = remaining.length;
      while (count > 1 && font.widthOfTextAtSize(remaining.slice(0, count), size) > max) count -= 1;
      page.drawText(remaining.slice(0, count), { x, y, size, font, color });
      remaining = remaining.slice(count);
      if (remaining) {
        y -= size + 4;
        if (y < 58) newPage();
      }
    }
  }

  const labeled: ReportBlock[] = [];
  for (const original of blocks) {
    if (original.kind === "h1") {
      labeled.push({ kind: "label", text: "1. JUDUL (paste ke kolom Title)" });
      labeled.push(original);
      labeled.push({ kind: "label", text: "2. BODY (paste ke kolom Description)" });
    } else {
      labeled.push(original);
    }
  }

  for (const block of labeled) {
    // Give the personal submission guide its own page so it is easy to leave out.
    if (block.kind === "h2" && block.text === "Panduan submit" && y < H - 62) newPage();

    const font = block.kind === "code" ? mono : block.kind.startsWith("h") || block.kind === "label" ? bold : regular;
    const size = block.kind === "label" ? 12.5 : block.kind === "h1" ? 22 : block.kind === "h2" ? 15 : block.kind === "h3" ? 11.5 :
      block.kind === "code" ? 8.8 : 10.8;
    const lh = block.kind === "label" ? 27 : block.kind === "h1" ? 28 : block.kind === "code" ? 12.5 : size + 5;
    const indent = block.kind === "item" ? 20 : block.kind === "code" ? 10 : 0;
    const before = block.kind === "label" ? 5 : block.kind === "h2" ? 14 : block.kind === "h3" ? 5 : 0;
    const after = block.kind === "label" ? 10 : block.kind === "item" ? 4 : block.kind === "code" ? 10 : 7;
    const lines = wrap(block.text, font, size, width - indent - (block.kind === "code" ? 10 : block.kind === "label" ? 20 : 0));

    const needed = before + lh * (block.kind.startsWith("h") || block.kind === "label" ? lines.length + 2 : Math.min(lines.length, 3));
    if (y - needed < 55 && y < H - 62) newPage();
    y -= before;

    for (let i = 0; i < lines.length; i += 1) {
      if (y - lh < 52) newPage();
      if (block.kind === "code") {
        page.drawRectangle({ x: M, y: y - 3.5, width, height: lh, color: rgb(0.95, 0.96, 0.96) });
      }
      if (block.kind === "label") {
        page.drawRectangle({ x: M, y: y - 8, width, height: lh, color: rgb(0.89, 0.95, 0.92) });
      }
      if (block.kind === "item" && i === 0) await draw(block.marker, M, regular, size, muted);
      await draw(lines[i], M + indent + (block.kind === "label" ? 10 : 0), font, size, block.kind === "h2" || block.kind === "label" ? green : ink);
      y -= lh;
    }
    y -= after;
  }

  const pages = doc.getPages();
  pages.forEach((pg, i) => {
    pg.drawRectangle({ x: M, y: H - 35, width, height: 2, color: green });
    pg.drawLine({ start: { x: M, y: 39 }, end: { x: W - M, y: 39 }, thickness: 0.5, color: rgb(0.82, 0.84, 0.85) });
    const footer = (i + 1) + " / " + pages.length;
    pg.drawText(footer, { x: W - M - regular.widthOfTextAtSize(footer, 8.5), y: 26, size: 8.5, font: regular, color: muted });
  });
  const title = blocks.find((b) => b.kind === "h1")?.text ?? "Security report";
  doc.setTitle(title);
  return doc.save();
}
