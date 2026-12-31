import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { PRODUCT_NAME, VIKEY_SIGNUP_URL } from "@/lib/product";
import { VIKEY_UNCENSORED_MODELS } from "@/lib/providers";

export const metadata: Metadata = {
  title: `Docs · ${PRODUCT_NAME}`,
  description: "How to set up HuntDesk models, run step-by-step reasoning scans, read verdicts, and run overnight hunts.",
};

export default function DocsPage() {
  return (
    <div className="hd-app hd-doc-page">
      <SiteHeader current="docs" />
      <main className="hd-doc">
        <p className="hd-kicker">Docs · Panduan</p>
        <h1>How to use HuntDesk</h1>
        <p className="hd-doc-lead">
          HuntDesk is a chat-first bug bounty agent. Paste a bug bounty post, a program link, or type{" "}
          <code>scan fresh</code>. HuntDesk fetches the program page server-side, extracts real scope
          with your AI model, asks once for authorization, and runs a step-by-step live tool-calling
          agent with clear verdicts and overnight hunt support.
        </p>

        <section>
          <h2>1. Add a key &amp; pick a model</h2>
          <p>
            Click the <strong>model pill</strong> in the top-right header (or open{" "}
            <strong>Menu → Model &amp; Settings</strong>). Leave <strong>Vikey</strong> selected, paste
            your API key, and click <strong>Save key &amp; load models</strong>. Your key stays in this
            browser — HuntDesk has no login and no database.
          </p>
          <p>
            Belum punya key? Daftar di Vikey:{" "}
            <a href={VIKEY_SIGNUP_URL} target="_blank" rel="noopener noreferrer">
              {VIKEY_SIGNUP_URL}
            </a>
          </p>
          <h3>Built-in Vikey Uncensored models</h3>
          <ul>
            {VIKEY_UNCENSORED_MODELS.map((m) => (
              <li key={m.id}>
                <strong>{m.displayTitle}</strong> — <code>{m.id}</code>
                {m.recommended ? " (default)" : ""}
              </li>
            ))}
          </ul>
          <p>
            Reasoning models (such as <code>deepseek-v4.1-flash-1214-uncensored</code>) stream live
            through each step with up to 5 minutes per request, a live{" "}
            <strong>“Model is thinking… (Xs)”</strong> timer, a collapsible thinking preview, automatic
            retry on transient timeouts, and a manual <strong>Retry this step</strong> button so you
            never lose progress.
          </p>
        </section>

        <section>
          <h2>2. Clear Verdict &amp; Bounty-Table Triage</h2>
          <p>
            Every completed pass shows a prominent <strong>Verdict Card</strong> at the top of the scan:
            either <strong>🐞 Found N potential bugs</strong> or <strong>No bug confirmed yet</strong>.
            Each finding displays its severity, confidence, affected URL, collapsible request/response
            evidence, whether it is <strong>Report-worthy</strong> for that program’s bounty table, and
            a 1-click <strong>Draft report</strong> button (humanized hunter voice, no AI disclosure by
            default). Every verdict also lists plainly <strong>what was NOT covered</strong> (such as
            authenticated dashboard flows or state-changing mutations).
          </p>
        </section>

        <section>
          <h2>3. Continue, Go deeper &amp; Overnight Hunt (Menu Nginep)</h2>
          <p>
            After any pass finishes, use the big buttons at the bottom of the scan card — or type{" "}
            <code>lanjut</code>, <code>deep</code>, or <code>nginep</code> right in chat:
          </p>
          <ul>
            <li>
              <strong>Continue</strong> — resumes from saved state with remaining leads and step budget.
            </li>
            <li>
              <strong>Go deeper</strong> — runs deeper passive tools on top leads and confirmed
              subdomains: OpenAPI/Swagger/GraphQL discovery (<code>discover_api_docs</code>),
              auth-flow inspection (<code>inspect_auth_flows</code>), and deep JS parameter extraction (
              <code>discover_js_params</code>).
            </li>
            <li>
              <strong>Overnight hunt (Nginep)</strong> — loops step-by-step for{" "}
              <code>1h / 4h / 8h / Until stopped</code> with polite rate limiting, Screen Wake Lock (if
              supported), automatic reload resume from saved state, and a{" "}
              <strong>Morning Summary</strong> at the end.
            </li>
          </ul>
          <p>
            In the browser, Overnight Hunt runs while the tab stays open. For true unattended overnight
            runs with your browser closed, run the local CLI and import the JSON file via{" "}
            <strong>Menu → Import CLI hunt JSON</strong>:
          </p>
          <pre>{`VIKEY_API_KEY="vk-..." npx huntdesk hunt --overnight --hours 8 --i-am-authorized https://betterteam.com/bug-bounty`}</pre>
        </section>

        <section>
          <h2>4. Scope &amp; Ethics</h2>
          <ul>
            <li>Subdomains from <code>crt.sh</code> are candidates only — never probed unless you toggle them on.</li>
            <li>Every HTTP tool call is passive/low-impact, rate-limited, SSRF-protected, and scope-guarded on the server.</li>
            <li>Practice Lab stays a clearly labeled simulated demo with zero network requests.</li>
          </ul>
        </section>

        <p>
          <Link href="/how-it-works">See how a hunt works</Link>
          {" · "}
          <Link href="/">Back to chat</Link>
        </p>
      </main>
    </div>
  );
}
