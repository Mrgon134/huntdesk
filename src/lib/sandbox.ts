import {
  IDOR_REQUEST,
  IDOR_RESPONSE,
  PRACTICE_LAB_API_HOST,
  PRACTICE_LAB_HOST,
  XSS_REQUEST,
  XSS_RESPONSE,
} from "./practice-lab";
import type { Finding } from "./types";

export type SandboxReplay = {
  title: string;
  note: string;
  request: string;
  response: string;
};

export function replayInSandbox(finding: Finding): SandboxReplay {
  const kind = finding.bugType ?? "other";
  if (kind === "idor") {
    return {
      title: "Practice Lab replay · IDOR",
      note: `This replay stays on the fictional lab host ${PRACTICE_LAB_API_HOST}. The real target is not contacted.`,
      request: IDOR_REQUEST,
      response: IDOR_RESPONSE,
    };
  }
  return {
    title: kind === "xss" ? "Practice Lab replay · XSS" : "Practice Lab replay · pattern clone",
    note: `This replay stays on the fictional lab host ${PRACTICE_LAB_HOST}. The real target is not contacted.`,
    request: XSS_REQUEST,
    response: XSS_RESPONSE,
  };
}
