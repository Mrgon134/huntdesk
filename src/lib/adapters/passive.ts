import { domainFromInput, makeRecord, scopeFromLists } from "../program";
import { OSINT_HOSTS, safeFetch } from "../safe-fetch";
import type { LookupResult } from "../types";
import { parseSecurityTxt } from "./lookup";

const MAX_HOSTS = 24;

function belongsToApex(host: string, apex: string): boolean {
  const value = host.toLowerCase().replace(/\.$/, "");
  return value === apex || value.endsWith(`.${apex}`);
}

async function readSecurityTxt(apex: string): Promise<{ body: string; url: string } | null> {
  for (const url of [`https://${apex}/.well-known/security.txt`, `https://${apex}/security.txt`]) {
    try {
      const response = await safeFetch(url, { timeoutMs: 6000 });
      if (response.status < 400 && /contact:/i.test(response.body)) {
        return { body: response.body, url };
      }
    } catch {
      // Try the next well-known path.
    }
  }
  return null;
}

async function dnsNames(apex: string): Promise<string[]> {
  const names = new Set<string>([apex, `www.${apex}`]);
  for (const type of ["A", "AAAA", "CNAME", "MX", "NS"]) {
    try {
      const response = await safeFetch(`https://dns.google/resolve?name=${encodeURIComponent(apex)}&type=${type}`, {
        allowHosts: OSINT_HOSTS,
        timeoutMs: 5000,
      });
      const payload = JSON.parse(response.body) as { Answer?: Array<{ data?: string }> };
      for (const answer of payload.Answer ?? []) {
        const data = answer.data?.replace(/\.$/, "").toLowerCase();
        if (data && belongsToApex(data, apex) && !data.includes(" ")) names.add(data);
      }
    } catch {
      // Public DNS is best-effort.
    }
  }
  return [...names];
}

async function hackertargetHosts(apex: string): Promise<string[]> {
  try {
    const response = await safeFetch(`https://api.hackertarget.com/hostsearch/?q=${encodeURIComponent(apex)}`, {
      allowHosts: OSINT_HOSTS,
      timeoutMs: 8000,
    });
    if (response.status >= 400 || /error|api count/i.test(response.body)) return [];
    return response.body
      .split(/\r?\n/)
      .map((line) => line.split(",")[0]?.trim().toLowerCase())
      .filter((host): host is string => Boolean(host) && belongsToApex(host, apex));
  } catch {
    return [];
  }
}

async function crtshHosts(apex: string): Promise<string[]> {
  try {
    const response = await safeFetch(`https://crt.sh/?q=${encodeURIComponent(`%.${apex}`)}&output=json`, {
      allowHosts: OSINT_HOSTS,
      timeoutMs: 7000,
      maxBytes: 800_000,
    });
    if (response.status >= 400) return [];
    const rows = JSON.parse(response.body) as Array<{ name_value?: string }>;
    const hosts = new Set<string>();
    for (const row of rows.slice(0, 400)) {
      for (const name of (row.name_value ?? "").split(/\s+/)) {
        const host = name.replace(/^\*\./, "").toLowerCase();
        if (belongsToApex(host, apex)) hosts.add(host);
      }
    }
    return [...hosts];
  } catch {
    return [];
  }
}

export async function derivePassiveScope(raw: string): Promise<LookupResult> {
  const apex = domainFromInput(raw);
  if (!apex) return { ok: false, error: "Enter a domain such as example.com." };

  const notes: string[] = [];
  const hosts = new Set<string>([apex]);

  const security = await readSecurityTxt(apex);
  if (security) notes.push("Read security.txt.");
  else notes.push("No security.txt found. Scope still starts from the domain you entered.");

  const [dns, ht, ct] = await Promise.all([dnsNames(apex), hackertargetHosts(apex), crtshHosts(apex)]);
  for (const host of [...dns, ...ht, ...ct]) hosts.add(host);
  if (dns.length) notes.push(`Public DNS returned ${dns.length} names.`);
  if (ht.length) notes.push(`Passive host search returned ${ht.length} names.`);
  if (ct.length) notes.push(`Certificate transparency returned ${ct.length} names.`);
  else notes.push("Certificate transparency was unavailable; continued with DNS and host search.");

  const discovered = [...hosts].filter((host) => belongsToApex(host, apex)).slice(0, MAX_HOSTS);
  const parsed = security ? parseSecurityTxt(security.body) : null;

  return {
    ok: true,
    discoveredHosts: discovered,
    passiveNotes: notes,
    scope: scopeFromLists(
      security ? `${apex} VDP` : apex,
      discovered.flatMap((host) => [host, `https://${host}`]),
      [],
    ),
    program: makeRecord({
      name: security ? `${apex} VDP` : apex,
      platform: security ? "vdp" : "manual",
      handle: apex,
      url: parsed?.policy || `https://${apex}`,
      submitUrl: parsed?.contacts[0],
      rules: security?.body.slice(0, 4000),
      reputation: {
        source: "live",
        note: "Scope was derived from passive discovery. Confirm you own this target or have permission before the active scan.",
      },
    }),
    fallback: "Review the derived hosts. Edit scope only in Advanced if something looks wrong.",
  };
}
