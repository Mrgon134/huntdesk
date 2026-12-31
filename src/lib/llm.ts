import { extractErrorMessage, humanizeProviderError } from "./errors";
import { joinApiUrl } from "./providers";
import type { ProviderSettings } from "./types";

export type ChatTurnMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  tool_calls?: ToolCall[];
};

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type StreamHandlers = {
  onText?: (chunk: string) => void;
};

function openaiHeaders(settings: ProviderSettings): HeadersInit {
  return {
    Authorization: `Bearer ${settings.apiKey.trim()}`,
    "Content-Type": "application/json",
  };
}

function anthropicHeaders(settings: ProviderSettings): HeadersInit {
  return {
    "x-api-key": settings.apiKey.trim(),
    "anthropic-version": "2023-06-01",
    "anthropic-dangerous-direct-browser-access": "true",
    "Content-Type": "application/json",
  };
}

async function readError(response: Response): Promise<string> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    payload = undefined;
  }
  return humanizeProviderError(response.status, extractErrorMessage(payload));
}

export async function fetchModels(settings: ProviderSettings): Promise<string[]> {
  if (!settings.apiKey.trim()) {
    throw new Error("Paste an API key to load models.");
  }
  if (!settings.baseUrl.trim()) {
    throw new Error("Add a base URL, or pick Vikey so the URL is filled in for you.");
  }

  try {
    if (settings.provider === "anthropic") {
      const response = await fetch(joinApiUrl(settings.baseUrl, "/models"), {
        headers: anthropicHeaders(settings),
      });
      if (!response.ok) throw new Error(await readError(response));
      const payload = (await response.json()) as { data?: Array<{ id?: string }> };
      const ids = (payload.data ?? [])
        .map((item) => item.id)
        .filter((id): id is string => Boolean(id));
      if (ids.length === 0) throw new Error("The provider returned no models for this key.");
      return ids;
    }

    const response = await fetch(joinApiUrl(settings.baseUrl, "/models"), {
      headers: openaiHeaders(settings),
    });
    if (!response.ok) throw new Error(await readError(response));
    const payload = (await response.json()) as { data?: Array<{ id?: string }> };
    const ids = (payload.data ?? [])
      .map((item) => item.id)
      .filter((id): id is string => Boolean(id))
      .sort((a, b) => a.localeCompare(b));
    if (ids.length === 0) throw new Error("The provider returned no models for this key.");
    return ids;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Key salah")) throw error;
    if (error instanceof Error && error.message.startsWith("Paste")) throw error;
    if (error instanceof Error && error.message.startsWith("Add a base")) throw error;
    if (error instanceof Error && error.message.startsWith("The provider")) throw error;
    if (error instanceof Error && error.message.startsWith("That endpoint")) throw error;
    if (error instanceof Error && error.message.startsWith("Too many")) throw error;
    throw new Error(humanizeProviderError(null, error instanceof Error ? error.message : undefined));
  }
}

function parseSseLines(buffer: string): { events: string[]; rest: string } {
  const parts = buffer.split("\n");
  const rest = parts.pop() ?? "";
  const events: string[] = [];
  for (const line of parts) {
    const trimmed = line.trim();
    if (trimmed.startsWith("data:")) {
      events.push(trimmed.slice(5).trim());
    }
  }
  return { events, rest };
}

async function streamOpenAiCompatible(
  settings: ProviderSettings,
  body: Record<string, unknown>,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<{ text: string; toolCalls: ToolCall[] }> {
  const response = await fetch(joinApiUrl(settings.baseUrl, "/chat/completions"), {
    method: "POST",
    headers: openaiHeaders(settings),
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw new Error(await readError(response));
  if (!response.body) throw new Error("The provider returned an empty stream.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  const toolAcc = new Map<number, ToolCall>();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parsed = parseSseLines(buffer);
    buffer = parsed.rest;
    for (const event of parsed.events) {
      if (!event || event === "[DONE]") continue;
      try {
        const json = JSON.parse(event) as {
          choices?: Array<{
            delta?: {
              content?: string;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
        };
        const delta = json.choices?.[0]?.delta;
        if (delta?.content) {
          text += delta.content;
          handlers.onText?.(delta.content);
        }
        for (const call of delta?.tool_calls ?? []) {
          const index = call.index ?? 0;
          const current = toolAcc.get(index) ?? {
            id: call.id ?? `call_${index}`,
            type: "function" as const,
            function: { name: "", arguments: "" },
          };
          if (call.id) current.id = call.id;
          if (call.function?.name) current.function.name += call.function.name;
          if (call.function?.arguments) current.function.arguments += call.function.arguments;
          toolAcc.set(index, current);
        }
      } catch {
        // Ignore malformed keep-alive chunks.
      }
    }
  }

  return { text, toolCalls: [...toolAcc.values()].filter((call) => call.function.name) };
}

function toAnthropicMessages(messages: ChatTurnMessage[]): {
  system: string;
  messages: Array<Record<string, unknown>>;
} {
  const system = messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
  const converted: Array<Record<string, unknown>> = [];

  for (const message of messages) {
    if (message.role === "system") continue;
    if (message.role === "tool") {
      converted.push({
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: message.tool_call_id,
            content: message.content,
          },
        ],
      });
      continue;
    }
    if (message.role === "assistant" && message.tool_calls?.length) {
      const content: Array<Record<string, unknown>> = [];
      if (message.content) content.push({ type: "text", text: message.content });
      for (const call of message.tool_calls) {
        let input: unknown = {};
        try {
          input = JSON.parse(call.function.arguments || "{}");
        } catch {
          input = {};
        }
        content.push({
          type: "tool_use",
          id: call.id,
          name: call.function.name,
          input,
        });
      }
      converted.push({ role: "assistant", content });
      continue;
    }
    converted.push({ role: message.role, content: message.content });
  }

  return { system, messages: converted };
}

async function completeAnthropic(
  settings: ProviderSettings,
  messages: ChatTurnMessage[],
  tools: unknown[],
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<{ text: string; toolCalls: ToolCall[] }> {
  const converted = toAnthropicMessages(messages);
  const anthropicTools = tools.map((tool) => {
    const record = tool as {
      function: { name: string; description: string; parameters: unknown };
    };
    return {
      name: record.function.name,
      description: record.function.description,
      input_schema: record.function.parameters,
    };
  });

  const response = await fetch(joinApiUrl(settings.baseUrl, "/messages"), {
    method: "POST",
    headers: anthropicHeaders(settings),
    body: JSON.stringify({
      model: settings.model,
      max_tokens: 2048,
      system: converted.system,
      messages: converted.messages,
      tools: anthropicTools,
      stream: true,
    }),
    signal,
  });
  if (!response.ok) throw new Error(await readError(response));
  if (!response.body) throw new Error("The provider returned an empty stream.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  const toolCalls: ToolCall[] = [];
  let currentTool: ToolCall | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parsed = parseSseLines(buffer);
    buffer = parsed.rest;
    for (const event of parsed.events) {
      if (!event) continue;
      try {
        const json = JSON.parse(event) as {
          type?: string;
          content_block?: { type?: string; id?: string; name?: string };
          delta?: { type?: string; text?: string; partial_json?: string };
        };
        if (json.type === "content_block_start" && json.content_block?.type === "tool_use") {
          currentTool = {
            id: json.content_block.id ?? `tool_${toolCalls.length}`,
            type: "function",
            function: { name: json.content_block.name ?? "", arguments: "" },
          };
        }
        if (json.delta?.type === "text_delta" && json.delta.text) {
          text += json.delta.text;
          handlers.onText?.(json.delta.text);
        }
        if (json.delta?.type === "input_json_delta" && currentTool && json.delta.partial_json) {
          currentTool.function.arguments += json.delta.partial_json;
        }
        if (json.type === "content_block_stop" && currentTool) {
          toolCalls.push(currentTool);
          currentTool = null;
        }
      } catch {
        // Ignore ping events.
      }
    }
  }

  return { text, toolCalls };
}

export async function completeChat(options: {
  settings: ProviderSettings;
  messages: ChatTurnMessage[];
  tools: unknown[];
  handlers?: StreamHandlers;
  signal?: AbortSignal;
}): Promise<{ text: string; toolCalls: ToolCall[] }> {
  const { settings, messages, tools, handlers = {}, signal } = options;
  if (!settings.model) {
    throw new Error("Pick a model after saving your key.");
  }

  try {
    if (settings.provider === "anthropic") {
      return await completeAnthropic(settings, messages, tools, handlers, signal);
    }

    return await streamOpenAiCompatible(
      settings,
      {
        model: settings.model,
        messages,
        tools,
        tool_choice: "auto",
        stream: true,
        temperature: 0.2,
      },
      handlers,
      signal,
    );
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    if (error instanceof Error && /Key salah|Pick a model|provider|endpoint|Too many|Could not/.test(error.message)) {
      throw error;
    }
    throw new Error(humanizeProviderError(null, error instanceof Error ? error.message : undefined));
  }
}
