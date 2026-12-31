import { AlertTriangle } from "lucide-react";
import { reportSubmissionWarning } from "@/lib/report-warning";
import type { Finding } from "@/lib/types";

export function ReportSubmissionWarning({ finding, markdown }: { finding?: Finding; markdown?: string }) {
  const informational = markdown ? /^\*\*Severity:\*\*\s*info\b/im.test(markdown) : false;
  const warning = informational
    ? { title: "Sebaiknya jangan dikirim dulu", text: "Ini temuan informasional. Sebagian besar program bug bounty tidak menerima laporan seperti ini kalau belum ada dampak nyata yang terbukti. Kamu tetap bisa menyimpan laporannya." }
    : reportSubmissionWarning(finding);
  if (!warning) return null;
  return (
    <div className="hd-report-submit-warning" role="note">
      <AlertTriangle size={16} aria-hidden="true" />
      <div>
        <strong>{warning.title}</strong>
        <p>{warning.text}</p>
      </div>
    </div>
  );
}
