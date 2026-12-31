export const TITLE_LABEL = "📌 JUDUL (paste ke kolom Title)";
export const BODY_LABEL = "📄 BODY (paste ke kolom Description)";
export const END_BODY_LABEL = "— Akhir body —";

export type ReportParts = { title: string; body: string; guide: string };

export function splitReportMarkdown(markdown: string): ReportParts {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let title = "";
  let start = 0;
  if (lines[0]?.startsWith("# ")) {
    title = lines[0].slice(2).trim();
    start = 1;
  } else if (lines[0] === "## " + TITLE_LABEL) {
    const bodyIndex = lines.indexOf("## " + BODY_LABEL);
    if (bodyIndex > 0) {
      title = lines.slice(1, bodyIndex).join("\n").replace(/\n---\s*$/, "").trim();
      start = bodyIndex + 1;
    }
  }

  let fence = "";
  let guideIndex = -1;
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    const match = line.match(/^(\x60{3,}|~{3,})\s*(.*)$/);
    if (match) {
      if (!fence) fence = match[1];
      else if (match[1][0] === fence[0] && match[1].length >= fence.length && !match[2].trim()) fence = "";
      continue;
    }
    if (!fence && line === "## Panduan submit") {
      guideIndex = i;
      break;
    }
  }
  let body = lines.slice(start, guideIndex < 0 ? undefined : guideIndex).join("\n").trim();
  const suffix = "\n\n**" + END_BODY_LABEL + "**\n\n---";
  if (body.endsWith(suffix)) body = body.slice(0, -suffix.length).trim();
  return {
    title: title.replace(/\s*\n\s*/g, " "),
    body,
    guide: guideIndex < 0 ? "" : lines.slice(guideIndex).join("\n").trim(),
  };
}

export function labelReportMarkdown(markdown: string): string {
  const { title, body, guide } = splitReportMarkdown(markdown);
  return [
    "## " + TITLE_LABEL,
    title || "(Judul belum tersedia)",
    "---",
    "## " + BODY_LABEL,
    body,
    ...(guide ? ["**" + END_BODY_LABEL + "**", "---", guide] : []),
  ].join("\n\n") + "\n";
}
