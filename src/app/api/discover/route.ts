import { discoverFreshPrograms } from "@/lib/adapters/discover";
import { SafeFetchError } from "@/lib/safe-fetch";

export async function POST(request: Request) {
  let tregReady = false;
  try {
    const payload = (await request.json()) as { tregReady?: boolean };
    tregReady = Boolean(payload?.tregReady);
  } catch {
    tregReady = false;
  }

  try {
    const result = await discoverFreshPrograms();
    if (tregReady) {
      result.sources = [
        ...result.sources,
        {
          name: "Treg",
          ok: true,
          note: "Key saved. After you pick one program, Treg can enrich that target. This list stays public and passive.",
        },
      ];
    }
    return Response.json(result, { status: result.ok ? 200 : 422 });
  } catch (error) {
    const message = error instanceof SafeFetchError ? error.message : "Discovery failed.";
    return Response.json({ ok: false, programs: [], sources: [], error: message }, { status: 400 });
  }
}
