import { detectPlatform, domainFromInput, makeRecord, scopeFromLists, submitUrlFor } from "../program";
import { PLATFORM_HOSTS, safeFetch } from "../safe-fetch";
import { extractHosts, parseScopeLines } from "../scope";
import type { LookupResult, PlatformId } from "../types";
import { enrichTargetWithTreg } from "./treg";

function hostsFromText(text: string): string[] {
  const matches = text.match(/(?:\*\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+/gi) ?? [];
  return [...new Set(matches.map((item) => item.toLowerCase()))].slice(0, 40);
}

function titleFromHtml(html: string, fallback: string): string {
  const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  return match?.[1]?.replace(/\s+/g, " ").trim() || fallback;
}

async function lookupHackerOne(handle: string, token?: string): Promise<LookupResult> {
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (token?.includes(":")) {
    headers.Authorization = `Basic ${Buffer.from(token).toString("base64")}`;
  }
  try {
    const gql = await safeFetch("https://hackerone.com/graphql", {
      method: "POST",
      allowHosts: ["hackerone.com"],
      headers,
      body: JSON.stringify({
        query: `{ team(handle: ${JSON.stringify(handle)}) { handle name policy offers_bounties state structured_scopes(first: 100, archived: false) { nodes { asset_type asset_identifier eligible_for_submission eligible_for_bounty } } } }`,
      }),
    });
    if (gql.status >= 400) {
      return {
        ok: false,
        error: "HackerOne did not return that program.",
        fallback: "Paste the in-scope hosts yourself, or add a HackerOne API token as username:token.",
      };
    }
    const payload = JSON.parse(gql.body) as {
      data?: {
        team?: {
          handle: string;
          name: string;
          policy?: string;
          state?: string;
          structured_scopes?: {
            nodes?: Array<{ asset_identifier?: string; eligible_for_submission?: boolean }>;
          };
        };
      };
    };
    const team = payload.data?.team;
    if (!team) {
      return {
        ok: false,
        error: "No public HackerOne program with that handle.",
        fallback: "Private programs need a token, or add the program by hand.",
      };
    }
    const nodes = team.structured_scopes?.nodes ?? [];
    const inScope = nodes.filter((node) => node.eligible_for_submission && node.asset_identifier).map((node) => node.asset_identifier!) ;
    const outScope = nodes.filter((node) => node.eligible_for_submission === false && node.asset_identifier).map((node) => node.asset_identifier!);
    const scope = scopeFromLists(team.name, inScope, outScope);
    return {
      ok: true,
      scope,
      program: makeRecord({
        name: team.name,
        platform: "hackerone",
        handle: team.handle,
        url: `https://hackerone.com/${team.handle}`,
        submitUrl: submitUrlFor("hackerone", team.handle),
        rules: team.policy?.slice(0, 4000),
        reputation: {
          source: "live",
          note: team.state === "public_mode" ? "Public HackerOne program." : "Program state loaded from HackerOne.",
        },
      }),
    };
  } catch {
    return { ok: false, error: "Could not reach HackerOne.", fallback: "Add the program by hand." };
  }
}

async function lookupYesWeHack(handle: string): Promise<LookupResult> {
  try {
    const response = await safeFetch(`https://api.yeswehack.com/programs/${encodeURIComponent(handle)}`, {
      allowHosts: ["yeswehack.com"],
      headers: { Accept: "application/json" },
    });
    if (response.status >= 400) {
      return { ok: false, error: "YesWeHack did not return that program.", fallback: "Add the program by hand." };
    }
    const data = JSON.parse(response.body) as {
      title?: string;
      slug?: string;
      rules?: string;
      scopes?: Array<{ scope?: string }>;
      out_of_scope?: string[];
      bounty_reward_min?: number;
      bounty_reward_max?: number;
      stats?: { average_first_time_response?: number; average_reward?: number; total_reports?: number };
    };
    const name = data.title || handle;
    const inScope = (data.scopes ?? []).map((item) => item.scope).filter((item): item is string => Boolean(item));
    return {
      ok: true,
      scope: scopeFromLists(name, inScope, data.out_of_scope ?? []),
      program: makeRecord({
        name,
        platform: "yeswehack",
        handle: data.slug || handle,
        url: `https://yeswehack.com/programs/${data.slug || handle}`,
        submitUrl: submitUrlFor("yeswehack", data.slug || handle),
        rules: data.rules?.slice(0, 4000),
        bounty: {
          min: data.bounty_reward_min,
          max: data.bounty_reward_max,
          currency: "EUR",
        },
        reputation: {
          source: "live",
          responseHours: data.stats?.average_first_time_response,
          averageBounty: data.stats?.average_reward,
          reports: data.stats?.total_reports,
          note: "Live YesWeHack program stats.",
        },
      }),
    };
  } catch {
    return { ok: false, error: "Could not reach YesWeHack.", fallback: "Add the program by hand." };
  }
}

async function lookupIntigriti(handle: string, token?: string): Promise<LookupResult> {
  try {
    const list = await safeFetch("https://app.intigriti.com/api/core/public/programs", {
      allowHosts: ["intigriti.com"],
      headers: { Accept: "application/json" },
    });
    const items = JSON.parse(list.body) as Array<{
      handle?: string;
      companyHandle?: string;
      name?: string;
      description?: string;
      minBounty?: { value?: number; currency?: string };
      maxBounty?: { value?: number; currency?: string };
    }>;
    const match = items.find(
      (item) => item.handle === handle || item.companyHandle === handle || item.name?.toLowerCase().includes(handle.toLowerCase()),
    );
    if (!match) {
      return { ok: false, error: "No public Intigriti program matched that handle.", fallback: "Add the program by hand." };
    }
    let inScope: string[] = [];
    if (token) {
      try {
        const detail = await safeFetch(
          `https://app.intigriti.com/api/core/researcher/programs/${match.companyHandle}/${match.handle}`,
          {
            allowHosts: ["intigriti.com"],
            headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
          },
        );
        if (detail.status < 400) {
          inScope = hostsFromText(detail.body);
        }
      } catch {
        // Token stayed local to this request; fall through to manual scope.
      }
    }
    return {
      ok: true,
      scope: scopeFromLists(match.name || handle, inScope, []),
      program: makeRecord({
        name: match.name || handle,
        platform: "intigriti",
        handle: match.handle || handle,
        url: `https://app.intigriti.com/programs/${match.companyHandle}/${match.handle}`,
        submitUrl: submitUrlFor("intigriti", `${match.companyHandle}/${match.handle}`),
        rules: match.description?.slice(0, 4000),
        bounty: {
          min: match.minBounty?.value,
          max: match.maxBounty?.value,
          currency: match.maxBounty?.currency || "EUR",
        },
        reputation: { source: "live", note: "Public Intigriti program listing." },
        fallback: inScope.length
          ? undefined
          : "Intigriti scope details need a researcher token or a manual paste. Name and bounty were filled from the public list.",
      }),
      fallback: inScope.length ? undefined : "Paste the in-scope hosts from the Intigriti program page.",
    };
  } catch {
    return { ok: false, error: "Could not reach Intigriti.", fallback: "Add the program by hand." };
  }
}

async function lookupHtmlProgram(platform: PlatformId, url: string, handle?: string): Promise<LookupResult> {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    const response = await safeFetch(url, { allowHosts: PLATFORM_HOSTS });
    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        error: `${platform} blocked the public lookup.`,
        fallback: "Paste a token if you have one, or add the program by hand.",
        program: makeRecord({
          name: handle || host,
          platform,
          handle,
          url,
          submitUrl: submitUrlFor(platform, handle, url),
          reputation: { source: "unknown", note: "Public page was not readable." },
        }),
      };
    }
    const name = titleFromHtml(response.body, handle || host);
    const hosts = hostsFromText(response.body).filter((item) => !PLATFORM_HOSTS.some((blocked) => item.endsWith(blocked)));
    return {
      ok: true,
      scope: scopeFromLists(name, hosts.slice(0, 20), []),
      program: makeRecord({
        name,
        platform,
        handle,
        url,
        submitUrl: submitUrlFor(platform, handle, url),
        reputation: { source: hosts.length ? "live" : "unknown", note: "Parsed from the public program page. Review the scope before scanning." },
        fallback: hosts.length ? "Review the extracted hosts. Public pages are noisy." : "Could not read scope from the page. Paste hosts by hand.",
      }),
      fallback: hosts.length ? "Review the extracted hosts before you scan." : "Paste the in-scope hosts from the program page.",
    };
  } catch {
    return {
      ok: false,
      error: "Could not read that program page.",
      fallback: "Add the program by hand.",
    };
  }
}

export function parseSecurityTxt(body: string): { contacts: string[]; policy?: string; canonical?: string } {
  const contacts: string[] = [];
  let policy: string | undefined;
  let canonical: string | undefined;
  for (const line of body.split(/\r?\n/)) {
    const [rawKey, ...rest] = line.split(":");
    const key = rawKey?.trim().toLowerCase();
    const value = rest.join(":").trim();
    if (!key || !value || key.startsWith("#")) continue;
    if (key === "contact") contacts.push(value);
    if (key === "policy") policy = value;
    if (key === "canonical") canonical = value;
  }
  return { contacts, policy, canonical };
}

export async function lookupSecurityTxt(domain: string): Promise<LookupResult> {
  const { derivePassiveScope } = await import("./passive");
  return derivePassiveScope(domain);
}

function apexForRecon(input: { url?: string; domain?: string }, result: LookupResult): string | null {
  if (input.domain) return domainFromInput(input.domain);
  const raw = input.url?.trim() ?? "";
  const detected = raw ? detectPlatform(raw) : null;
  if (!detected) return domainFromInput(raw);

  const hosts = parseScopeLines(result.scope?.inScope ?? "").flatMap((line) => extractHosts(line));
  const usable = hosts.find(
    (host) => !PLATFORM_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`)) && !host.endsWith(".lab"),
  );
  return usable ?? null;
}

async function withTregEnrichment(
  result: LookupResult,
  input: { url?: string; domain?: string; tregKey?: string },
): Promise<LookupResult> {
  const key = input.tregKey?.trim() ?? "";
  if (!key || !result.ok || !result.scope || result.scope.isPracticeLab) return result;

  const apex = apexForRecon(input, result);
  if (!apex || apex.endsWith(".lab")) {
    return {
      ...result,
      passiveNotes: [...(result.passiveNotes ?? []), "Treg is ready, but this program has no target domain to enrich yet."],
    };
  }

  try {
    const enrichment = await enrichTargetWithTreg(key, apex);
    const existing = new Set(parseScopeLines(result.scope.inScope).flatMap((line) => extractHosts(line)));
    const derived =
      result.program?.platform === "vdp" || result.program?.platform === "manual" || existing.size === 0;
    const added = enrichment.hosts.filter((host) => !existing.has(host));
    const nextScope =
      derived && added.length
        ? {
            ...result.scope,
            inScope: [...parseScopeLines(result.scope.inScope), ...added.flatMap((host) => [host, `https://${host}`])].join("\n"),
          }
        : result.scope;

    return {
      ...result,
      scope: nextScope,
      discoveredHosts: [...new Set([...(result.discoveredHosts ?? []), ...enrichment.hosts])],
      passiveNotes: [...(result.passiveNotes ?? []), ...enrichment.notes],
    };
  } catch {
    return {
      ...result,
      passiveNotes: [...(result.passiveNotes ?? []), "Treg recon failed. Built-in passive sources still ran."],
    };
  }
}

export async function lookupProgram(input: {
  url?: string;
  domain?: string;
  token?: string;
  tregKey?: string;
}): Promise<LookupResult> {
  let result: LookupResult;
  if (input.domain) result = await lookupSecurityTxt(input.domain);
  else {
    const raw = input.url?.trim() ?? "";
    if (!raw) return { ok: false, error: "Paste a program URL or a domain." };

    const detected = detectPlatform(raw);
    if (!detected) {
      const domain = domainFromInput(raw);
      result = domain
        ? await lookupSecurityTxt(domain)
        : { ok: false, error: "Could not tell which platform that URL belongs to.", fallback: "Open Advanced to add a program by hand." };
    } else if (detected.platform === "hackerone" && detected.handle) {
      result = await lookupHackerOne(detected.handle, input.token);
    } else if (detected.platform === "yeswehack" && detected.handle) {
      result = await lookupYesWeHack(detected.handle);
    } else if (detected.platform === "intigriti" && detected.handle) {
      result = await lookupIntigriti(detected.handle, input.token);
    } else {
      result = await lookupHtmlProgram(detected.platform, detected.url, detected.handle);
    }
  }

  return withTregEnrichment(result, input);
}
