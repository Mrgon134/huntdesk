import { extractErrorMessage, humanizeProviderError } from "./errors";
import { joinApiUrl } from "./providers";
import type { ProviderId } from "./types";

export type ServerLlmSettings = {
  provider: ProviderId;
  apiKey: string;
  baseUrl: string;
  model: string;
};

export type ServerToolCall = {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
};

export type ServerChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }> }
  | { role: "tool"; tool_call_id: string; content: string };

export type ServerLlmTurnResult = {
  text: string;
  toolCalls: ServerToolCall[];
};

function safeParseArgs(raw: string): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export async function callServerLlm(input: {
  settings: ServerLlmSettings;
  messages: ServerChatMessage[];
  tools?: ReadonlyArray<{ type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<ServerLlmTurnResult> {
  const { settings, messages, tools, temperature = 0.2, maxTokens = 8192, timeoutMs = 28_000 } = input;
  if (!settings.apiKey?.trim() || !settings.baseUrl?.trim() || !settings.model?.trim()) {
    throw new Error("API key, base URL, and model are required.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (settings.provider === "anthropic") {
      const system = messages
        .filter((m): m is { role: "system"; content: string } => m.role === "system")
        .map((m) => m.content)
        .join("\n\n");
      const converted: Array<Record<string, unknown>> = [];
      for (const m of messages) {
        if (m.role === "system") continue;
        if (m.role === "user") {
          converted.push({ role: "user", content: m.content });
        } else if (m.role === "assistant") {
          const blocks: Array<Record<string, unknown>> = [];
          if (m.content) blocks.push({ type: "text", text: m.content });
          for (const tc of m.tool_calls ?? []) {
            blocks.push({
              type: "tool_use",
              id: tc.id,
              name: tc.function.name,
              input: safeParseArgs(tc.function.arguments),
            });
          }
          converted.push({ role: "assistant", content: blocks.length ? blocks : m.content });
        } else if (m.role === "tool") {
          converted.push({
            role: "user",
            content: [{ type: "tool_result", tool_use_id: m.tool_call_id, content: m.content }],
          });
        }
      }

      const body: Record<string, unknown> = {
        model: settings.model,
        max_tokens: maxTokens,
        temperature,
        system,
        messages: converted,
      };
      if (tools?.length) {
        body.tools = tools.map((t) => ({
          name: t.function.name,
          description: t.function.description,
          input_schema: t.function.parameters,
        }));
      }

      const res = await fetch(joinApiUrl(settings.baseUrl, "/messages"), {
        method: "POST",
        headers: {
          "x-api-key": settings.apiKey.trim(),
          "anthropic-version": "2023-06-01",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        let payload: unknown;
        try {
          payload = await res.json();
        } catch {
          payload = undefined;
        }
        throw new Error(humanizeProviderError(res.status, extractErrorMessage(payload)));
      }

      const data = (await res.json()) as {
        content?: Array<{ type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }>;
      };
      let text = "";
      const toolCalls: ServerToolCall[] = [];
      for (const block of data.content ?? []) {
        if (block.type === "text" && block.text) text += block.text;
        if (block.type === "tool_use" && block.name) {
          toolCalls.push({
            id: block.id || `call_${toolCalls.length + 1}`,
            name: block.name,
            arguments: block.input ?? {},
          });
        }
      }
      return { text, toolCalls };
    }

    // OpenAI-compatible (Vikey, OpenAI, OpenRouter, Custom)
    const body: Record<string, unknown> = {
      model: settings.model,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream: false,
    };
    if (tools?.length) {
      body.tools = tools;
      body.tool_choice = "auto";
    }

    const res = await fetch(joinApiUrl(settings.baseUrl, "/chat/completions"), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${settings.apiKey.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      let payload: unknown;
      try {
        payload = await res.json();
      } catch {
        payload = undefined;
      }
      throw new Error(humanizeProviderError(res.status, extractErrorMessage(payload)));
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
        };
      }>;
    };

    const msg = data.choices?.[0]?.message;
    const text = typeof msg?.content === "string" ? msg.content : "";
    const toolCalls: ServerToolCall[] = (msg?.tool_calls ?? [])
      .filter((tc) => Boolean(tc.function?.name))
      .map((tc, idx) => ({
        id: tc.id || `call_${idx + 1}`,
        name: tc.function!.name!,
        arguments: safeParseArgs(tc.function!.arguments ?? "{}"),
      }));

    return { text, toolCalls };
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new Error("The model request timed out.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function extractJsonObject<T>(raw: string): T | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)?.[1];
  const candidate = fenced ?? trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}
