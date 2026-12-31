import { PLATFORM_HOSTS, safeFetch } from "../safe-fetch";

/** Treg gateway. Docs: https://treg.to/docs and https://treg.to/calling.md */
export const TREG_BASE_URL = "https://treg.to";
export const TREG_HOSTS = ["treg.to"];

/**
 * Confirmed catalog tools used for passive recon.
 * Add another tool by looking up its id at GET https://treg.to/catalog/search?q=…
 * then calling tregCall() with that id and the documented body or query.
 */
export const TREG_RECON_TOOLS = {
  serp: "treg.google.serp.organic",
  company: "treg.companies.enrich",
  subdomains: "dataforseo.dataforseo-labs-google-subdomains-live",
} as const;

export type TregCallInit = {
  method?: "GET" | "POST";
  query?: Record<string, string | number | boolean>;
  body?: unknown;
  maxCostUsd?: string;
  timeoutMs?: number;
};

export type TregCallResult = {
  ok: boolean;
  status: number;
  json: unknown;
  error?: string;
};

export type TregEnrichment = {
  hosts: string[];
  relatedHosts: string[];
  notes: string[];
};

const HOST_RE =
  /(?:https?:\/\/)?(?:\*\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)/gi;

function belongsToApex(host: string, apex: string): boolean {
  const value = host.toLowerCase().replace(/\.$/, "");
  return value === apex || value.endsWith(`.${apex}`);
}

function hostFromValue(value: string): string | null {
  const text = value.trim().toLowerCase();
  if (!text) return null;
  try {
    const url = new URL(text.includes("://") ? text : `https://${text}`);
    return url.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function collectHosts(value: unknown, into: Set<string>, depth = 0): void {
  if (depth > 6 || value == null) return;
  if (typeof value === "string") {
    for (const match of value.matchAll(HOST_RE)) {
      const host = match[1]?.toLowerCase().replace(/^www\./, "");
      if (host) into.add(host);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 80)) collectHosts(item, into, depth + 1);
    return;
  }
  if (typeof value === "object") {
    for (const item of Object.values(value as Record<string, unknown>).slice(0, 40)) {
      collectHosts(item, into, depth + 1);
    }
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function outputOf(json: unknown): unknown {
  const root = asRecord(json);
  if (!root) return json;
  if ("output" in root) return root.output;
  return json;
}

export async function tregCatalogSearch(query: string): Promise<unknown> {
  const url = `${TREG_BASE_URL}/catalog/search?q=${encodeURIComponent(query)}&limit=8`;
  const response = await safeFetch(url, { allowHosts: TREG_HOSTS, timeoutMs: 8000 });
  if (response.status >= 400) return null;
  try {
    return JSON.parse(response.body) as unknown;
  } catch {
    return null;
  }
}

export async function tregCall(token: string, endpointId: string, init: TregCallInit = {}): Promise<TregCallResult> {
  const trimmed = token.trim();
  if (trimmed.length < 8) return { ok: false, status: 0, json: null, error: "No Treg key." };
  if (!/^[a-z0-9._:-]+$/i.test(endpointId)) {
    return { ok: false, status: 0, json: null, error: "Unknown Treg tool id." };
  }

  const url = new URL(`${TREG_BASE_URL}/call/${endpointId}`);
  for (const [key, value] of Object.entries(init.query ?? {})) {
    url.searchParams.set(key, String(value));
  }

  try {
    const response = await safeFetch(url.toString(), {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      allowHosts: TREG_HOSTS,
      timeoutMs: init.timeoutMs ?? 18000,
      maxBytes: 400_000,
      headers: {
        "X-Treg-Token": trimmed,
        Accept: "application/json",
        "X-Treg-Route-Max-Cost": init.maxCostUsd ?? "0.05",
        ...(init.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });

    let json: unknown = null;
    try {
      json = JSON.parse(response.body) as unknown;
    } catch {
      json = null;
    }

    if (response.status === 401 || response.status === 403) {
      return { ok: false, status: response.status, json, error: "Treg key was rejected." };
    }
    if (response.status >= 400) {
      return { ok: false, status: response.status, json, error: "Treg tool call failed." };
    }
    return { ok: true, status: response.status, json };
  } catch {
    return { ok: false, status: 0, json: null, error: "Treg was unreachable." };
  }
}

function readCompanyNotes(json: unknown): { notes: string[]; hosts: string[] } {
  const output = asRecord(outputOf(json)) ?? asRecord(json);
  const notes: string[] = [];
  const hosts: string[] = [];
  if (!output) return { notes, hosts };

  const name = typeof output.name === "string" ? output.name : "";
  const domain = typeof output.domain === "string" ? output.domain : "";
  const website = typeof output.website === "string" ? output.website : "";
  const industry = typeof output.industry === "string" ? output.industry : "";
  const linkedin = typeof output.linkedin_url === "string" ? output.linkedin_url : "";
  const technologies = Array.isArray(output.technologies)
    ? output.technologies.filter((item): item is string => typeof item === "string").slice(0, 8)
    : [];

  if (name) notes.push(`Company footprint: ${name}${industry ? ` · ${industry}` : ""}.`);
  if (linkedin) notes.push(`Public LinkedIn page noted for context: ${linkedin}`);
  if (technologies.length) notes.push(`Public tech signals: ${technologies.join(", ")}.`);

  for (const value of [domain, website]) {
    const host = hostFromValue(value);
    if (host) hosts.push(host);
  }
  return { notes, hosts };
}

function readSubdomains(json: unknown): string[] {
  const hosts = new Set<string>();
  const root = asRecord(json);
  const tasks = Array.isArray(root?.tasks) ? root.tasks : [];
  for (const task of tasks) {
    const result = asRecord(task)?.result;
    const rows = Array.isArray(result) ? result : [];
    for (const row of rows) {
      const items = asRecord(row)?.items;
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        const subdomain = asRecord(item)?.subdomain;
        if (typeof subdomain === "string") hosts.add(subdomain.toLowerCase().replace(/^www\./, ""));
      }
    }
  }
  if (hosts.size === 0) collectHosts(json, hosts);
  return [...hosts];
}

export async function enrichTargetWithTreg(token: string, apex: string): Promise<TregEnrichment> {
  const notes: string[] = [];
  const found = new Set<string>();

  const [serp, company, subdomains] = await Promise.all([
    tregCall(token, TREG_RECON_TOOLS.serp, {
      method: "POST",
      body: { q: `site:${apex}`, country: "us", language: "en", limit: 10 },
      timeoutMs: 22000,
    }),
    tregCall(token, TREG_RECON_TOOLS.company, {
      method: "POST",
      body: { domain: apex },
      timeoutMs: 16000,
    }),
    tregCall(token, TREG_RECON_TOOLS.subdomains, {
      method: "POST",
      body: [{ target: apex, language_name: "English", location_code: 2840, limit: 20 }],
      timeoutMs: 16000,
    }),
  ]);

  if (serp.ok) {
    collectHosts(outputOf(serp.json) ?? serp.json, found);
    notes.push("Treg search results were checked for indexed hosts.");
  } else if (serp.error) {
    notes.push(`Treg search skipped: ${serp.error}`);
  }

  if (company.ok) {
    const companyRead = readCompanyNotes(company.json);
    notes.push(...companyRead.notes);
    for (const host of companyRead.hosts) found.add(host);
    if (!companyRead.notes.length) notes.push("Treg company lookup returned no public profile.");
  } else if (company.error) {
    notes.push(`Treg company lookup skipped: ${company.error}`);
  }

  if (subdomains.ok) {
    const names = readSubdomains(subdomains.json);
    for (const host of names) found.add(host);
    notes.push(names.length ? `Treg listed ${names.length} related host names.` : "Treg subdomain lookup returned no extra names.");
  } else if (subdomains.error) {
    notes.push(`Treg subdomain lookup skipped: ${subdomains.error}`);
  }

  const hosts = [...found].filter((host) => belongsToApex(host, apex) && !PLATFORM_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`)));
  const relatedHosts = [...found].filter((host) => !belongsToApex(host, apex)).slice(0, 8);

  if (hosts.length) notes.push(`Treg added ${hosts.length} host${hosts.length === 1 ? "" : "s"} under ${apex} to passive discovery.`);
  if (relatedHosts.length) {
    notes.push(`Related names kept as context only, not added to scan scope: ${relatedHosts.join(", ")}.`);
  }
  if (!serp.ok && !company.ok && !subdomains.ok) {
    notes.push("Treg recon did not complete. Built-in passive sources still ran.");
  }

  return { hosts: hosts.slice(0, 16), relatedHosts, notes };
}
