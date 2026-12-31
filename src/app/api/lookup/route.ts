import { lookupProgram } from "@/lib/adapters/lookup";
import { SafeFetchError } from "@/lib/safe-fetch";

export async function POST(request: Request) {
  let payload: { url?: string; domain?: string; token?: string; tregKey?: string };
  try {
    payload = (await request.json()) as { url?: string; domain?: string; token?: string; tregKey?: string };
  } catch {
    return Response.json({ ok: false, error: "Send a program URL or domain." }, { status: 400 });
  }

  try {
    const result = await lookupProgram({
      url: typeof payload.url === "string" ? payload.url.slice(0, 500) : undefined,
      domain: typeof payload.domain === "string" ? payload.domain.slice(0, 253) : undefined,
      token: typeof payload.token === "string" ? payload.token.slice(0, 500) : undefined,
      tregKey: typeof payload.tregKey === "string" ? payload.tregKey.slice(0, 300) : undefined,
    });
    return Response.json(result, { status: result.ok ? 200 : 422 });
  } catch (error) {
    const message = error instanceof SafeFetchError ? error.message : "Lookup failed.";
    return Response.json({ ok: false, error: message, fallback: "Open Advanced to add the program by hand." }, { status: 400 });
  }
}
