import { OSINT_HOSTS, SafeFetchError, safeFetch, type SafeResponse } from "./safe-fetch";
import { evaluateScope, extractHosts, parseScopeLines } from "./scope";
import type { CoverageSummary, ProgramScope, RateLimitWindow } from "./types";
import { mergeRateLimits, parseRetryAfter } from "./post-scan";

export type ToolExecOutput = {
  ok: boolean;
  blocked?: boolean;
  httpStatus?: number;
  label: string;
  summary: string;
  request?: string;
  responseExcerpt?: string;
  detail: string;
  data: Record<string, unknown>;
};

export class CoverageTracker {
  private startedAt = Date.now();
  private hosts = new Set<string>();
  rateLimits: RateLimitWindow[] = [];
  httpRequests = 0;
  subdomainsFound = 0;
  dnsRecords = 0;
  jsBundlesScanned = 0;
  endpointsExtracted = 0;
  exposedPathsChecked = 0;
  headerChecks = 0;
  corsChecks = 0;
  redirectChecks = 0;
  blockedOutOfScope = 0;
  wellKnownChecked = 0;
  techFingerprints = 0;

  recordHost(host: string) {
    const clean = host.trim().toLowerCase();
    if (clean) this.hosts.add(clean);
  }

  toSummary(): CoverageSummary {
    return {
      hostsCovered: [...this.hosts],
      httpRequests: this.httpRequests,
      subdomainsFound: this.subdomainsFound,
      dnsRecords: this.dnsRecords,
      jsBundlesScanned: this.jsBundlesScanned,
      endpointsExtracted: this.endpointsExtracted,
      exposedPathsChecked: this.exposedPathsChecked,
      headerChecks: this.headerChecks,
      corsChecks: this.corsChecks,
      redirectChecks: this.redirectChecks,
      blockedOutOfScope: this.blockedOutOfScope,
      durationMs: Date.now() - this.startedAt,
      ...(this.rateLimits.length ? { rateLimits: this.rateLimits } : {}),
      checks: [
        { name: "HTTP requests", count: this.httpRequests, status: this.httpRequests > 0 ? "done" : "skipped" },
        { name: "DNS records", count: this.dnsRecords, status: this.dnsRecords > 0 ? "done" : "skipped" },
        { name: "Subdomain candidates (crt.sh)", count: this.subdomainsFound, status: this.subdomainsFound > 0 ? "done" : "skipped", note: "Candidates only — not probed unless confirmed" },
        { name: "Well-known / crawl files", count: this.wellKnownChecked, status: this.wellKnownChecked > 0 ? "done" : "skipped" },
        { name: "Tech fingerprints", count: this.techFingerprints, status: this.techFingerprints > 0 ? "done" : "skipped" },
        { name: "JS bundles & endpoints", count: this.endpointsExtracted, status: this.jsBundlesScanned > 0 ? "done" : "skipped", note: `${this.jsBundlesScanned} bundles scanned` },
        { name: "Exposed path probes", count: this.exposedPathsChecked, status: this.exposedPathsChecked > 0 ? "done" : "skipped" },
        { name: "Security headers & cookies", count: this.headerChecks, status: this.headerChecks > 0 ? "done" : "skipped" },
        { name: "CORS checks", count: this.corsChecks, status: this.corsChecks > 0 ? "done" : "skipped" },
        { name: "Open-redirect param checks", count: this.redirectChecks, status: this.redirectChecks > 0 ? "done" : "skipped" },
        ...(this.blockedOutOfScope > 0
          ? [{ name: "Out-of-scope blocked", count: this.blockedOutOfScope, status: "warn" as const }]
          : []),
      ],
    };
  }
}

export const SERVER_SCAN_TOOL_SCHEMAS = [
  {
    type: "function",
    function: {
      name: "http_fetch",
      description: "Perform a passive, scope-guarded HTTP GET or HEAD request on an in-scope URL. Returns status, headers, line count, and body excerpt.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Full http(s) URL inside confirmed scope" },
          method: { type: "string", enum: ["GET", "HEAD"], description: "HTTP method (default GET)" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "crtsh_subdomains",
      description: "Query crt.sh certificate transparency logs for candidate subdomains of an in-scope domain. Results are unconfirmed candidates and are NOT automatically added to scope.",
      parameters: {
        type: "object",
        properties: {
          domain: { type: "string", description: "Apex domain in scope (e.g. betterteam.com)" },
        },
        required: ["domain"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "dns_resolve",
      description: "Resolve public DNS records (A, AAAA, CNAME, TXT, MX, NS) for an in-scope hostname via dns.google.",
      parameters: {
        type: "object",
        properties: {
          host: { type: "string", description: "In-scope hostname (e.g. betterteam.com)" },
        },
        required: ["host"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "tech_fingerprint",
      description: "Passively fingerprint web stack, CDN/WAF, server headers, frameworks, and meta generators on an in-scope URL.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "In-scope URL to fingerprint" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "crawl_well_known",
      description: "Fetch /robots.txt, /sitemap.xml, /.well-known/security.txt, and /.well-known/openid-configuration on an in-scope host.",
      parameters: {
        type: "object",
        properties: {
          host: { type: "string", description: "In-scope hostname (e.g. betterteam.com)" },
        },
        required: ["host"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "js_extract_endpoints",
      description: "Fetch an in-scope page, locate same-scope JS bundles, and passively extract API paths, routes, and GraphQL endpoints.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "In-scope page or JS URL" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_exposed_paths",
      description: "Passively check common exposed files and API documentation paths (/.git/HEAD, /.env, /swagger.json, /openapi.json, /api-docs, /graphql, /backup.zip, /.DS_Store) on an in-scope host with signature validation to avoid false positives.",
      parameters: {
        type: "object",
        properties: {
          host: { type: "string", description: "In-scope hostname" },
          paths: {
            type: "array",
            items: { type: "string" },
            description: "Optional custom list of paths starting with / (max 10)",
          },
        },
        required: ["host"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_security_posture",
      description: "Inspect HTTP security headers (CSP, HSTS, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy), Set-Cookie flags (HttpOnly, Secure, SameSite), and CORS reflection on an in-scope URL.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "In-scope URL to audit" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_open_redirect",
      description: "Passively check common redirect parameters (next, redirect, returnTo, url, continue) on an in-scope URL without following redirects, checking if Location reflects an external domain.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "In-scope URL (e.g. https://example.com/login)" },
          params: {
            type: "array",
            items: { type: "string" },
            description: "Optional query parameter names to test (max 5)",
          },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "discover_api_docs",
      description: "Passively probe common OpenAPI/Swagger/GraphQL/API documentation endpoints on an in-scope host and extract documented API paths.",
      parameters: {
        type: "object",
        properties: {
          host: { type: "string", description: "In-scope hostname (e.g. betterteam.com)" },
        },
        required: ["host"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "inspect_auth_flows",
      description: "Passively inspect authentication & OAuth pages (/login, /signin, /signup, /forgot-password, /.well-known/oauth-authorization-server) on an in-scope host for cookie flags, CSRF tokens, and redirect behavior.",
      parameters: {
        type: "object",
        properties: {
          host: { type: "string", description: "In-scope hostname" },
        },
        required: ["host"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "discover_js_params",
      description: "Deeper passive JS analysis on an in-scope URL: scans up to 8 same-scope JS bundles to extract API endpoints, query parameter names, and client-side routes.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "In-scope page or JS bundle URL" },
        },
        required: ["url"],
      },
    },
  },
] as const;

const MAX_HTTP_REQUESTS_PER_RUN = 48;

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function normalizeHost(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .split("/")[0]
    .split(":")[0]
    .toLowerCase();
}

function guardTarget(target: string, program: ProgramScope, tracker: CoverageTracker): { allowed: true; host: string } | { allowed: false; reason: string } {
  const verdict = evaluateScope(target, program);
  if (!verdict.allowed) {
    tracker.blockedOutOfScope += 1;
    return { allowed: false, reason: verdict.reason };
  }
  const hosts = extractHosts(target);
  const host = hosts[0] ?? normalizeHost(target);
  tracker.recordHost(host);
  return { allowed: true, host };
}

function formatHeaders(headers: Record<string, string>, keys?: string[]): string {
  const entries = Object.entries(headers);
  const selected = keys ? entries.filter(([k]) => keys.includes(k.toLowerCase())) : entries.slice(0, 14);
  return selected.map(([k, v]) => `${k}: ${v}`).join("\n");
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function scopedFetch(
  url: string,
  program: ProgramScope,
  tracker: CoverageTracker,
  init?: Parameters<typeof safeFetch>[1],
): Promise<{ ok: true; res: SafeResponse } | { ok: false; blocked?: boolean; error: string }> {
  const guard = guardTarget(url, program, tracker);
  if (!guard.allowed) {
    return { ok: false, blocked: true, error: `Scope guard blocked ${url}: ${guard.reason}` };
  }
  if (tracker.httpRequests >= MAX_HTTP_REQUESTS_PER_RUN) {
    return { ok: false, error: `Request cap (${MAX_HTTP_REQUESTS_PER_RUN}) reached for this scan run.` };
  }
  tracker.httpRequests += 1;
  await sleep(90);
  const redirectBlock: { value?: { error: string; blocked?: boolean } } = {};
  try {
    const res = await safeFetch(url, {
      timeoutMs: 6500,
      maxBytes: 220_000,
      ...init,
      beforeRedirect: (redirectUrl) => {
        const redirectGuard = guardTarget(redirectUrl, program, tracker);
        if (!redirectGuard.allowed) {
          redirectBlock.value = { blocked: true, error: `Scope guard blocked redirect to ${redirectUrl}: ${redirectGuard.reason}` };
          throw new SafeFetchError(redirectBlock.value.error, 403);
        }
        if (tracker.httpRequests >= MAX_HTTP_REQUESTS_PER_RUN) {
          redirectBlock.value = { error: `Request cap (${MAX_HTTP_REQUESTS_PER_RUN}) reached for this scan run.` };
          throw new SafeFetchError(redirectBlock.value.error);
        }
        tracker.httpRequests += 1;
      },
    });
    if (res.status === 429) {
      const now = Date.now();
      const retryAt = parseRetryAfter(res.headers["retry-after"], now);
      const hosts = new Set([new URL(url).hostname.toLowerCase(), new URL(res.url).hostname.toLowerCase()]);
      tracker.rateLimits = mergeRateLimits(
        tracker.rateLimits,
        [...hosts].map((host) => ({ host, observedAt: now, retryAt })),
      );
    }
    return { ok: true, res };
  } catch (err) {
    if (redirectBlock.value) return { ok: false, ...redirectBlock.value };
    return {
      ok: false,
      error: err instanceof SafeFetchError ? err.message : "Network request failed.",
    };
  }
}

export async function executeScanTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  program: ProgramScope,
  tracker: CoverageTracker,
): Promise<ToolExecOutput> {
  if (toolName === "http_fetch") {
    const url = normalizeUrl(String(rawArgs.url ?? ""));
    const method = rawArgs.method === "HEAD" ? "HEAD" : "GET";
    const fetched = await scopedFetch(url, program, tracker, { method });
    if (!fetched.ok) {
      return {
        ok: false,
        blocked: fetched.blocked,
        label: `${method} ${url}`,
        summary: fetched.error,
        request: `${method} ${url}`,
        detail: fetched.error,
        data: { url, error: fetched.error, blocked: Boolean(fetched.blocked) },
      };
    }
    const { res } = fetched;
    const lines = res.body ? res.body.split(/\r?\n/).length : 0;
    const contentType = res.headers["content-type"] ?? "unknown";
    const excerpt = `HTTP ${res.status} (${contentType})\n${formatHeaders(res.headers)}\n\n${res.body.slice(0, 1200)}`;
    return {
      ok: true,
      httpStatus: res.status,
      label: `${method} ${url} → ${res.status}, ${lines} lines`,
      summary: `HTTP ${res.status} · ${contentType.split(";")[0]} · ${lines} lines`,
      request: `${method} ${url}`,
      responseExcerpt: excerpt,
      detail: excerpt,
      data: {
        url: res.url,
        status: res.status,
        contentType,
        lines,
        headers: res.headers,
        bodyExcerpt: res.body.slice(0, 2500),
      },
    };
  }

  if (toolName === "crtsh_subdomains") {
    const domain = normalizeHost(String(rawArgs.domain ?? ""));
    const guard = guardTarget(domain, program, tracker);
    if (!guard.allowed) {
      return {
        ok: false,
        blocked: true,
        label: `crt.sh ${domain}`,
        summary: guard.reason,
        detail: guard.reason,
        data: { domain, blocked: true, error: guard.reason },
      };
    }
    try {
      const res = await safeFetch(`https://crt.sh/?q=${encodeURIComponent(`%.${domain}`)}&output=json`, {
        allowHosts: OSINT_HOSTS,
        timeoutMs: 7000,
        maxBytes: 600_000,
      });
      if (res.status >= 400) {
        return {
          ok: false,
          httpStatus: res.status,
          label: `crt.sh %.${domain} → ${res.status}`,
          summary: `crt.sh returned HTTP ${res.status}`,
          detail: `crt.sh unavailable (HTTP ${res.status})`,
          data: { domain, candidates: [] },
        };
      }
      const rows = JSON.parse(res.body) as Array<{ name_value?: string }>;
      const set = new Set<string>();
      for (const row of rows.slice(0, 400)) {
        for (const item of (row.name_value ?? "").split(/\s+/)) {
          const clean = item.replace(/^\*\./, "").trim().toLowerCase();
          if (clean && (clean === domain || clean.endsWith(`.${domain}`)) && !clean.includes("*")) {
            set.add(clean);
          }
        }
      }
      const inScopeHosts = new Set(parseScopeLines(program.inScope).flatMap((l) => extractHosts(l)));
      const all = [...set].sort();
      const candidates = all.filter((h) => !inScopeHosts.has(h)).slice(0, 40);
      tracker.subdomainsFound += candidates.length;
      return {
        ok: true,
        httpStatus: res.status,
        label: `crt.sh %.${domain} → ${candidates.length} candidate subdomain${candidates.length === 1 ? "" : "s"}`,
        summary: `${candidates.length} unconfirmed candidate subdomains (not auto-scanned)`,
        request: `GET https://crt.sh/?q=%.${domain}&output=json`,
        responseExcerpt: candidates.slice(0, 25).join("\n") || "(none beyond confirmed scope)",
        detail: `Found ${candidates.length} candidate subdomains. Treat as candidates requiring user confirmation before probing.`,
        data: {
          domain,
          totalFound: all.length,
          candidates,
          note: "Candidates require explicit user confirmation; do NOT probe unconfirmed customer/tenant subdomains.",
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "crt.sh lookup failed";
      return {
        ok: false,
        label: `crt.sh %.${domain} → unavailable`,
        summary: msg,
        detail: msg,
        data: { domain, candidates: [], error: msg },
      };
    }
  }

  if (toolName === "dns_resolve") {
    const host = normalizeHost(String(rawArgs.host ?? ""));
    const guard = guardTarget(host, program, tracker);
    if (!guard.allowed) {
      return {
        ok: false,
        blocked: true,
        label: `DNS ${host}`,
        summary: guard.reason,
        detail: guard.reason,
        data: { host, blocked: true, error: guard.reason },
      };
    }
    const types = ["A", "AAAA", "CNAME", "TXT", "MX", "NS"];
    const records: Record<string, string[]> = {};
    let total = 0;
    await Promise.all(
      types.map(async (type) => {
        try {
          const res = await safeFetch(`https://dns.google/resolve?name=${encodeURIComponent(host)}&type=${type}`, {
            allowHosts: OSINT_HOSTS,
            timeoutMs: 5000,
          });
          if (res.status < 400) {
            const payload = JSON.parse(res.body) as { Answer?: Array<{ data?: string }> };
            const vals = (payload.Answer ?? [])
              .map((a) => a.data?.trim())
              .filter((v): v is string => Boolean(v));
            if (vals.length) {
              records[type] = vals.slice(0, 8);
              total += vals.length;
            }
          }
        } catch {
          // Best-effort DNS lookup.
        }
      }),
    );
    tracker.dnsRecords += total;
    const summaryLines = Object.entries(records)
      .map(([k, v]) => `${k}: ${v.join(", ")}`)
      .join("\n");
    return {
      ok: true,
      httpStatus: 200,
      label: `DNS resolve ${host} → ${total} record${total === 1 ? "" : "s"}`,
      summary: Object.keys(records).length ? `Found ${Object.keys(records).join(", ")} (${total} total)` : "No public records returned",
      request: `DNS A/AAAA/CNAME/TXT/MX/NS ${host}`,
      responseExcerpt: summaryLines || "(no records)",
      detail: summaryLines || "No DNS records returned.",
      data: { host, total, records },
    };
  }

  if (toolName === "tech_fingerprint") {
    const url = normalizeUrl(String(rawArgs.url ?? ""));
    const fetched = await scopedFetch(url, program, tracker);
    if (!fetched.ok) {
      return {
        ok: false,
        blocked: fetched.blocked,
        label: `Fingerprint ${url}`,
        summary: fetched.error,
        request: `GET ${url}`,
        detail: fetched.error,
        data: { url, error: fetched.error },
      };
    }
    tracker.techFingerprints += 1;
    const { res } = fetched;
    const signals: string[] = [];
    const h = res.headers;
    if (h["server"]) signals.push(`Server: ${h["server"]}`);
    if (h["x-powered-by"]) signals.push(`X-Powered-By: ${h["x-powered-by"]}`);
    if (h["via"]) signals.push(`Via: ${h["via"]}`);
    if (h["cf-ray"]) signals.push("CDN/WAF: Cloudflare");
    if (h["x-amz-cf-id"] || h["x-amz-request-id"]) signals.push("Cloud/CDN: AWS CloudFront/S3");
    if (h["x-vercel-id"]) signals.push("Platform: Vercel");
    if (h["x-netlify-request-id"]) signals.push("Platform: Netlify");
    if (h["x-fastly-request-id"] || h["fastly-debug-digest"]) signals.push("CDN: Fastly");
    if (h["x-drupal-cache"] || /drupal/i.test(res.body.slice(0, 6000))) signals.push("CMS: Drupal");
    if (/wp-content|wp-includes/i.test(res.body.slice(0, 12000))) signals.push("CMS: WordPress");
    if (/__NEXT_DATA__|_next\/static/i.test(res.body.slice(0, 16000))) signals.push("Framework: Next.js");
    if (/data-reactroot|react-dom/i.test(res.body.slice(0, 16000))) signals.push("Frontend: React");
    if (/ng-version|angular/i.test(res.body.slice(0, 12000))) signals.push("Frontend: Angular");
    if (/rails|csrf-token/i.test(res.body.slice(0, 8000)) && h["x-request-id"]) signals.push("Framework hint: Ruby on Rails");
    const gen = res.body.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)["']/i)?.[1];
    if (gen) signals.push(`Generator: ${gen}`);

    return {
      ok: true,
      httpStatus: res.status,
      label: `Fingerprint ${url} → ${res.status}, ${signals.length} signal${signals.length === 1 ? "" : "s"}`,
      summary: signals.slice(0, 4).join(" · ") || `HTTP ${res.status}, no explicit server signatures`,
      request: `GET ${url}`,
      responseExcerpt: signals.join("\n") || formatHeaders(h),
      detail: signals.join("\n") || "No explicit framework/server signatures detected.",
      data: { url: res.url, status: res.status, signals, headers: h },
    };
  }

  if (toolName === "crawl_well_known") {
    const host = normalizeHost(String(rawArgs.host ?? ""));
    const paths = ["/robots.txt", "/sitemap.xml", "/.well-known/security.txt", "/.well-known/openid-configuration"];
    const results: Array<{ path: string; status?: number; lines?: number; preview?: string; disallowed?: string[]; error?: string }> = [];
    for (const path of paths) {
      const url = `https://${host}${path}`;
      const fetched = await scopedFetch(url, program, tracker, { maxBytes: 80_000 });
      tracker.wellKnownChecked += 1;
      if (!fetched.ok) {
        if (fetched.blocked) {
          return {
            ok: false,
            blocked: true,
            label: `Well-known ${host}`,
            summary: fetched.error,
            detail: fetched.error,
            data: { host, blocked: true, error: fetched.error },
          };
        }
        results.push({ path, error: fetched.error });
        continue;
      }
      const { res } = fetched;
      const lines = res.body ? res.body.split(/\r?\n/).length : 0;
      const disallowed =
        path === "/robots.txt" && res.status === 200
          ? [...res.body.matchAll(/^Disallow:\s*(.+)$/gim)].map((m) => m[1].trim()).slice(0, 25)
          : undefined;
      results.push({
        path,
        status: res.status,
        lines,
        disallowed,
        preview: res.status < 400 ? res.body.slice(0, 600) : undefined,
      });
    }
    const okCount = results.filter((r) => r.status && r.status < 400).length;
    const summaryText = results.map((r) => `${r.path} → ${r.status ?? "err"}${r.lines && r.status && r.status < 400 ? ` (${r.lines} lines)` : ""}`).join(" · ");
    return {
      ok: true,
      httpStatus: 200,
      label: `Well-known ${host} → ${okCount}/${paths.length} readable`,
      summary: summaryText,
      request: paths.map((p) => `GET https://${host}${p}`).join("\n"),
      responseExcerpt: results
        .map((r) => `${r.path}: HTTP ${r.status ?? "ERR"}${r.disallowed?.length ? ` (Disallow: ${r.disallowed.slice(0, 6).join(", ")})` : ""}`)
        .join("\n"),
      detail: summaryText,
      data: { host, results },
    };
  }

  if (toolName === "js_extract_endpoints") {
    const url = normalizeUrl(String(rawArgs.url ?? ""));
    const fetched = await scopedFetch(url, program, tracker, { maxBytes: 240_000 });
    if (!fetched.ok) {
      return {
        ok: false,
        blocked: fetched.blocked,
        label: `JS extract ${url}`,
        summary: fetched.error,
        request: `GET ${url}`,
        detail: fetched.error,
        data: { url, error: fetched.error },
      };
    }
    const { res } = fetched;
    const scriptUrls = new Set<string>();
    for (const match of res.body.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)) {
      try {
        const resolved = new URL(match[1], res.url).toString();
        if (evaluateScope(resolved, program).allowed) {
          scriptUrls.add(resolved);
        }
      } catch {
        // Ignore invalid script URLs.
      }
      if (scriptUrls.size >= 4) break;
    }

    const endpointSet = new Set<string>();
    const extractFromText = (text: string) => {
      for (const m of text.matchAll(/["'`](\/(?:api|v[1-4]|graphql|auth|oauth|admin|internal|webhook|webhooks|account|billing|files|dashboard)[a-zA-Z0-9_\-/:.?=&]*)["'`]/g)) {
        const ep = m[1];
        if (ep.length > 3 && ep.length < 100 && !/\.(png|jpg|jpeg|svg|css|woff2?|ico|gif)$/i.test(ep)) {
          endpointSet.add(ep);
        }
      }
    };

    extractFromText(res.body);
    const scannedScripts: Array<{ url: string; status?: number; bytes?: number }> = [];
    for (const scriptUrl of scriptUrls) {
      const jsRes = await scopedFetch(scriptUrl, program, tracker, { maxBytes: 200_000 });
      if (jsRes.ok && jsRes.res.status < 400) {
        tracker.jsBundlesScanned += 1;
        extractFromText(jsRes.res.body);
        scannedScripts.push({ url: scriptUrl, status: jsRes.res.status, bytes: jsRes.res.body.length });
      }
    }

    const endpoints = [...endpointSet].sort().slice(0, 40);
    tracker.endpointsExtracted += endpoints.length;
    return {
      ok: true,
      httpStatus: res.status,
      label: `JS extract ${url} → ${scannedScripts.length} bundle${scannedScripts.length === 1 ? "" : "s"}, ${endpoints.length} endpoint${endpoints.length === 1 ? "" : "s"}`,
      summary: endpoints.length ? `Extracted ${endpoints.length} routes from ${scannedScripts.length} JS bundles` : `Scanned ${scannedScripts.length} bundles; no API paths matched`,
      request: `GET ${url} (+ ${scannedScripts.length} same-scope scripts)`,
      responseExcerpt: endpoints.slice(0, 25).join("\n") || "(no API endpoints extracted)",
      detail: endpoints.join(", ") || "No endpoints matched.",
      data: { url: res.url, scannedScripts, endpoints },
    };
  }

  if (toolName === "check_exposed_paths") {
    const host = normalizeHost(String(rawArgs.host ?? ""));
    const defaultPaths = [
      "/.git/HEAD",
      "/.env",
      "/swagger.json",
      "/openapi.json",
      "/api-docs",
      "/graphql",
      "/backup.zip",
      "/.DS_Store",
    ];
    const requested = Array.isArray(rawArgs.paths)
      ? rawArgs.paths.map((p) => String(p).trim()).filter((p) => p.startsWith("/")).slice(0, 10)
      : defaultPaths;
    const paths = requested.length ? requested : defaultPaths;

    const hits: Array<{ path: string; status: number; confirmed: boolean; reason: string; snippet?: string }> = [];
    const checked: Array<{ path: string; status?: number; error?: string }> = [];

    for (const path of paths) {
      const url = `https://${host}${path}`;
      const fetched = await scopedFetch(url, program, tracker, { maxBytes: 40_000, followRedirects: false });
      tracker.exposedPathsChecked += 1;
      if (!fetched.ok) {
        if (fetched.blocked) {
          return {
            ok: false,
            blocked: true,
            label: `Exposed paths ${host}`,
            summary: fetched.error,
            detail: fetched.error,
            data: { host, blocked: true, error: fetched.error },
          };
        }
        checked.push({ path, error: fetched.error });
        continue;
      }
      const { res } = fetched;
      checked.push({ path, status: res.status });
      const ct = (res.headers["content-type"] ?? "").toLowerCase();
      const body = res.body;

      // Strict signature checks to avoid soft-404 HTML false positives
      let confirmed = false;
      let reason = "";
      if (res.status === 200) {
        if (path === "/.git/HEAD" && /^ref:\s+refs\/heads\//m.test(body)) {
          confirmed = true;
          reason = "Exposed Git HEAD reference";
        } else if (path === "/.env" && /^[A-Z0-9_]{3,}=.+$/m.test(body) && !ct.includes("text/html")) {
          confirmed = true;
          reason = "Exposed environment key=value file";
        } else if ((path.includes("swagger") || path.includes("openapi")) && (/"openapi"|"swagger"/i.test(body)) && !ct.includes("text/html")) {
          confirmed = true;
          reason = "Public OpenAPI/Swagger specification";
        } else if (path === "/graphql" && ct.includes("json")) {
          confirmed = true;
          reason = "GraphQL endpoint responded with JSON";
        } else if (path === "/.DS_Store" && body.includes("Bud1")) {
          confirmed = true;
          reason = "Exposed macOS .DS_Store metadata";
        } else if (path.endsWith(".zip") && (ct.includes("zip") || ct.includes("octet-stream"))) {
          confirmed = true;
          reason = "Downloadable archive file";
        }
      }
      if (confirmed) {
        hits.push({ path, status: res.status, confirmed, reason, snippet: body.slice(0, 300) });
      }
    }

    return {
      ok: true,
      httpStatus: 200,
      label: `Exposed paths ${host} → checked ${checked.length}, ${hits.length} confirmed`,
      summary: hits.length ? `Confirmed: ${hits.map((h) => `${h.path} (${h.status})`).join(", ")}` : `Checked ${checked.length} paths — none exposed`,
      request: paths.map((p) => `GET https://${host}${p}`).join("\n"),
      responseExcerpt: checked.map((c) => `${c.path} → ${c.status ?? c.error}`).join("\n"),
      detail: `Checked ${checked.length} paths on ${host}; ${hits.length} confirmed signature hits.`,
      data: { host, checked, hits },
    };
  }

  if (toolName === "check_security_posture") {
    const url = normalizeUrl(String(rawArgs.url ?? ""));
    const fetched = await scopedFetch(url, program, tracker, {
      headers: { Origin: "https://example.com" },
      maxBytes: 40_000,
    });
    if (!fetched.ok) {
      return {
        ok: false,
        blocked: fetched.blocked,
        label: `Security posture ${url}`,
        summary: fetched.error,
        request: `GET ${url} (Origin: https://example.com)`,
        detail: fetched.error,
        data: { url, error: fetched.error },
      };
    }
    tracker.headerChecks += 1;
    tracker.corsChecks += 1;
    const { res } = fetched;
    const h = res.headers;

    const requiredHeaders = [
      "content-security-policy",
      "strict-transport-security",
      "x-frame-options",
      "x-content-type-options",
      "referrer-policy",
      "permissions-policy",
    ];
    const presentHeaders: Record<string, string> = {};
    const missingHeaders: string[] = [];
    for (const key of requiredHeaders) {
      if (h[key]) presentHeaders[key] = h[key];
      else missingHeaders.push(key);
    }

    const acao = h["access-control-allow-origin"] ?? null;
    const acac = h["access-control-allow-credentials"] ?? null;
    const corsReflectsArbitraryOrigin = acao === "https://example.com";
    const corsWildcardWithCreds = acao === "*" && acac?.toLowerCase() === "true";

    const cookieIssues: Array<{ cookie: string; missing: string[] }> = [];
    for (const rawCookie of res.setCookies) {
      const name = rawCookie.split("=")[0]?.trim() || "cookie";
      const lower = rawCookie.toLowerCase();
      const missing: string[] = [];
      if (!lower.includes("httponly")) missing.push("HttpOnly");
      if (!lower.includes("secure")) missing.push("Secure");
      if (!lower.includes("samesite")) missing.push("SameSite");
      if (missing.length) cookieIssues.push({ cookie: name, missing });
    }

    const notes: string[] = [];
    if (missingHeaders.length) notes.push(`Missing headers: ${missingHeaders.join(", ")}`);
    if (corsReflectsArbitraryOrigin) notes.push(`CORS reflects arbitrary Origin (ACAC=${acac ?? "unset"})`);
    if (corsWildcardWithCreds) notes.push("CORS wildcard with credentials");
    if (cookieIssues.length) notes.push(`${cookieIssues.length} cookie(s) missing flags`);

    return {
      ok: true,
      httpStatus: res.status,
      label: `Posture & CORS ${url} → ${res.status}, ${missingHeaders.length} missing header${missingHeaders.length === 1 ? "" : "s"}`,
      summary: notes.join(" · ") || "All core headers, CORS, and cookie flags look solid",
      request: `GET ${url}\nOrigin: https://example.com`,
      responseExcerpt: [
        `HTTP ${res.status}`,
        `Missing headers: ${missingHeaders.join(", ") || "none"}`,
        `ACAO: ${acao ?? "(none)"} | ACAC: ${acac ?? "(none)"}`,
        `Cookies inspected: ${res.setCookies.length} (${cookieIssues.length} with missing flags)`,
      ].join("\n"),
      detail: notes.join("; ") || "No posture issues detected.",
      data: {
        url: res.url,
        status: res.status,
        presentHeaders,
        missingHeaders,
        cors: { acao, acac, corsReflectsArbitraryOrigin, corsWildcardWithCreds },
        cookiesInspected: res.setCookies.length,
        cookieIssues,
      },
    };
  }

  if (toolName === "check_open_redirect") {
    const baseUrl = normalizeUrl(String(rawArgs.url ?? ""));
    const defaultParams = ["next", "redirect", "returnTo", "url", "continue"];
    const params = Array.isArray(rawArgs.params)
      ? rawArgs.params.map((p) => String(p).trim()).filter(Boolean).slice(0, 5)
      : defaultParams;
    const canary = "https://example.com";
    const tested: Array<{ param: string; status?: number; location?: string; externalRedirect: boolean; error?: string }> = [];

    for (const param of params) {
      let targetUrl: string;
      try {
        const parsed = new URL(baseUrl);
        parsed.searchParams.set(param, canary);
        targetUrl = parsed.toString();
      } catch {
        continue;
      }
      const fetched = await scopedFetch(targetUrl, program, tracker, { followRedirects: false, maxBytes: 12_000 });
      tracker.redirectChecks += 1;
      if (!fetched.ok) {
        if (fetched.blocked) {
          return {
            ok: false,
            blocked: true,
            label: `Open redirect ${baseUrl}`,
            summary: fetched.error,
            detail: fetched.error,
            data: { url: baseUrl, blocked: true, error: fetched.error },
          };
        }
        tested.push({ param, externalRedirect: false, error: fetched.error });
        continue;
      }
      const { res } = fetched;
      const location = res.headers["location"];
      const is3xx = res.status >= 300 && res.status < 400;
      const externalRedirect = Boolean(is3xx && location && /^https?:\/\/example\.com(?:\/|$)/i.test(location));
      tested.push({ param, status: res.status, location, externalRedirect });
    }

    const hits = tested.filter((t) => t.externalRedirect);
    return {
      ok: true,
      httpStatus: 200,
      label: `Open redirect ${baseUrl} → tested ${tested.length} param${tested.length === 1 ? "" : "s"}, ${hits.length} hit${hits.length === 1 ? "" : "s"}`,
      summary: hits.length ? `External redirect reflected via: ${hits.map((h) => h.param).join(", ")}` : `Tested ${tested.length} redirect params — none reflected`,
      request: tested.map((t) => `GET ${baseUrl}?${t.param}=${canary}`).join("\n"),
      responseExcerpt: tested.map((t) => `?${t.param} → ${t.status ?? t.error}${t.location ? ` Location: ${t.location}` : ""}`).join("\n"),
      detail: hits.length ? `Confirmed open redirect on ${hits.map((h) => h.param).join(", ")}` : "No open redirect reflected.",
      data: { url: baseUrl, tested, hits },
    };
  }

  if (toolName === "discover_api_docs") {
    const host = normalizeHost(String(rawArgs.host ?? ""));
    const docPaths = [
      "/openapi.json",
      "/swagger.json",
      "/v1/openapi.json",
      "/api/openapi.json",
      "/api-docs",
      "/swagger-ui.html",
      "/graphql",
      "/api/v1",
    ];
    const discovered: Array<{ path: string; status?: number; contentType?: string; endpoints?: string[]; error?: string }> = [];
    const allEndpoints = new Set<string>();
    for (const path of docPaths) {
      const url = `https://${host}${path}`;
      const fetched = await scopedFetch(url, program, tracker, { maxBytes: 120_000, followRedirects: false });
      tracker.exposedPathsChecked += 1;
      if (!fetched.ok) {
        if (fetched.blocked) {
          return {
            ok: false,
            blocked: true,
            label: `API docs ${host}`,
            summary: fetched.error,
            detail: fetched.error,
            data: { host, blocked: true, error: fetched.error },
          };
        }
        discovered.push({ path, error: fetched.error });
        continue;
      }
      const { res } = fetched;
      const ct = (res.headers["content-type"] ?? "").split(";")[0];
      const eps: string[] = [];
      if (res.status === 200 && ct.includes("json")) {
        try {
          const doc = JSON.parse(res.body) as { paths?: Record<string, unknown> };
          if (doc.paths && typeof doc.paths === "object") {
            for (const p of Object.keys(doc.paths).slice(0, 40)) {
              eps.push(p);
              allEndpoints.add(p);
            }
          }
        } catch {
          // Non-JSON or truncated.
        }
      }
      discovered.push({ path, status: res.status, contentType: ct, endpoints: eps.length ? eps : undefined });
    }
    tracker.endpointsExtracted += allEndpoints.size;
    const readable = discovered.filter((d) => d.status && d.status < 400);
    return {
      ok: true,
      httpStatus: 200,
      label: `API docs ${host} → ${readable.length}/${docPaths.length} reachable, ${allEndpoints.size} spec paths`,
      summary: readable.length
        ? readable.map((r) => `${r.path} (${r.status})`).join(", ")
        : `Checked ${docPaths.length} API doc paths — none publicly exposed`,
      request: docPaths.map((p) => `GET https://${host}${p}`).join("\n"),
      responseExcerpt: discovered.map((d) => `${d.path} → ${d.status ?? d.error}${d.endpoints?.length ? ` (${d.endpoints.length} paths)` : ""}`).join("\n"),
      detail: `Checked ${docPaths.length} API documentation paths on ${host}.`,
      data: { host, discovered, endpoints: [...allEndpoints].slice(0, 40) },
    };
  }

  if (toolName === "inspect_auth_flows") {
    const host = normalizeHost(String(rawArgs.host ?? ""));
    const authPaths = [
      "/login",
      "/signin",
      "/signup",
      "/forgot-password",
      "/.well-known/oauth-authorization-server",
    ];
    const results: Array<{ path: string; status?: number; location?: string; hasCsrf?: boolean; cookies?: number; missingCookieFlags?: string[]; error?: string }> = [];
    for (const path of authPaths) {
      const url = `https://${host}${path}`;
      const fetched = await scopedFetch(url, program, tracker, { maxBytes: 80_000, followRedirects: false });
      tracker.headerChecks += 1;
      if (!fetched.ok) {
        if (fetched.blocked) {
          return {
            ok: false,
            blocked: true,
            label: `Auth flows ${host}`,
            summary: fetched.error,
            detail: fetched.error,
            data: { host, blocked: true, error: fetched.error },
          };
        }
        results.push({ path, error: fetched.error });
        continue;
      }
      const { res } = fetched;
      const hasCsrf = /csrf|_token|authenticity_token/i.test(res.body);
      const missingFlags: string[] = [];
      for (const c of res.setCookies) {
        const lower = c.toLowerCase();
        if (!lower.includes("httponly")) missingFlags.push("HttpOnly");
        if (!lower.includes("secure")) missingFlags.push("Secure");
        if (!lower.includes("samesite")) missingFlags.push("SameSite");
      }
      results.push({
        path,
        status: res.status,
        location: res.headers["location"],
        hasCsrf,
        cookies: res.setCookies.length,
        missingCookieFlags: [...new Set(missingFlags)],
      });
    }
    const found = results.filter((r) => r.status && r.status < 400);
    return {
      ok: true,
      httpStatus: 200,
      label: `Auth flows ${host} → ${found.length}/${authPaths.length} active endpoints`,
      summary: results.map((r) => `${r.path} → ${r.status ?? "err"}`).join(" · "),
      request: authPaths.map((p) => `GET https://${host}${p}`).join("\n"),
      responseExcerpt: results
        .map((r) => `${r.path}: HTTP ${r.status ?? "ERR"}${r.location ? ` -> ${r.location}` : ""}${r.cookies ? ` (cookies:${r.cookies})` : ""}`)
        .join("\n"),
      detail: `Inspected ${authPaths.length} auth paths on ${host}.`,
      data: { host, results },
    };
  }

  if (toolName === "discover_js_params") {
    const url = normalizeUrl(String(rawArgs.url ?? ""));
    const fetched = await scopedFetch(url, program, tracker, { maxBytes: 260_000 });
    if (!fetched.ok) {
      return {
        ok: false,
        blocked: fetched.blocked,
        label: `Deep JS params ${url}`,
        summary: fetched.error,
        request: `GET ${url}`,
        detail: fetched.error,
        data: { url, error: fetched.error },
      };
    }
    const { res } = fetched;
    const scriptUrls = new Set<string>();
    for (const match of res.body.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)) {
      try {
        const resolved = new URL(match[1], res.url).toString();
        if (evaluateScope(resolved, program).allowed) scriptUrls.add(resolved);
      } catch {
        // Ignore invalid URL.
      }
      if (scriptUrls.size >= 8) break;
    }

    const endpointSet = new Set<string>();
    const paramSet = new Set<string>();
    const scanText = (text: string) => {
      for (const m of text.matchAll(/["'`](\/(?:api|v[1-4]|graphql|auth|oauth|admin|internal|webhook|account|billing|files|dashboard|jobs|careers|users)[a-zA-Z0-9_\-/:.?=&]*)["'`]/g)) {
        const ep = m[1];
        if (ep.length > 3 && ep.length < 110 && !/\.(png|jpg|jpeg|svg|css|woff2?|ico|gif)$/i.test(ep)) endpointSet.add(ep);
      }
      for (const m of text.matchAll(/[?&]([a-zA-Z][a-zA-Z0-9_]{1,28})=/g)) {
        paramSet.add(m[1]);
      }
    };
    scanText(res.body);
    let bundles = 0;
    for (const sUrl of scriptUrls) {
      const jsRes = await scopedFetch(sUrl, program, tracker, { maxBytes: 200_000 });
      if (jsRes.ok && jsRes.res.status < 400) {
        bundles += 1;
        tracker.jsBundlesScanned += 1;
        scanText(jsRes.res.body);
      }
    }
    const endpoints = [...endpointSet].sort().slice(0, 50);
    const params = [...paramSet].sort().slice(0, 40);
    tracker.endpointsExtracted += endpoints.length;
    return {
      ok: true,
      httpStatus: res.status,
      label: `Deep JS params ${url} → ${bundles} bundles, ${endpoints.length} endpoints, ${params.length} params`,
      summary: `${endpoints.length} routes & ${params.length} query params from ${bundles} same-scope JS bundles`,
      request: `GET ${url} (+ ${bundles} JS bundles)`,
      responseExcerpt: [
        endpoints.length ? `Endpoints:\n${endpoints.slice(0, 20).join("\n")}` : "Endpoints: (none)",
        params.length ? `\nParams: ${params.join(", ")}` : "",
      ].join(""),
      detail: `Extracted ${endpoints.length} endpoints and ${params.length} params.`,
      data: { url: res.url, bundlesScanned: bundles, endpoints, params },
    };
  }

  return {
    ok: false,
    label: `Unknown tool ${toolName}`,
    summary: `Unknown tool: ${toolName}`,
    detail: `Unknown tool: ${toolName}`,
    data: { error: `Unknown tool: ${toolName}` },
  };
}


export function mergeCoverage(prev: CoverageSummary | undefined, delta: CoverageSummary): CoverageSummary {
  if (!prev) return delta;
  const hostsCovered = [...new Set([...prev.hostsCovered, ...delta.hostsCovered])];
  const merged: CoverageSummary = {
    hostsCovered,
    httpRequests: prev.httpRequests + delta.httpRequests,
    subdomainsFound: Math.max(prev.subdomainsFound, delta.subdomainsFound),
    dnsRecords: Math.max(prev.dnsRecords, delta.dnsRecords),
    jsBundlesScanned: prev.jsBundlesScanned + delta.jsBundlesScanned,
    endpointsExtracted: prev.endpointsExtracted + delta.endpointsExtracted,
    exposedPathsChecked: prev.exposedPathsChecked + delta.exposedPathsChecked,
    headerChecks: prev.headerChecks + delta.headerChecks,
    corsChecks: prev.corsChecks + delta.corsChecks,
    redirectChecks: prev.redirectChecks + delta.redirectChecks,
    blockedOutOfScope: prev.blockedOutOfScope + delta.blockedOutOfScope,
    durationMs: prev.durationMs + delta.durationMs,
    checks: [],
  };
  merged.checks = [
    { name: "HTTP requests", count: merged.httpRequests, status: merged.httpRequests > 0 ? "done" : "skipped" },
    { name: "DNS records", count: merged.dnsRecords, status: merged.dnsRecords > 0 ? "done" : "skipped" },
    { name: "Subdomain candidates (crt.sh)", count: merged.subdomainsFound, status: merged.subdomainsFound > 0 ? "done" : "skipped", note: "Candidates only — not probed unless confirmed" },
    { name: "JS bundles & endpoints", count: merged.endpointsExtracted, status: merged.jsBundlesScanned > 0 || merged.endpointsExtracted > 0 ? "done" : "skipped", note: `${merged.jsBundlesScanned} bundles scanned` },
    { name: "Exposed & API doc probes", count: merged.exposedPathsChecked, status: merged.exposedPathsChecked > 0 ? "done" : "skipped" },
    { name: "Headers, cookies & auth", count: merged.headerChecks, status: merged.headerChecks > 0 ? "done" : "skipped" },
    { name: "CORS checks", count: merged.corsChecks, status: merged.corsChecks > 0 ? "done" : "skipped" },
    { name: "Open-redirect checks", count: merged.redirectChecks, status: merged.redirectChecks > 0 ? "done" : "skipped" },
    ...(merged.blockedOutOfScope > 0
      ? [{ name: "Out-of-scope blocked", count: merged.blockedOutOfScope, status: "warn" as const }]
      : []),
  ];
  return merged;
}
