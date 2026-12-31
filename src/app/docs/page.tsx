import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { PRODUCT_NAME, VIKEY_SIGNUP_URL } from "@/lib/product";

export const metadata: Metadata = {
  title: `Docs · ${PRODUCT_NAME}`,
  description: "How to set up HuntDesk, stay in scope, and send a report.",
};

export default function DocsPage() {
  return (
    <div className="hd-app hd-doc-page">
      <SiteHeader current="docs" />
      <main className="hd-doc">
        <p className="hd-kicker">Docs · Panduan</p>
        <h1>How to use HuntDesk</h1>
        <p className="hd-doc-lead">
          HuntDesk is a chat. Paste a bug bounty post, a program link, or type <code>scan fresh</code>.
          You do not fill a scope form. HuntDesk reads the program, asks once if you are allowed to
          test it, then scans that surface.
        </p>
        <p className="hd-help">
          HuntDesk itu chat. Tempel postingan bug bounty, link program, atau ketik <code>scan fresh</code>.
          Tidak perlu isi form scope.
        </p>

        <section>
          <h2>1. Add a key</h2>
          <p>
            Open <strong>Menu → Settings</strong>. Leave Vikey selected. Paste your API key, then click
            <strong> Save key and load models</strong>. The key stays in this browser. HuntDesk has no
            account and no login.
          </p>
          <p>
            Belum punya key? Daftar di Vikey:{" "}
            <a href={VIKEY_SIGNUP_URL} target="_blank" rel="noopener noreferrer">
              {VIKEY_SIGNUP_URL}
            </a>
          </p>
          <p>
            Leave <strong>Normal</strong>, or pick <strong>Uncensored</strong> if you want fewer refusals.
            HuntDesk sets the uncensored model for you. Other providers: OpenAI, OpenRouter, Anthropic,
            or a custom base URL under Advanced in Settings.
          </p>
          <p>Practice Lab works without a key. Live model help needs a key.</p>
        </section>

        <section>
          <h2>2. Scope and authorization</h2>
          <p>
            When you paste a program, HuntDesk extracts the name, bounty, scope hints, submit contact,
            and link. It fills scope internally from that paste and from public program pages. You
            confirm once: <strong>Yes, I am authorized to test this</strong>.
          </p>
          <p>
            Active scanning starts only after that confirm, and only against the derived in-scope hosts,
            a target you own, or Practice Lab. Out-of-scope hosts stay blocked. HuntDesk will not scan
            the open internet.
          </p>
          <p>
            Kalau belum pilih program, HuntDesk tidak akan bilang “scope kosong” sebagai jawaban utama.
            Tempel programnya, atau minta daftar program baru.
          </p>
        </section>

        <section>
          <h2>3. Reports</h2>
          <p>
            After a scan, findings and a humanized report appear in the chat. Copy the report, or open
            the submit contact: an email link or the program page. There is no AI disclosure line unless
            you turn on <strong>Mark as AI-assisted</strong> later.
          </p>
          <p>The report uses a hunter’s voice: title, summary, severity, steps, impact, and fix.</p>
        </section>

        <section>
          <h2>4. Legal and scope ethics</h2>
          <ul>
            <li>Only test systems you are authorized to test.</li>
            <li>A public bug bounty post is not permission by itself. Confirm the program rules.</li>
            <li>Stay inside the in-scope list HuntDesk derived. Related domains are notes, not targets.</li>
            <li>Practice Lab uses a fake target. Its scan never leaves the browser.</li>
            <li>Do not use HuntDesk to attack systems you do not have permission to test.</li>
          </ul>
        </section>

        <section>
          <h2>5. Run it locally</h2>
          <p>You need Node.js 20 or newer.</p>
          <pre>{`npm install
npm run open`}</pre>
          <p>That starts the app and opens the chat. Same thing step by step:</p>
          <pre>{`npm install
npm run dev`}</pre>
          <p>CLI:</p>
          <pre>{`npx huntdesk serve
npx huntdesk fresh
npx huntdesk scan --lab
npx huntdesk scan --url https://hackerone.com/security`}</pre>
          <p>
            <code>scan</code> without <code>--i-am-authorized</code> only derives scope. Active probing
            still needs that flag, and only for an authorized target.
          </p>
        </section>

        <section>
          <h2>6. Plugin packs</h2>
          <p>
            A plugin is a small local checker. Example packs live in <code>plugins/</code>. Paste JSON
            or keep a pack in that folder. A plugin may read the current hunt. It must not scan hosts
            or send keys anywhere.
          </p>
          <pre>{`{
  "id": "my-check",
  "name": "Short name",
  "version": 1,
  "match": { "urlPattern": "/admin", "bugTypes": ["misconfig"] },
  "advice": "What to do next, inside scope."
}`}</pre>
        </section>

        <section>
          <h2>7. Optional Treg recon</h2>
          <p>
            Treg is optional. In Settings, open <strong>Treg (OSINT recon)</strong> and paste a key if
            you have one. Leave it blank and HuntDesk still derives scope from public sources. The key
            stays in this browser and is never written to logs. Related domains that are not under the
            target stay in notes. They are not added to the active scan.
          </p>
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
