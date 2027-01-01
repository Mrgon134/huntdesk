import dns from "node:dns/promises";
import net from "node:net";

const MAX_BYTES = 512_000;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

export class SafeFetchError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

function isPrivateIp(ip: string): boolean {
  if (net.isIP(ip) === 6) {
    const normalized = ip.toLowerCase();
    return (
      normalized === "::1" ||
      normalized.startsWith("fc") ||
      normalized.startsWith("fd") ||
      normalized.startsWith("fe80") ||
      normalized === "::"
    );
  }
  if (net.isIP(ip) !== 4) return true;
  const n = ipv4ToInt(ip);
  const ranges: Array<[number, number]> = [
    [ipv4ToInt("0.0.0.0"), ipv4ToInt("0.255.255.255")],
    [ipv4ToInt("10.0.0.0"), ipv4ToInt("10.255.255.255")],
    [ipv4ToInt("127.0.0.0"), ipv4ToInt("127.255.255.255")],
    [ipv4ToInt("169.254.0.0"), ipv4ToInt("169.254.255.255")],
    [ipv4ToInt("172.16.0.0"), ipv4ToInt("172.31.255.255")],
    [ipv4ToInt("192.168.0.0"), ipv4ToInt("192.168.255.255")],
    [ipv4ToInt("224.0.0.0"), ipv4ToInt("255.255.255.255")],
  ];
  return ranges.some(([start, end]) => n >= start && n <= end);
}

export async function assertPublicHostname(hostname: string): Promise<void> {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lab") ||
    net.isIP(host)
  ) {
    throw new SafeFetchError("That host is not allowed.");
  }
  let records;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new SafeFetchError("Could not resolve that host.");
  }
  if (records.length === 0 || records.some((record) => isPrivateIp(record.address))) {
    throw new SafeFetchError("That host resolves to a private address.");
  }
}

export function parseHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SafeFetchError("Enter a valid http(s) URL.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new SafeFetchError("Only http and https URLs are allowed.");
  }
  if (url.username || url.password) {
    throw new SafeFetchError("URLs with credentials are not allowed.");
  }
  return url;
}

export type SafeResponse = {
  url: string;
  status: number;
  headers: Record<string, string>;
  setCookies: string[];
  body: string;
  truncated: boolean;
};

export async function safeFetch(
  rawUrl: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    allowHosts?: string[];
    body?: string;
    maxBytes?: number;
    timeoutMs?: number;
    followRedirects?: boolean;
    beforeRedirect?: (url: string) => void;
  },
): Promise<SafeResponse> {
  let current = parseHttpUrl(rawUrl);
  const follow = init?.followRedirects ?? true;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (init?.allowHosts && !init.allowHosts.some((host) => current.hostname === host || current.hostname.endsWith(`.${host}`))) {
      throw new SafeFetchError("That host is not on the lookup allowlist.");
    }
    await assertPublicHostname(current.hostname);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), init?.timeoutMs ?? TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(current.toString(), {
        method: init?.method ?? "GET",
        headers: {
          "User-Agent": "HuntDesk/0.2 (authorized security assessment)",
          Accept: "*/*",
          ...(init?.headers ?? {}),
        },
        body: init?.body,
        redirect: "manual",
        signal: controller.signal,
      });
    } catch {
      throw new SafeFetchError("The request timed out or could not connect.", 504);
    } finally {
      clearTimeout(timer);
    }

    if (follow && [301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new SafeFetchError("Redirect without a location.");
      current = parseHttpUrl(new URL(location, current).toString());
      if (hop < MAX_REDIRECTS) init?.beforeRedirect?.(current.toString());
      continue;
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    const limit = init?.maxBytes ?? MAX_BYTES;
    const truncated = buffer.length > limit;
    const body = buffer.subarray(0, limit).toString("utf8");
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    const setCookies =
      typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : headers["set-cookie"]
          ? [headers["set-cookie"]]
          : [];
    return {
      url: current.toString(),
      status: response.status,
      headers,
      setCookies,
      body,
      truncated,
    };
  }
  throw new SafeFetchError("Too many redirects.");
}

export const PLATFORM_HOSTS = [
  "hackerone.com",
  "bugcrowd.com",
  "intigriti.com",
  "yeswehack.com",
  "synack.com",
  "hackenproof.com",
  "immunefi.com",
  "openbugbounty.org",
];

export const OSINT_HOSTS = [
  "dns.google",
  "api.hackertarget.com",
  "crt.sh",
  "raw.githubusercontent.com",
  "treg.to",
];
