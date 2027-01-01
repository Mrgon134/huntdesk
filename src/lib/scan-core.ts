import { evaluateScope } from "./scope";
import { SafeFetchError, safeFetch } from "./safe-fetch";
import type { ProgramScope } from "./types";

const WAF_HINTS = ["cf-ray", "x-sucuri-id", "x-akamai-transformed", "x-iinfo"];

export type AuthorizedScanInput = {
  url: string;
  method?: string;
  authorized?: boolean;
  program: ProgramScope;
};

export type AuthorizedScanResult = {
  ok: boolean;
  blocked?: boolean;
  error?: string;
  url?: string;
  status?: number;
  headers?: Record<string, string>;
  body?: string;
  request?: string;
  responseText?: string;
  waf?: boolean;
  retryAfter?: string | null;
  httpStatus: number;
};

export async function scanAuthorizedUrl(input: AuthorizedScanInput): Promise<AuthorizedScanResult> {
  if (!input.authorized) {
    return { ok: false, error: "Confirm authorization before scanning.", httpStatus: 403 };
  }
  if (!input.url || !input.program) {
    return { ok: false, error: "Scan needs a URL and the current scope.", httpStatus: 400 };
  }
  if (input.url.length > 2000 || input.program.inScope.length > 20_000 || input.program.outOfScope.length > 20_000) {
    return { ok: false, error: "Scan request is too large.", httpStatus: 400 };
  }
  if (input.program.isPracticeLab) {
    return { ok: false, error: "Practice Lab scans stay simulated in the browser.", httpStatus: 400 };
  }

  const verdict = evaluateScope(input.url, input.program);
  if (!verdict.allowed) {
    return { ok: false, blocked: true, error: verdict.reason, httpStatus: 403 };
  }

  const blockedRedirect: { message?: string } = {};
  try {
    const response = await safeFetch(input.url, {
      method: input.method === "HEAD" ? "HEAD" : "GET",
      beforeRedirect: (url) => {
        const redirectVerdict = evaluateScope(url, input.program);
        if (!redirectVerdict.allowed) {
          blockedRedirect.message = `Scope guard blocked redirect: ${redirectVerdict.reason}`;
          throw new SafeFetchError(blockedRedirect.message, 403);
        }
      },
    });
    const headerBlob = Object.entries(response.headers)
      .map(([key, value]) => `${key}: ${value}`)
      .join("\n");
    const waf =
      response.status === 429 ||
      response.status === 403 ||
      WAF_HINTS.some((hint) => hint in response.headers) ||
      /attention required|access denied|captcha/i.test(response.body.slice(0, 2000));

    return {
      ok: true,
      httpStatus: 200,
      url: response.url,
      status: response.status,
      headers: response.headers,
      body: response.body.slice(0, 4000),
      request: `${input.method === "HEAD" ? "HEAD" : "GET"} ${input.url}`,
      responseText: `HTTP ${response.status}\n${headerBlob}\n\n${response.body.slice(0, 1500)}`,
      waf,
      retryAfter: response.headers["retry-after"] ?? null,
    };
  } catch (error) {
    if (blockedRedirect.message) {
      return { ok: false, blocked: true, error: blockedRedirect.message, httpStatus: 403 };
    }
    const message = error instanceof SafeFetchError ? error.message : "Scan request failed.";
    return { ok: false, error: message, httpStatus: 400 };
  }
}
