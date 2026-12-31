"use client";

import ReactMarkdown from "react-markdown";
import rehypeSanitize, { defaultSchema, type Options } from "rehype-sanitize";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";

const schema: Options = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    href: ["http", "https", "mailto"],
  },
};

function safeHref(href?: string): string | undefined {
  if (!href) return undefined;
  try {
    const url = new URL(href, "https://huntdesk.local");
    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:") return href;
  } catch {
    return undefined;
  }
  return undefined;
}

/** Close unmatched markers so a streaming reply does not flash raw ** or `. */
export function prepareMarkdown(text: string): string {
  let next = text.replace(/\r\n/g, "\n");
  if ((next.match(/```/g) ?? []).length % 2 === 1) next += "\n```";
  const withoutFences = next.replace(/```[\s\S]*?```/g, "");
  if ((withoutFences.match(/`/g) ?? []).length % 2 === 1) next += "`";
  const withoutCode = withoutFences.replace(/`[^`]*`/g, "");
  if ((withoutCode.match(/\*\*/g) ?? []).length % 2 === 1) next += "**";
  return next;
}

export function MarkdownBody({ text }: { text: string }) {
  return (
    <div className="hd-md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        rehypePlugins={[[rehypeSanitize, schema]]}
        components={{
          a: ({ href, children }) => {
            const safe = safeHref(href);
            if (!safe) return <span>{children}</span>;
            return (
              <a href={safe} target="_blank" rel="noopener noreferrer">
                {children}
              </a>
            );
          },
        }}
      >
        {prepareMarkdown(text)}
      </ReactMarkdown>
    </div>
  );
}
