import { scanAuthorizedUrl } from "@/lib/scan-core";
import type { ProgramScope } from "@/lib/types";

const hits = new Map<string, number>();

function clientKey(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

function tooSoon(key: string): boolean {
  const now = Date.now();
  const previous = hits.get(key) ?? 0;
  if (now - previous < 350) return true;
  hits.set(key, now);
  if (hits.size > 500) {
    for (const [item, at] of hits) {
      if (now - at > 60_000) hits.delete(item);
    }
  }
  return false;
}

export async function POST(request: Request) {
  if (tooSoon(clientKey(request))) {
    return Response.json({ ok: false, error: "Scan is rate-limited. Wait a moment and retry." }, { status: 429 });
  }

  let payload: {
    url?: string;
    method?: string;
    authorized?: boolean;
    program?: ProgramScope;
  };
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    return Response.json({ ok: false, error: "Invalid scan request." }, { status: 400 });
  }

  if (!payload.url || !payload.program) {
    return Response.json({ ok: false, error: "Scan needs a URL and the current scope." }, { status: 400 });
  }

  const result = await scanAuthorizedUrl({
    url: payload.url,
    method: payload.method,
    authorized: payload.authorized,
    program: payload.program,
  });
  const { httpStatus, ...body } = result;
  return Response.json(body, { status: httpStatus });
}
