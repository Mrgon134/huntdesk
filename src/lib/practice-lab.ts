import { makeRecord, sampleReputation } from "./program";
import type { HuntSession, ProgramScope } from "./types";

export const PRACTICE_LAB_HOST = "notes.northwind.lab";
export const PRACTICE_LAB_API_HOST = "api.notes.northwind.lab";

export const PRACTICE_LAB_PROGRAM: ProgramScope = {
  name: "Northwind Notes · Practice Lab",
  isPracticeLab: true,
  inScope: [
    "https://notes.northwind.lab",
    "https://api.notes.northwind.lab",
    "notes.northwind.lab/search",
    "api.notes.northwind.lab/notes",
  ].join("\n"),
  outOfScope: [
    "https://status.northwind.lab",
    "*.northwind-corp.com",
    "Employee VPN and internal admin tools",
  ].join("\n"),
};

export const PRACTICE_LAB_BRIEF = `Northwind Notes is a fictional notes app used only in this Practice Lab.

In-scope:
- https://notes.northwind.lab — web app, including /search?q=
- https://api.notes.northwind.lab — JSON API, including /notes/:id

Known lab issues (authorized, fake target):
1. Reflected XSS on /search — the q parameter is written into the page without encoding.
2. IDOR on GET /api/notes/:id — changing the numeric id can return another user's note.

Out of scope: status.northwind.lab and anything under northwind-corp.com.

This lab never touches the public internet. Responses are simulated.`;

export const XSS_REQUEST = `GET /search?q=%3Cscript%3Ealert(1)%3C%2Fscript%3E HTTP/1.1
Host: notes.northwind.lab
Accept: text/html
Cookie: session=lab-user-a`;

export const XSS_RESPONSE = `HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8

<!doctype html>
<title>Search · Northwind Notes</title>
<h1>Results for <script>alert(1)</script></h1>
<p>No notes matched that query.</p>`;

export const IDOR_REQUEST = `GET /notes/1042 HTTP/1.1
Host: api.notes.northwind.lab
Accept: application/json
Cookie: session=lab-user-a`;

export const IDOR_RESPONSE = `HTTP/1.1 200 OK
Content-Type: application/json

{
  "id": 1042,
  "owner": "user-b",
  "title": "Payroll draft",
  "body": "Q4 contractor list — not for user-a"
}`;

export function emptyProgram(): ProgramScope {
  return {
    name: "",
    inScope: "",
    outOfScope: "",
    isPracticeLab: false,
  };
}

export function emptyHuntSession(): HuntSession {
  return {
    program: emptyProgram(),
    record: null,
    step: "program",
    advanced: false,
    messages: [],
    timeline: [],
    evidence: [],
    findings: [],
    reportMarkdown: "",
    selectedFindingId: null,
    scanMode: "safe",
    scanRateMs: 800,
    authorization: null,
    submissions: [],
    knowledge: [],
    openApiEndpoints: [],
    reportPrefs: { voice: "formal", aiAssisted: false },
    privacyMode: true,
    reconNotes: [],
    huntBrief: null,
    scopeNotice: "",
    pluginNotes: [],
    sandboxNote: "",
  };
}

export function practiceLabSession(): HuntSession {
  return {
    ...emptyHuntSession(),
    program: { ...PRACTICE_LAB_PROGRAM },
    record: makeRecord({
      name: PRACTICE_LAB_PROGRAM.name,
      platform: "practice",
      handle: "northwind-notes",
      url: "https://notes.northwind.lab",
      submitUrl: undefined,
      rules: PRACTICE_LAB_BRIEF,
      bounty: { min: 100, max: 1500, currency: "USD" },
      reputation: sampleReputation(),
    }),
    step: "scan",
  };
}

export function isPracticeLabHost(urlOrHost: string): boolean {
  const value = urlOrHost.toLowerCase();
  return value.includes(PRACTICE_LAB_HOST) || value.includes(PRACTICE_LAB_API_HOST);
}
