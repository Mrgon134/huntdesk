import { extractErrorMessage, humanizeProviderError } from "./errors";
import { joinApiUrl } from "./providers";
import type { ProviderId, SerializedAgentMessage } from "./types";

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

export type ServerChatMessage = SerializedAgentMessage;

export type ServerLlmTurnResult = {
  text: string;
  reasoning: string;
  toolCalls: ServerToolCall[];
};

export type ServerLlmCallbacks = {
  onText?: (chunk: string) => void;
  onReasoning?: (chunk: string) => void;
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

function parseSseBuffer(buffer: string): { events: string[]; rest: string } {
  const lines = buffer.split(/\r?\n/);
  const rest = lines.pop() ?? "";
  const events: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("data:")) {
      events.push(trimmed.slice(5).trim());
    }
  }
  return { events, rest };
}

export async function callServerLlm(input: {
  settings: ServerLlmSettings;
  messages: ServerChatMessage[];
  tools?: ReadonlyArray<{ type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } }>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  callbacks?: ServerLlmCallbacks;
}): Promise<ServerLlmTurnResult> {
  const {
    settings,
    messages,
    tools,
    temperature = 0.2,
    maxTokens = 8192,
    timeoutMs = 260_000,
    signal,
    callbacks,
  } = input;

  if (!settings.apiKey?.trim() || !settings.baseUrl?.trim() || !settings.model?.trim()) {
    throw new Error("API key, base URL, and model are required.");
  }

  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  signal?.addEventListener("abort", onParentAbort, { once: true });
  const timer = setTimeout(() => controller.abort("timeout"), timeoutMs);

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
        stream: true,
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

      const ct = (res.headers.get("content-type") ?? "").toLowerCase();
      if (!ct.includes("text/event-stream") || !res.body) {
        const data = (await res.json()) as {
          content?: Array<{ type: string; text?: string; thinking?: string; id?: string; name?: string; input?: Record<string, unknown> }>;
        };
        let text = "";
        let reasoning = "";
        const toolCalls: ServerToolCall[] = [];
        for (const block of data.content ?? []) {
          if (block.type === "thinking" && block.thinking) {
            reasoning += block.thinking;
            callbacks?.onReasoning?.(block.thinking);
          }
          if (block.type === "text" && block.text) {
            text += block.text;
            callbacks?.onText?.(block.text);
          }
          if (block.type === "tool_use" && block.name) {
            toolCalls.push({
              id: block.id || `call_${toolCalls.length + 1}`,
              name: block.name,
              arguments: block.input ?? {},
            });
          }
        }
        return { text, reasoning, toolCalls };
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let text = "";
      let reasoning = "";
      const toolMap = new Map<number, { id: string; name: string; rawArgs: string }>();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const { events, rest } = parseSseBuffer(buffer);
        buffer = rest;
        for (const raw of events) {
          if (!raw || raw === "[DONE]") continue;
          let evt: Record<string, unknown>;
          try {
            evt = JSON.parse(raw) as Record<string, unknown>;
          } catch {
            continue;
          }
          if (evt.type === "content_block_start") {
            const idx = Number(evt.index ?? 0);
            const block = evt.content_block as { type?: string; id?: string; name?: string } | undefined;
            if (block?.type === "tool_use" && block.name) {
              toolMap.set(idx, { id: block.id || `call_${idx + 1}`, name: block.name, rawArgs: "" });
            }
          } else if (evt.type === "content_block_delta") {
            const idx = Number(evt.index ?? 0);
            const delta = evt.delta as { type?: string; text?: string; thinking?: string; partial_json?: string } | undefined;
            if (delta?.type === "text_delta" && delta.text) {
              text += delta.text;
              callbacks?.onText?.(delta.text);
            } else if (delta?.type === "thinking_delta" && delta.thinking) {
              reasoning += delta.thinking;
              callbacks?.onReasoning?.(delta.thinking);
            } else if (delta?.type === "input_json_delta" && delta.partial_json) {
              const entry = toolMap.get(idx);
              if (entry) entry.rawArgs += delta.partial_json;
            }
          }
        }
      }

      const toolCalls: ServerToolCall[] = [...toolMap.values()].map((entry) => ({
        id: entry.id,
        name: entry.name,
        arguments: safeParseArgs(entry.rawArgs),
      }));
      return { text, reasoning, toolCalls };
    }

    // OpenAI-compatible (Vikey, OpenAI, OpenRouter, Custom) with stream: true
    const body: Record<string, unknown> = {
      model: settings.model,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream: true,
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

    const ct = (res.headers.get("content-type") ?? "").toLowerCase();
    // Handle providers that return plain JSON even when stream: true is sent
    if (!ct.includes("text/event-stream") || !res.body) {
      const data = (await res.json()) as {
        choices?: Array<{
          message?: {
            content?: string | null;
            reasoning_content?: string | null;
            reasoning?: string | null;
            tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
          };
        }>;
      };
      const msg = data.choices?.[0]?.message;
      const text = typeof msg?.content === "string" ? msg.content : "";
      const reasoning =
        typeof msg?.reasoning_content === "string"
          ? msg.reasoning_content
          : typeof msg?.reasoning === "string"
            ? msg.reasoning
            : "";
      if (reasoning) callbacks?.onReasoning?.(reasoning);
      if (text) callbacks?.onText?.(text);
      const toolCalls: ServerToolCall[] = (msg?.tool_calls ?? [])
        .filter((tc) => Boolean(tc.function?.name))
        .map((tc, idx) => ({
          id: tc.id || `call_${idx + 1}`,
          name: tc.function!.name!,
          arguments: safeParseArgs(tc.function!.arguments ?? "{}"),
        }));
      return { text, reasoning, toolCalls };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let text = "";
    let reasoning = "";
    const toolMap = new Map<number, { id: string; name: string; rawArgs: string }>();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { events, rest } = parseSseBuffer(buffer);
      buffer = rest;

      for (const raw of events) {
        if (!raw || raw === "[DONE]") continue;
        let chunk: {
          choices?: Array<{
            delta?: {
              content?: string | null;
              reasoning_content?: string | null;
              reasoning?: string | null;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
        };
        try {
          chunk = JSON.parse(raw) as typeof chunk;
        } catch {
          continue;
        }
        const delta = chunk.choices?.[0]?.delta;
        if (!delta) continue;

        const rChunk =
          typeof delta.reasoning_content === "string"
            ? delta.reasoning_content
            : typeof delta.reasoning === "string"
              ? delta.reasoning
              : "";
        if (rChunk) {
          reasoning += rChunk;
          callbacks?.onReasoning?.(rChunk);
        }

        if (typeof delta.content === "string" && delta.content) {
          text += delta.content;
          callbacks?.onText?.(delta.content);
        }

        for (const tc of delta.tool_calls ?? []) {
          const idx = typeof tc.index === "number" ? tc.index : toolMap.size;
          const existing = toolMap.get(idx) ?? {
            id: tc.id || `call_${idx + 1}`,
            name: "",
            rawArgs: "",
          };
          if (tc.id) existing.id = tc.id;
          if (tc.function?.name) existing.name += tc.function.name;
          if (tc.function?.arguments) existing.rawArgs += tc.function.arguments;
          toolMap.set(idx, existing);
        }
      }
    }

    const toolCalls: ServerToolCall[] = [...toolMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, entry]) => ({
        id: entry.id,
        name: entry.name,
        arguments: safeParseArgs(entry.rawArgs),
      }))
      .filter((tc) => Boolean(tc.name));

    return { text, reasoning, toolCalls };
  } catch (err) {
    if (controller.signal.aborted) {
      if (signal?.aborted) {
        throw new Error("Scan stopped by user.");
      }
      throw new Error("The model request timed out while thinking. You can retry this step without losing progress.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onParentAbort);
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
