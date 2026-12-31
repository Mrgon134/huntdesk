import type { Finding } from "./types";

export function reportSubmissionWarning(f?: Finding): { title: string; text: string } | null {
  if (!f) return null;
  if (String(f.severity).toLowerCase() === "info") {
    return {
      title: "Sebaiknya jangan dikirim dulu",
      text: "Ini temuan informasional. Sebagian besar program bug bounty tidak menerima laporan seperti ini kalau belum ada dampak nyata yang terbukti. Kamu tetap bisa menyimpan laporannya.",
    };
  }
  if (f.reportWorthy === false) {
    return {
      title: "Cek dulu sebelum mengirim",
      text: "Temuan ini mungkin tidak diterima atau tidak mendapat bounty dari program ini. Pastikan bukti menunjukkan dampak nyata dan cek aturan program sebelum mengirimnya.",
    };
  }
  return null;
}
