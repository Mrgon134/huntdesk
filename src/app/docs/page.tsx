import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { PRODUCT_NAME, VIKEY_SIGNUP_URL } from "@/lib/product";
import { VIKEY_UNCENSORED_MODELS } from "@/lib/providers";

export const metadata: Metadata = {
  title: `Docs · ${PRODUCT_NAME}`,
  description: "How to set up HuntDesk models, confirm scope, run the live tool-calling scan agent, and send a report.",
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
          using your AI model, asks once for authorization, and streams every live tool call right into
          the chat.
        </p>
        <p className="hd-help">
          HuntDesk itu chat agent. Tempel postingan bug bounty, link program, atau ketik{" "}
          <code>scan fresh</code>. Semua langkah recon &amp; pengecekan jalan live dan transparan di chat.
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
          <p>
            You can switch between <strong>Normal</strong> (models loaded from <code>/v1/models</code>,
            prettified with provider and type badges) and <strong>Uncensored</strong> (fewer refusals for
            authorized security testing). Every picker option, the chat header pill, and each assistant
            reply footer displays the full model name, provider, type badge, and copyable raw model ID.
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
            Other providers: OpenAI, OpenRouter, Anthropic, or any OpenAI-compatible Custom base URL
            under Advanced. Without an API key, HuntDesk will clearly ask for one and will not run a fake
            or mock scan. <strong>Practice Lab</strong> works without a key as a clearly labeled simulated
            demo.
          </p>
        </section>

        <section>
          <h2>2. Real scope extraction &amp; subdomain confirmation</h2>
          <p>
            When you paste a program post or URL, HuntDesk fetches the official program page server-side
            and uses your selected model to extract the actual <strong>In Scope</strong> hosts,{" "}
            <strong>Out of Scope</strong> rules, bounty table, and submit contact.
          </p>
          <p>
            Subdomains discovered via Certificate Transparency (<code>crt.sh</code>) are shown in a
            separate <strong>Candidates (need confirmation)</strong> section. Customer or tenant
            subdomains are never auto-added to active scanning unless you explicitly toggle them on.
          </p>
          <p>
            Active probing starts only after you confirm{" "}
            <strong>Yes, I am authorized to test this</strong>. Every server-side tool call is enforced
            by the scope guard and SSRF blocklist.
          </p>
        </section>

        <section>
          <h2>3. Live tool-calling scan agent</h2>
          <p>
            Once authorized, HuntDesk runs a 5-phase live agent loop:{" "}
            <strong>Scope → Recon → Probing → Analysis → Report</strong>. Each server-side tool call
            streams live into chat as a collapsible row showing the exact HTTP status, timing, request,
            and response excerpt:
          </p>
          <ul>
            <li><code>http_fetch</code> — scoped passive GET/HEAD with status, headers, and body excerpt</li>
            <li><code>dns_resolve</code> — public DNS A, AAAA, CNAME, TXT, MX, NS records</li>
            <li><code>crtsh_subdomains</code> — candidate subdomain enumeration (never auto-probed)</li>
            <li><code>crawl_well_known</code> — <code>robots.txt</code>, <code>sitemap.xml</code>, <code>security.txt</code>, OpenID metadata</li>
            <li><code>tech_fingerprint</code> — server, CDN/WAF, and framework signals</li>
            <li><code>js_extract_endpoints</code> — same-scope JS bundle route &amp; API extraction</li>
            <li><code>check_exposed_paths</code> — signature-validated checks for <code>.git/HEAD</code>, <code>.env</code>, Swagger/OpenAPI, GraphQL, backups</li>
            <li><code>check_security_posture</code> — security headers, cookie flags (<code>HttpOnly</code>, <code>Secure</code>, <code>SameSite</code>), and CORS reflection</li>
            <li><code>check_open_redirect</code> — passive non-following redirect parameter checks</li>
          </ul>
          <p>
            Every scan ends with a <strong>Coverage Summary</strong> (counts of every check run),{" "}
            <strong>Ranked Leads</strong>, <strong>Suggested Next Manual Tests</strong>, and verified
            findings only when backed by real request/response evidence.
          </p>
        </section>

        <section>
          <h2>4. Reports &amp; ethics</h2>
          <ul>
            <li>Reports are humanized in a hunter’s voice with no AI disclosure line by default (optional toggle only).</li>
            <li>Only test systems you are authorized to test. Stay strictly inside confirmed scope.</li>
            <li>Practice Lab uses a simulated target and never sends network requests.</li>
          </ul>
        </section>

        <section>
          <h2>5. Run it locally</h2>
          <p>You need Node.js 20 or newer.</p>
          <pre>{`npm install
npm run dev`}</pre>
          <p>CLI:</p>
          <pre>{`npx huntdesk serve
npx huntdesk fresh
npx huntdesk scan --lab`}</pre>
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
