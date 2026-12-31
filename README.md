# HuntDesk

HuntDesk is an open-source web app for authorized bug bounty hunting. It feels like a focused agent desk: program scope on the left, the agent in the center, evidence and a report draft on the right.

The product name is temporary and lives in `src/lib/product.ts`.

## What it is

- A browser app for Windows and Mac
- Bring-your-own-key chat against OpenAI-compatible providers
- A scope guard that keeps the agent on hosts you list
- A Practice Lab with a fictional target so you can try the loop without a real program

HuntDesk does **not** scan the open internet, run mass discovery, or replace a program's rules.

## BYO Vikey setup

1. Open Settings.
2. Leave **Vikey** selected. The base URL is already `https://api.vikey.ai/v1`.
3. Paste your API key.
4. Click **Save key and load models**.
5. Pick a model.

If the key is wrong or the balance is empty, HuntDesk shows a human error such as "Key salah atau saldo habis" instead of a raw 401.

Other presets: OpenAI, OpenRouter, Anthropic, and Custom. Custom base URLs sit behind the Advanced toggle.

## Local-first keys

API keys are stored in this browser (`localStorage`). They are sent only to the provider you chose, from your machine. HuntDesk has no key server and does not log secrets.

Clear a key from Settings with **Remove key**, or clear site data for this origin.

## Scope ethics

Only test systems you are authorized to test.

- Paste in-scope hosts before asking the agent to hunt
- List out-of-scope assets
- Practice Lab uses `notes.northwind.lab`, a fake target with simulated responses
- Live HTTP probing of public programs is disabled in this MVP; paste request/response evidence instead

The system prompt tells the model to refuse out-of-scope targets.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Without a key, start **Practice Lab**. The guided demo fills the timeline, evidence drawer, and report draft with sample data.

## Scripts

- `npm run dev` — local app
- `npm run build` — production build
- `npm run start` — serve the production build
- `npm run lint` — ESLint

## Roadmap

- Browser agent for in-scope pages
- Team sync
- Hunt packs for common program types

## License

MIT
