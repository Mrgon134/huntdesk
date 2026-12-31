export type HuntBrief = {
  source: string;
  endpoints: string[];
  patterns: string[];
  payloads: string[];
  checklist: string[];
};

const PATTERN_HINTS: Array<{ id: string; re: RegExp }> = [
  { id: "XSS", re: /\bxss\b|cross[- ]site scripting|<script/i },
  { id: "IDOR", re: /\bidor\b|insecure direct object|bola\b/i },
  { id: "SSRF", re: /\bssrf\b|server[- ]side request/i },
  { id: "SQL injection", re: /\bsqli\b|sql injection/i },
  { id: "Auth bypass", re: /auth(?:entication)? bypass|broken access/i },
  { id: "Open redirect", re: /open redirect/i },
  { id: "JWT", re: /\bjwt\b|json web token/i },
  { id: "CSRF", re: /\bcsrf\b/i },
];

function unique(items: string[], limit: number): string[] {
  return [...new Set(items.map((item) => item.trim()).filter(Boolean))].slice(0, limit);
}

export function briefFromWriteup(text: string, source = "pasted writeup"): HuntBrief {
  const endpoints = unique(
    [
      ...(text.match(/https?:\/\/[^\s)>\]]+/gi) ?? []),
      ...(text.match(/(?:GET|POST|PUT|PATCH|DELETE)\s+(\/[^\s]+)/gi) ?? []).map((item) => item.replace(/^(?:GET|POST|PUT|PATCH|DELETE)\s+/i, "")),
      ...(text.match(/(?:^|\s)(\/[a-z0-9_\-./{}:?=&]+)/gi) ?? []),
    ],
    16,
  );
  const patterns = PATTERN_HINTS.filter((item) => item.re.test(text)).map((item) => item.id);
  const payloads = unique(
    [
      ...(text.match(/`([^`]{3,80})`/g) ?? []).map((item) => item.slice(1, -1)),
      ...(text.match(/<script[\s\S]{0,60}?<\/script>/gi) ?? []),
      ...(text.match(/(?:'|")\s*or\s+1=1/gi) ?? []),
    ],
    10,
  );

  const checklist = [
    ...patterns.map((pattern) => `Look for ${pattern} on the current program's in-scope hosts.`),
    ...endpoints.slice(0, 8).map((endpoint) => `Check whether ${endpoint} exists on an in-scope host before testing it.`),
    ...payloads.slice(0, 4).map((payload) => `If authorized, try the writeup payload only inside scope: ${payload}`),
    "Stay inside the current program scope. Do not replay the writeup against a host that is not listed.",
  ];

  return {
    source,
    endpoints,
    patterns: patterns.length ? patterns : ["General recon"],
    payloads,
    checklist: unique(checklist, 16),
  };
}
