import { briefFromWriteup } from "@/lib/brief";
import { SafeFetchError, safeFetch } from "@/lib/safe-fetch";

export async function POST(request: Request) {
  let payload: { url?: string; text?: string };
  try {
    payload = (await request.json()) as { url?: string; text?: string };
  } catch {
    return Response.json({ ok: false, error: "Paste a writeup URL or text." }, { status: 400 });
  }

  const text = typeof payload.text === "string" ? payload.text.slice(0, 20_000) : "";
  const url = typeof payload.url === "string" ? payload.url.trim().slice(0, 500) : "";

  if (text.trim()) {
    return Response.json({ ok: true, brief: briefFromWriteup(text, "pasted writeup") });
  }
  if (!url) return Response.json({ ok: false, error: "Paste a writeup URL or text." }, { status: 400 });

  try {
    const response = await safeFetch(url, { timeoutMs: 8000, maxBytes: 200_000 });
    if (response.status >= 400) {
      return Response.json({ ok: false, error: "Could not read that writeup page." }, { status: 422 });
    }
    const plain = response.body.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ");
    return Response.json({ ok: true, brief: briefFromWriteup(plain, url) });
  } catch (error) {
    const message = error instanceof SafeFetchError ? error.message : "Could not read that writeup.";
    return Response.json({ ok: false, error: message }, { status: 400 });
  }
}
