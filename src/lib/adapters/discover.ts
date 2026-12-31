import { PLATFORM_HOSTS, OSINT_HOSTS, safeFetch } from "../safe-fetch";
import type { DiscoverResult, FreshProgram, PlatformId } from "../types";

function daysSince(value?: string | number): number | undefined {
  if (value == null || value === "") return undefined;
  const time = typeof value === "number" ? (value < 10_000_000_000 ? value * 1000 : value) : Date.parse(value);
  if (!Number.isFinite(time)) return undefined;
  return Math.max(0, Math.round((Date.now() - time) / 86_400_000));
}

function scoreProgram(program: Omit<FreshProgram, "score" | "id">): number {
  const freshness = program.freshnessDays == null ? 40 : Math.max(0, 90 - program.freshnessDays);
  const bounty = Math.min(40, Math.round((program.bountyMax ?? 0) / 250));
  const response = program.responseHours == null ? 8 : Math.max(0, 20 - Math.min(20, program.responseHours / 6));
  return Math.round(freshness + bounty + response);
}

function finish(partial: Omit<FreshProgram, "score" | "id"> & { id?: string }): FreshProgram {
  const freshnessDays = partial.freshnessDays ?? daysSince(partial.updatedAt || partial.launchedAt);
  const next = { ...partial, freshnessDays };
  return {
    ...next,
    id: partial.id ?? `${partial.platform}:${partial.handle || partial.url}`,
    score: scoreProgram(next),
  };
}

async function discoverHackerOne(): Promise<FreshProgram[]> {
  const response = await safeFetch("https://hackerone.com/graphql", {
    method: "POST",
    allowHosts: PLATFORM_HOSTS,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      query:
        "{ teams(first: 20, secure_order_by: {launched_at: {_direction: DESC}}) { nodes { handle name launched_at offers_bounties submission_state currency } } }",
    }),
  });
  const payload = JSON.parse(response.body) as {
    data?: { teams?: { nodes?: Array<{ handle?: string; name?: string; launched_at?: string; offers_bounties?: boolean; currency?: string }> } };
  };
  return (payload.data?.teams?.nodes ?? [])
    .filter((node) => node.handle && node.name)
    .map((node) =>
      finish({
        name: node.name!,
        platform: "hackerone",
        handle: node.handle,
        url: `https://hackerone.com/${node.handle}`,
        launchedAt: node.launched_at,
        currency: node.currency?.toUpperCase() || "USD",
        source: "HackerOne public directory",
      }),
    );
}

async function discoverYesWeHack(): Promise<FreshProgram[]> {
  const response = await safeFetch("https://api.yeswehack.com/programs?page=1", {
    allowHosts: ["yeswehack.com"],
    headers: { Accept: "application/json" },
  });
  const payload = JSON.parse(response.body) as {
    items?: Array<{
      title?: string;
      slug?: string;
      bounty_reward_min?: number;
      bounty_reward_max?: number;
      average_first_response_time?: number;
      last_update_at?: string;
      public?: boolean;
      disabled?: boolean;
    }>;
  };
  return (payload.items ?? [])
    .filter((item) => item.slug && item.title && item.public !== false && !item.disabled)
    .map((item) =>
      finish({
        name: item.title!,
        platform: "yeswehack",
        handle: item.slug,
        url: `https://yeswehack.com/programs/${item.slug}`,
        bountyMin: item.bounty_reward_min,
        bountyMax: item.bounty_reward_max,
        currency: "EUR",
        responseHours: item.average_first_response_time,
        updatedAt: item.last_update_at,
        source: "YesWeHack public programs",
      }),
    );
}

async function discoverIntigriti(): Promise<FreshProgram[]> {
  const response = await safeFetch("https://app.intigriti.com/api/core/public/programs", {
    allowHosts: ["intigriti.com"],
    headers: { Accept: "application/json" },
    maxBytes: 800_000,
  });
  const items = JSON.parse(response.body) as Array<{
    handle?: string;
    companyHandle?: string;
    name?: string;
    minBounty?: { value?: number; currency?: string };
    maxBounty?: { value?: number; currency?: string };
    createdAt?: number;
    lastUpdatedAt?: number;
  }>;
  return items
    .filter((item) => item.handle && item.name)
    .sort((a, b) => (b.lastUpdatedAt ?? b.createdAt ?? 0) - (a.lastUpdatedAt ?? a.createdAt ?? 0))
    .slice(0, 20)
    .map((item) =>
      finish({
        name: item.name!,
        platform: "intigriti",
        handle: item.handle,
        url: `https://app.intigriti.com/programs/${item.companyHandle}/${item.handle}`,
        bountyMin: item.minBounty?.value,
        bountyMax: item.maxBounty?.value,
        currency: item.maxBounty?.currency || "EUR",
        launchedAt: item.createdAt ? new Date(item.createdAt * 1000).toISOString() : undefined,
        updatedAt: item.lastUpdatedAt ? new Date(item.lastUpdatedAt * 1000).toISOString() : undefined,
        source: "Intigriti public programs",
      }),
    );
}

async function discoverBugcrowd(): Promise<FreshProgram[]> {
  const response = await safeFetch("https://bugcrowd.com/engagements.json", {
    allowHosts: PLATFORM_HOSTS,
    headers: { Accept: "application/json" },
  });
  const payload = JSON.parse(response.body) as {
    engagements?: Array<{
      name?: string;
      briefUrl?: string;
      rewardSummary?: { maxReward?: string; minReward?: string };
      badgeVariant?: string;
      isPrivate?: boolean;
    }>;
  };
  return (payload.engagements ?? [])
    .filter((item) => item.name && item.briefUrl && !item.isPrivate)
    .map((item) => {
      const max = Number(String(item.rewardSummary?.maxReward ?? "").replace(/[^0-9.]/g, ""));
      return finish({
        name: item.name!,
        platform: "bugcrowd",
        handle: item.briefUrl!.split("/").filter(Boolean).pop(),
        url: `https://bugcrowd.com${item.briefUrl}`,
        bountyMax: Number.isFinite(max) ? max : undefined,
        currency: "USD",
        source: item.badgeVariant === "updated" ? "Bugcrowd recently updated" : "Bugcrowd public engagements",
      });
    });
}

async function discoverImmunefi(): Promise<FreshProgram[]> {
  const response = await safeFetch("https://immunefi.com/public-api/bounties.json", {
    allowHosts: PLATFORM_HOSTS,
    headers: { Accept: "application/json" },
    maxBytes: 8_000_000,
    timeoutMs: 12000,
  });
  const items = JSON.parse(response.body) as Array<{
    project?: string;
    slug?: string;
    maxBounty?: number;
    launchDate?: string;
    updatedDate?: string;
    inviteOnly?: boolean;
    isPaused?: boolean;
  }>;
  return items
    .filter((item) => item.project && item.slug && !item.inviteOnly && !item.isPaused)
    .sort((a, b) => Date.parse(b.updatedDate || b.launchDate || "") - Date.parse(a.updatedDate || a.launchDate || ""))
    .slice(0, 20)
    .map((item) =>
      finish({
        name: item.project!,
        platform: "immunefi",
        handle: item.slug,
        url: `https://immunefi.com/bug-bounty/${item.slug}/information/`,
        bountyMax: item.maxBounty,
        currency: "USD",
        launchedAt: item.launchDate,
        updatedAt: item.updatedDate,
        source: "Immunefi public bounties",
      }),
    );
}

async function discoverDisclose(): Promise<FreshProgram[]> {
  const response = await safeFetch("https://raw.githubusercontent.com/disclose/diodb/master/program-list.json", {
    allowHosts: OSINT_HOSTS,
    maxBytes: 2_000_000,
    timeoutMs: 12000,
  });
  const items = JSON.parse(response.body) as Array<{
    program_name?: string;
    policy_url?: string;
    launch_date?: string;
    offers_bounty?: string;
    securitytxt_url?: string;
  }>;
  return items
    .filter((item) => item.program_name && (item.policy_url || item.securitytxt_url))
    .map((item) =>
      finish({
        name: item.program_name!,
        platform: item.securitytxt_url ? "vdp" : "manual",
        url: item.policy_url || item.securitytxt_url!,
        launchedAt: item.launch_date || undefined,
        bountyMax: item.offers_bounty === "yes" ? 1 : 0,
        source: "disclose.io public directory",
      }),
    )
    .filter((item) => item.freshnessDays == null || item.freshnessDays <= 540)
    .sort((a, b) => (a.freshnessDays ?? 9999) - (b.freshnessDays ?? 9999))
    .slice(0, 15);
}

async function discoverHtml(platform: PlatformId, url: string, source: string): Promise<FreshProgram[]> {
  const response = await safeFetch(url, { allowHosts: PLATFORM_HOSTS });
  if (response.status >= 400) {
    throw new Error(`${source} returned ${response.status}`);
  }
  return [
    finish({
      name: source,
      platform,
      url,
      source: `${source} public page`,
    }),
  ];
}

export async function discoverFreshPrograms(): Promise<DiscoverResult> {
  const jobs: Array<{ name: string; run: () => Promise<FreshProgram[]> }> = [
    { name: "HackerOne", run: discoverHackerOne },
    { name: "YesWeHack", run: discoverYesWeHack },
    { name: "Intigriti", run: discoverIntigriti },
    { name: "Bugcrowd", run: discoverBugcrowd },
    { name: "Immunefi", run: discoverImmunefi },
    { name: "disclose.io / VDP", run: discoverDisclose },
    { name: "HackenProof", run: () => discoverHtml("hackenproof", "https://hackenproof.com/programs", "HackenProof") },
    { name: "Open Bug Bounty", run: () => discoverHtml("openbugbounty", "https://www.openbugbounty.org/", "Open Bug Bounty") },
    { name: "Synack", run: () => discoverHtml("synack", "https://www.synack.com/", "Synack") },
  ];

  const programs: FreshProgram[] = [];
  const sources: DiscoverResult["sources"] = [];

  await Promise.all(
    jobs.map(async (job) => {
      try {
        const found = await job.run();
        programs.push(...found);
        sources.push({ name: job.name, ok: found.length > 0, note: `${found.length} public programs` });
      } catch (error) {
        sources.push({
          name: job.name,
          ok: false,
          note: error instanceof Error ? error.message : "Public list unavailable",
        });
      }
    }),
  );

  const ranked = programs.sort((a, b) => b.score - a.score).slice(0, 40);
  return {
    ok: ranked.length > 0,
    programs: ranked,
    sources,
    error: ranked.length ? undefined : "No public program lists were readable right now.",
  };
}
