import type { BugType } from "./types";

export const BUG_TEMPLATES: Record<
  BugType,
  { label: string; summary: string; impact: string; remediation: string; layman: string }
> = {
  xss: {
    label: "XSS",
    summary: "User input is written into the page without encoding, so a crafted link can run script in another person's browser.",
    impact: "An attacker can steal a session or act as the victim inside the app.",
    remediation: "Encode untrusted output for the HTML context and add a Content-Security-Policy that blocks inline script.",
    layman: "The site repeats what someone typed and treats it as code. A bad link can take over the victim's session.",
  },
  idor: {
    label: "IDOR / BOLA",
    summary: "The server returns or changes a record by id without checking that the signed-in user owns it.",
    impact: "Any signed-in user can read or edit someone else's data.",
    remediation: "Authorize every object access against the session owner. Unguessable ids are not a fix.",
    layman: "Changing a number in the request shows another customer's private record.",
  },
  ssrf: {
    label: "SSRF",
    summary: "The server fetches a URL supplied by the user and can be pointed at internal hosts.",
    impact: "An attacker can reach internal services or cloud metadata that should stay private.",
    remediation: "Allowlist outbound destinations, block private address ranges, and do not follow redirects blindly.",
    layman: "The app can be tricked into visiting internal addresses on the attacker's behalf.",
  },
  sqli: {
    label: "SQL injection",
    summary: "Untrusted input is concatenated into a database query.",
    impact: "An attacker can read or change database records.",
    remediation: "Use parameterized queries everywhere and drop string-built SQL.",
    layman: "The database trusts text from the request and can be asked to dump or change data.",
  },
  "auth-bypass": {
    label: "Auth bypass",
    summary: "A protected action succeeds without a valid session or role check.",
    impact: "An attacker can use features or data reserved for signed-in or privileged users.",
    remediation: "Enforce authentication and authorization on the server for every sensitive route.",
    layman: "A locked page or action opens without the right account.",
  },
  csrf: {
    label: "CSRF",
    summary: "A state-changing request succeeds from another site using the victim's cookies.",
    impact: "An attacker can make the victim change email, password, or other account settings.",
    remediation: "Require anti-CSRF tokens or SameSite cookies and reject cross-site state changes.",
    layman: "A malicious page can make the victim's browser submit a change while they are logged in.",
  },
  "open-redirect": {
    label: "Open redirect",
    summary: "The app redirects to a URL taken from the request without checking the destination.",
    impact: "Phishing links can look like they belong to the trusted site.",
    remediation: "Allowlist redirect targets or only allow relative paths.",
    layman: "A trusted link can bounce the visitor to a fake login page.",
  },
  "info-disclosure": {
    label: "Information disclosure",
    summary: "The app exposes data that should stay private, such as stack traces, tokens, or other users' fields.",
    impact: "Leaked data helps further attacks or exposes personal information.",
    remediation: "Return only the fields the caller needs and hide debug output in production.",
    layman: "The app shows information that a stranger should not see.",
  },
  "business-logic": {
    label: "Business logic",
    summary: "A workflow can be abused even though each request looks valid on its own.",
    impact: "An attacker can skip payment, reuse a coupon, or reach a state the product did not intend.",
    remediation: "Enforce the business rule on the server at every step, not only in the UI.",
    layman: "The feature works, but the rules can be skipped to get something for free or out of order.",
  },
  misconfig: {
    label: "Misconfiguration",
    summary: "A security header, cookie flag, or public file is missing or too open.",
    impact: "The gap makes other attacks easier or leaks operational detail.",
    remediation: "Set the missing header or close the exposed file, then re-check.",
    layman: "A basic safety setting is missing.",
  },
  other: {
    label: "Other",
    summary: "A confirmed issue that does not fit the common templates.",
    impact: "Describe the business harm in plain language.",
    remediation: "Describe the smallest server-side fix.",
    layman: "Something in the app does not behave safely.",
  },
};

export function translateImpact(technical: string, bugType: BugType = "other"): string {
  const template = BUG_TEMPLATES[bugType] ?? BUG_TEMPLATES.other;
  if (!technical.trim()) return template.impact;
  return `${template.impact} ${technical.trim()}`;
}
