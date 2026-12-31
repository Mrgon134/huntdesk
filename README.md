# HuntDesk

HuntDesk is an open-source web app for authorized bug bounty hunting. The home screen is a chat. Paste a bug bounty post, a program link, or say `scan fresh`. HuntDesk extracts the program, fills scope internally, asks once if you are authorized, then scans that surface. Docs and How it works are linked from the chat. Settings, evidence, and the advanced desk stay in the menu.

There is no HuntDesk account and no login. Open it locally, paste keys in the browser, and go. Keys stay on your computer.

The product name is temporary and lives in `src/lib/product.ts`.

## Open locally (Windows and Mac)

You need [Node.js](https://nodejs.org/) 20 or newer. Install the LTS build, then open Terminal on Mac or PowerShell on Windows.

**Mac**

```bash
cd path/to/huntdesk
npm install
npm run open
```

**Windows**

```powershell
cd path\to\huntdesk
npm install
npm run open
```

That one command starts the local server and opens the HuntDesk UI in your browser at [http://127.0.0.1:3000](http://127.0.0.1:3000).

Same thing, step by step:

```bash
npm install
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000).

For a production-style local run:

```bash
npm run build
npm start
```

Or, after `npm install`:

```bash
npx huntdesk serve
```

`npx huntdesk serve --prod` serves the production build after `npm run build`.

Without a key, start **Practice Lab**. Sample findings stay labeled as sample data until you paste a key.

### Optional terminal commands

The browser UI is the main experience. A thin CLI can reuse the same lookup and scan guards:

```bash
npx huntdesk fresh
npx huntdesk scan --lab
npx huntdesk scan --url https://hackerone.com/security
npx huntdesk scan --url example.com --i-am-authorized
```

`scan` without `--i-am-authorized` only derives scope. Active probing still requires that flag, and only for a program in-scope asset, a target you own, or Practice Lab.

## What it is

- A browser app for Windows and Mac
- Bring-your-own-key help against OpenAI-compatible providers
- Automatic scope from a program page or passive discovery, with a scope guard on every active request
- Program import for HackerOne, Bugcrowd, Intigriti, YesWeHack, Synack, HackenProof, Immunefi, and Open Bug Bounty, plus VDP / security.txt and Advanced manual entry
- Fresh program discovery from public lists only
- A Practice Lab with a fictional target

HuntDesk does **not** scan arbitrary internet hosts, run unauthorized mass discovery, or replace a program's rules.

## BYO Vikey setup

1. Open Settings.
2. Leave **Vikey** selected. The base URL is already `https://api.vikey.ai/v1`.
3. Paste your API key.
4. Click **Save key and load models**.
5. Leave **Normal**, or pick **Uncensored (jarang nolak / fewer refusals)**. HuntDesk sets the uncensored model for you. A small **Choose version** expander lists the other uncensored options.

Belum punya key? Daftar di Vikey: [https://vikey.ai/?ref=ff30dd7b](https://vikey.ai/?ref=ff30dd7b)

No key yet? Get one at Vikey: [https://vikey.ai/?ref=ff30dd7b](https://vikey.ai/?ref=ff30dd7b)

Forks can change that sign-up URL in one place: `VIKEY_SIGNUP_URL` in `src/lib/product.ts`.

Power users can open Advanced in Settings to add a raw model id. That field is hidden by default.

If the key is wrong or the balance is empty, HuntDesk shows a human error such as "Key salah atau saldo habis" instead of a raw 401.

Other presets: OpenAI, OpenRouter, Anthropic, and Custom. Custom base URLs sit behind the Advanced toggle.

## Local-first keys

API keys and optional platform tokens are stored in this browser (`localStorage`). They are sent only to the provider or platform you chose. HuntDesk has no key server and does not log secrets. There is no HuntDesk account, sign-in, or login wall.

Clear a key from Settings with **Remove key**, or clear site data for this origin.

## Optional Treg recon

Treg is an optional passive OSINT source, not a dependency. In Settings, open **Treg (OSINT recon)** and paste a key if you have one. Leave it blank and Fresh bug still derives scope from security.txt, DNS, certificate transparency, and public host search.

When a key is saved, HuntDesk calls Treg only during passive lookup:

- Google results for `site:` the target, to find indexed hosts
- Company enrichment for the target domain, including public social and tech signals
- A subdomain list for that domain

Calls go to `https://treg.to/call/<tool-id>` with the `X-Treg-Token` header. The adapter lives in `src/lib/adapters/treg.ts`. To add another tool, search `GET https://treg.to/catalog/search?q=…`, confirm the request shape, then call `tregCall()`. Related domains that are not under the target stay in recon notes and are not added to the active scan. Active scanning stays scope-locked and still waits for the authorization confirm.

The Treg key is stored in this browser, sent only for that lookup, and never written to logs.

## Guided hunt

1. **Program.** Press **Fresh bug / Cari bug**, paste a program or target URL, start Practice Lab, or type `scan fresh bug` / `cari fresh bug` to browse newly launched public programs. HuntDesk derives scope automatically. Manual scope typing is an Advanced fallback.
2. **Scan.** Confirm **I'm authorized to test this / it's in an active bounty program**. The timestamp is stored. Safe scan is the default and sweeps the derived hosts. Deep scan is opt-in. Requests are rate-limited and pause on WAF, 429, or 403 signals.
3. **Findings.** Review severity, CVSS, plain-language impact, duplicate hints, and chains. Use **Explain this finding** when you want the short version.
4. **Report.** HuntDesk writes a human report in a hunter's voice. There is no AI disclosure line unless you turn on **Mark as AI-assisted**. Copy the markdown, or open the program submit page when a URL is known.

Passive steps (public program APIs, security.txt, DNS, certificate transparency, host search, and optional Treg) can run first to build scope. Active probing waits for the authorization confirm. Discovery across platforms never starts an active scan; you pick one program first.

Practice Lab uses `notes.northwind.lab`. Its scan is simulated and never leaves the browser.

## Program adapters

Lookups run through `/api/lookup` so the browser is not blocked by CORS. Each adapter implements the same result shape and fails open to Advanced manual entry:

| Platform | What usually works | Fallback |
| --- | --- | --- |
| HackerOne | Public GraphQL program + structured scopes | Token `username:token`, or Advanced paste |
| YesWeHack | Public program API | Advanced paste |
| Intigriti | Public program list | Researcher token or Advanced paste |
| Bugcrowd, Immunefi | Public HTML / JSON parse | Review extracted hosts |
| Synack, HackenProof, Open Bug Bounty | Best-effort public page | Advanced manual program |
| Plain domain / VDP | Passive discovery: security.txt, DNS, host search, CT | Confirm you own the target |

`ProgramAdapter` in `src/lib/adapters/types.ts` is the plugin shape: `id`, `label`, `hosts`, `detect`, `lookup`.

`/api/discover` reads public program lists only. `/api/scan` accepts one URL at a time, checks the current scope, blocks private/localhost/`.lab` hosts, and returns a short response snippet. The client walks the whole derived surface.

## Advanced mode

Advanced mode restores the three-pane desk and the editable scope list. `⌘K` / `Ctrl+K` opens the command bar. Slash commands include `/lab`, `/scan`, `/report`, and `/explain`. Natural commands include `scan fresh bug` and `cari fresh bug`.

## Scope ethics

Only test systems you are authorized to test.

- Active scanning is allowed only against a bounty program's in-scope assets, a target you own, or Practice Lab
- Confirm authorization before the first active scan of a real target
- Out-of-scope hosts stay blocked
- Practice Lab uses a fake target with simulated responses

The system prompt and the scan route both refuse out-of-scope targets.

## Design principles

- Premium and Mac-native, with glass on floating surfaces (top bar, dialogs, command bar, stage)
- Body text stays at least 4.5:1 against its background
- Motion uses short springs, shared layout on the stepper, and staggered lists
- Lottie marks empty, scanning, found, and copied states
- `prefers-reduced-motion` turns animation off
- Toasts confirm copy, import, and scan without blocking the desk

## Deploy on Vercel

HuntDesk is a standard Next.js app. No server-side API keys are required: provider keys stay in the visitor's browser.

1. Push this repository to GitHub.
2. Import the repo in Vercel.
3. Framework preset: Next.js. Build command: `npm run build`. Output: default.
4. Node.js 20 or newer.
5. Leave environment variables empty unless a fork adds its own server secrets.

Do not commit `.env` files, API keys, or platform tokens.

## Scripts

- `npm run open` — start the local UI and open the browser
- `npm run dev` — local app
- `npm run build` — production build
- `npm run start` — serve the production build
- `npm run huntdesk -- serve` — same as `npm run open`
- `npm run lint` — ESLint

## License

MIT
