export function humanizeProviderError(
  status: number | null,
  rawMessage?: string,
): string {
  const text = (rawMessage ?? "").toLowerCase();

  if (status === 401 || status === 403) {
    return "Key salah atau saldo habis. Check the key and remaining balance, then try again.";
  }
  if (status === 402 || text.includes("insufficient") || text.includes("quota") || text.includes("balance") || text.includes("saldo")) {
    return "Key salah atau saldo habis. Top up or paste a key with remaining credit.";
  }
  if (status === 404) {
    return "That endpoint was not found. Check the base URL — Vikey needs https://api.vikey.ai/v1.";
  }
  if (status === 429) {
    return "Too many requests. Wait a moment, then try again.";
  }
  if (status !== null && status >= 500) {
    return "The provider is having trouble right now. Try again in a minute.";
  }
  if (text.includes("failed to fetch") || text.includes("network") || text.includes("cors")) {
    return "Could not reach the provider. Check the base URL and your connection.";
  }
  if (status === null) {
    return "Could not reach the provider. Check the base URL and your connection.";
  }
  return "The provider rejected that request. Check the key, model, and base URL.";
}

export function extractErrorMessage(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const record = payload as Record<string, unknown>;
  if (typeof record.error === "string") return record.error;
  if (record.error && typeof record.error === "object") {
    const nested = record.error as Record<string, unknown>;
    if (typeof nested.message === "string") return nested.message;
  }
  if (typeof record.message === "string") return record.message;
  return undefined;
}
