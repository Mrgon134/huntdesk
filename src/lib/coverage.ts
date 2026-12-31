import type { CoverageSummary } from "./types";
import { mergeRateLimits } from "./post-scan";

export function mergeCoverage(prev: CoverageSummary | undefined, delta: CoverageSummary): CoverageSummary {
  if (!prev) return delta;
  const hostsCovered = [...new Set([...prev.hostsCovered, ...delta.hostsCovered])];
  const merged: CoverageSummary = {
    hostsCovered,
    httpRequests: prev.httpRequests + delta.httpRequests,
    subdomainsFound: Math.max(prev.subdomainsFound, delta.subdomainsFound),
    dnsRecords: Math.max(prev.dnsRecords, delta.dnsRecords),
    jsBundlesScanned: prev.jsBundlesScanned + delta.jsBundlesScanned,
    endpointsExtracted: prev.endpointsExtracted + delta.endpointsExtracted,
    exposedPathsChecked: prev.exposedPathsChecked + delta.exposedPathsChecked,
    headerChecks: prev.headerChecks + delta.headerChecks,
    corsChecks: prev.corsChecks + delta.corsChecks,
    redirectChecks: prev.redirectChecks + delta.redirectChecks,
    blockedOutOfScope: prev.blockedOutOfScope + delta.blockedOutOfScope,
    durationMs: prev.durationMs + delta.durationMs,
    ...(prev.rateLimits?.length || delta.rateLimits?.length
      ? { rateLimits: mergeRateLimits(prev.rateLimits, delta.rateLimits) }
      : {}),
    checks: [],
  };
  merged.checks = [
    { name: "HTTP requests", count: merged.httpRequests, status: merged.httpRequests > 0 ? "done" : "skipped" },
    { name: "DNS records", count: merged.dnsRecords, status: merged.dnsRecords > 0 ? "done" : "skipped" },
    { name: "Subdomain candidates (crt.sh)", count: merged.subdomainsFound, status: merged.subdomainsFound > 0 ? "done" : "skipped", note: "Candidates only — not probed unless confirmed" },
    { name: "JS bundles & endpoints", count: merged.endpointsExtracted, status: merged.jsBundlesScanned > 0 || merged.endpointsExtracted > 0 ? "done" : "skipped", note: `${merged.jsBundlesScanned} bundles scanned` },
    { name: "Exposed & API doc probes", count: merged.exposedPathsChecked, status: merged.exposedPathsChecked > 0 ? "done" : "skipped" },
    { name: "Headers, cookies & auth", count: merged.headerChecks, status: merged.headerChecks > 0 ? "done" : "skipped" },
    { name: "CORS checks", count: merged.corsChecks, status: merged.corsChecks > 0 ? "done" : "skipped" },
    { name: "Open-redirect checks", count: merged.redirectChecks, status: merged.redirectChecks > 0 ? "done" : "skipped" },
    ...(merged.blockedOutOfScope > 0
      ? [{ name: "Out-of-scope blocked", count: merged.blockedOutOfScope, status: "warn" as const }]
      : []),
  ];
  return merged;
}
