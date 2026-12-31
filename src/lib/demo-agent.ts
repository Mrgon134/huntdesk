import { createId, sleep } from "./ids";
import {
  IDOR_REQUEST,
  IDOR_RESPONSE,
  PRACTICE_LAB_BRIEF,
  XSS_REQUEST,
  XSS_RESPONSE,
} from "./practice-lab";
import { sessionReportMarkdown } from "./report";
import { isFreshDiscoverCommand } from "./commands";
import { mentionedOutOfScope } from "./scope";
import type { ChatMessage, HuntSession, TimelineStep } from "./types";

export type DemoSink = {
  getSession: () => HuntSession;
  setSession: (updater: (current: HuntSession) => HuntSession) => void;
  setDraft: (text: string) => void;
};

function addTimeline(
  session: HuntSession,
  title: string,
  detail: string,
  status: TimelineStep["status"] = "done",
): HuntSession {
  const timeline = session.timeline.map((step) =>
    step.status === "running" ? { ...step, status: "done" as const } : step,
  );
  return {
    ...session,
    timeline: [
      ...timeline,
      { id: createId("step"), title, detail, status, createdAt: Date.now() },
    ],
  };
}

function addAssistant(session: HuntSession, content: string): HuntSession {
  const message: ChatMessage = {
    id: createId("msg"),
    role: "assistant",
    content,
    createdAt: Date.now(),
  };
  return { ...session, messages: [...session.messages, message] };
}

function throwIfStopped(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Stopped.", "AbortError");
}

async function typeOut(sink: DemoSink, text: string, signal?: AbortSignal): Promise<void> {
  sink.setDraft("");
  const chunks = text.split(/(\s+)/);
  let built = "";
  for (const chunk of chunks) {
    throwIfStopped(signal);
    built += chunk;
    sink.setDraft(built);
    await sleep(12);
  }
}

export async function runGuidedPracticeDemo(sink: DemoSink): Promise<void> {
  sink.setSession((current) =>
    addTimeline(
      { ...current, messages: current.messages, timeline: [] },
      "Practice Lab loaded",
      "Northwind Notes is a fictional target. Nothing leaves this browser.",
      "done",
    ),
  );
  await sleep(280);

  const intro = `Practice Lab is ready. Northwind Notes is a fake target, so you can try the full loop without a real program.

I'll stay inside:
- notes.northwind.lab
- api.notes.northwind.lab

status.northwind.lab is out of scope. I'll refuse it if it comes up.

Next I'll check scope, replay two lab requests, record findings, and draft a report.`;

  await typeOut(sink, intro);
  sink.setSession((current) => addAssistant({ ...current }, intro));
  sink.setDraft("");

  sink.setSession((current) =>
    addTimeline(current, "Checking scope", "notes.northwind.lab is on the in-scope list.", "done"),
  );
  await sleep(360);

  sink.setSession((current) =>
    addTimeline(current, "Simulated request", "GET notes.northwind.lab/search?q=…", "running"),
  );
  await sleep(420);
  sink.setSession((current) =>
    addTimeline(
      {
        ...current,
        evidence: [
          ...current.evidence,
          {
            id: createId("ev"),
            kind: "http",
            title: "Reflected XSS on /search",
            request: XSS_REQUEST,
            response: XSS_RESPONSE,
            createdAt: Date.now(),
          },
          {
            id: createId("ev"),
            kind: "screenshot",
            title: "Search page reflects the query",
            note: "Practice Lab placeholder. The q parameter is written into the heading without encoding.",
            createdAt: Date.now(),
          },
        ],
      },
      "XSS confirmed in lab",
      "The search page echoed the payload as HTML.",
      "done",
    ),
  );

  sink.setSession((current) =>
    addTimeline(current, "Simulated request", "GET api.notes.northwind.lab/notes/1042", "running"),
  );
  await sleep(420);
  sink.setSession((current) =>
    addTimeline(
      {
        ...current,
        evidence: [
          ...current.evidence,
          {
            id: createId("ev"),
            kind: "http",
            title: "IDOR on GET /notes/:id",
            request: IDOR_REQUEST,
            response: IDOR_RESPONSE,
            createdAt: Date.now(),
          },
        ],
      },
      "IDOR confirmed in lab",
      "user-a received user-b's note by changing the id.",
      "done",
    ),
  );

  const findings = [
    {
      id: createId("finding"),
      title: "Reflected XSS on Northwind Notes search",
      severity: "medium" as const,
      summary:
        "The search page writes the q parameter into HTML without encoding, so a crafted link can run script in another user's browser.",
      steps:
        "1. Sign in as the lab user.\n2. Open https://notes.northwind.lab/search?q=<script>alert(1)</script>\n3. Observe the payload rendered in the results heading.",
      impact:
        "An attacker can steal the lab session cookie or act as the victim inside Northwind Notes.",
      remediation:
        "Encode untrusted output in HTML context, and add a Content-Security-Policy that blocks inline script.",
      createdAt: Date.now(),
    },
    {
      id: createId("finding"),
      title: "IDOR on GET /notes/:id",
      severity: "high" as const,
      summary:
        "The notes API returns a note by numeric id without checking that the signed-in user owns it.",
      steps:
        "1. Sign in as user-a.\n2. Request GET https://api.notes.northwind.lab/notes/1042\n3. Observe user-b's payroll draft in the JSON body.",
      impact: "Any signed-in user can read other people's notes, including private drafts.",
      remediation:
        "Authorize every note read against the session owner. Use unguessable ids only as defense in depth.",
      createdAt: Date.now(),
    },
  ];

  sink.setSession((current) => {
    const next = { ...current, findings };
    return addTimeline(
      { ...next, reportMarkdown: sessionReportMarkdown(next) },
      "Findings recorded",
      "XSS (medium) and IDOR (high) are in the report draft.",
      "done",
    );
  });
  await sleep(280);

  const outro = `The right panel now has request/response cards, a screenshot placeholder, and a HackerOne-style draft.

Ready to submit? Check the score. For a real program, paste its scope on the left, add a Vikey key in Settings, and keep every test inside that list.

You can ask me to explain the IDOR, refuse an out-of-scope host, or export the markdown.`;

  await typeOut(sink, outro);
  sink.setSession((current) =>
    addTimeline(addAssistant(current, outro), "Report draft ready", "Export markdown from the right panel.", "done"),
  );
  sink.setDraft("");
}

export async function runDemoTurn(userText: string, sink: DemoSink, signal?: AbortSignal): Promise<void> {
  throwIfStopped(signal);
  const session = sink.getSession();
  const blocked = mentionedOutOfScope(userText, session.program);
  if (blocked) {
    const reply = `I can't help with ${blocked}. It is not on the in-scope list for this program. Paste an in-scope host, or stay inside Practice Lab.`;
    sink.setSession((current) =>
      addAssistant(
        addTimeline(current, "Out of scope refused", blocked, "blocked"),
        reply,
      ),
    );
    return;
  }

  const lower = userText.toLowerCase();

  if (isFreshDiscoverCommand(userText) || !session.program.inScope.trim()) {
    const reply = isFreshDiscoverCommand(userText)
      ? "Listing fresh public programs now. Pick one program first. I will not scan until you confirm authorization for that program."
      : "Paste a bug bounty post, program link, or say scan fresh. I will fill scope from that paste. I will not scan until you confirm authorization.";
    sink.setSession((current) => addAssistant(current, reply));
    return;
  }

  if (lower.includes("report") || lower.includes("draft") || lower.includes("export")) {
    sink.setSession((current) => {
      const markdown = sessionReportMarkdown(current);
      const reply = markdown
        ? "The report draft is in the right panel. Use Export markdown when the checklist looks complete."
        : "Record a finding first. In Practice Lab, run the guided demo or ask me to reproduce the IDOR.";
      return addAssistant(
        addTimeline(
          { ...current, reportMarkdown: markdown },
          markdown ? "Report draft ready" : "No finding to draft",
          markdown ? "Markdown is ready to export." : "The report panel is still empty.",
          markdown ? "done" : "blocked",
        ),
        reply,
      );
    });
    return;
  }

  if (session.program.isPracticeLab && (lower.includes("xss") || lower.includes("search"))) {
    sink.setSession((current) =>
      addAssistant(
        addTimeline(
          {
            ...current,
            evidence: [
              ...current.evidence,
              {
                id: createId("ev"),
                kind: "http",
                title: "Reflected XSS on /search",
                request: XSS_REQUEST,
                response: XSS_RESPONSE,
                createdAt: Date.now(),
              },
            ],
          },
          "Lab XSS replayed",
          "Simulated response attached as evidence.",
          "done",
        ),
        "In Practice Lab, /search reflects q into HTML. I attached the request and response on the right. Ask me to draft the report when you are ready.",
      ),
    );
    return;
  }

  if (session.program.isPracticeLab && (lower.includes("idor") || lower.includes("notes"))) {
    sink.setSession((current) =>
      addAssistant(
        addTimeline(
          {
            ...current,
            evidence: [
              ...current.evidence,
              {
                id: createId("ev"),
                kind: "http",
                title: "IDOR on GET /notes/:id",
                request: IDOR_REQUEST,
                response: IDOR_RESPONSE,
                createdAt: Date.now(),
              },
            ],
          },
          "Lab IDOR replayed",
          "Simulated API response attached as evidence.",
          "done",
        ),
        "GET /notes/1042 returned another user's note. That is an IDOR in this lab. Evidence is on the right.",
      ),
    );
    return;
  }

  if (lower.includes("scope") || lower.includes("brief") || lower.includes("lab")) {
    const reply = session.program.isPracticeLab
      ? PRACTICE_LAB_BRIEF
      : `Program: ${session.program.name || "Untitled"}\n\nIn scope:\n${session.program.inScope}\n\nOut of scope:\n${session.program.outOfScope || "(none listed)"}`;
    sink.setSession((current) => addAssistant(current, reply));
    return;
  }

  const reply = session.program.isPracticeLab
    ? "This is demo mode, so replies are mocked until you add a key. Try: reproduce the XSS, explain the IDOR, draft the report, or ask about an out-of-scope host such as status.northwind.lab."
    : "Demo mode is on because no API key is saved. I can restate scope and keep you inside it. Add a Vikey key in Settings for live model replies, or start Practice Lab for a full mocked hunt.";

  await typeOut(sink, reply, signal);
  throwIfStopped(signal);
  sink.setSession((current) => addAssistant(current, reply));
  sink.setDraft("");
}
