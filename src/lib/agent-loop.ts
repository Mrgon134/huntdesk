import { createId } from "./ids";
import { completeChat, type ChatTurnMessage } from "./llm";
import { describeModel } from "./providers";
import { buildSystemPrompt } from "./system-prompt";
import { executeTool, TOOL_DEFINITIONS, type ToolRuntime } from "./tools";
import type { HuntSession, ModelMeta, ProviderSettings } from "./types";

const MAX_TOOL_ROUNDS = 6;

function toModelMeta(settings: ProviderSettings): ModelMeta {
  const desc = describeModel(settings.model, settings.provider);
  return {
    id: desc.id,
    name: desc.name,
    provider: desc.provider,
    variant: desc.variant,
    type: desc.type,
    typeLabel: desc.typeLabel,
  };
}

export async function runLiveTurn(options: {
  settings: ProviderSettings;
  userText: string;
  session: HuntSession;
  patch: (updater: (current: HuntSession) => HuntSession) => void;
  setDraft: (text: string) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const { settings, userText, patch, setDraft, signal } = options;
  let session = options.session;
  const modelMeta = toModelMeta(settings);

  const history: ChatTurnMessage[] = [
    { role: "system", content: buildSystemPrompt(session.program) },
    ...session.messages.map((message) => ({
      role: message.role,
      content: message.content,
    })),
  ];

  if (!history.some((message) => message.role === "user" && message.content === userText)) {
    history.push({ role: "user", content: userText });
  }

  patch((current) => ({
    ...current,
    timeline: [
      ...current.timeline,
      {
        id: createId("step"),
        title: "Asking the model",
        detail: modelMeta.name || settings.model || "Selected model",
        status: "running",
        createdAt: Date.now(),
      },
    ],
  }));

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    if (signal?.aborted) throw new DOMException("Stopped.", "AbortError");
    let streamed = "";
    setDraft("");
    const result = await completeChat({
      settings,
      messages: history,
      tools: TOOL_DEFINITIONS,
      signal,
      handlers: {
        onText: (chunk) => {
          streamed += chunk;
          setDraft(streamed);
        },
      },
    });

    if (result.toolCalls.length > 0) {
      history.push({
        role: "assistant",
        content: result.text,
        tool_calls: result.toolCalls,
      });

      const runtime: ToolRuntime = {
        get session() {
          return session;
        },
        patch: (updater) => {
          session = updater(session);
          patch(() => session);
        },
      };

      for (const call of result.toolCalls) {
        const output = executeTool(call.function.name, call.function.arguments, runtime);
        history.push({
          role: "tool",
          tool_call_id: call.id,
          content: output,
        });
      }
      setDraft("");
      continue;
    }

    const text = result.text.trim() || streamed.trim() || "I could not produce a reply. Try again.";
    patch((current) => ({
      ...current,
      messages: [
        ...current.messages,
        {
          id: createId("msg"),
          role: "assistant",
          content: text,
          createdAt: Date.now(),
          model: modelMeta,
        },
      ],
      timeline: current.timeline.map((step, index) =>
        index === current.timeline.length - 1 && step.status === "running"
          ? { ...step, status: "done", title: "Reply ready", detail: "The model finished this turn." }
          : step,
      ),
    }));
    setDraft("");
    return;
  }

  patch((current) => ({
    ...current,
    messages: [
      ...current.messages,
      {
        id: createId("msg"),
        role: "assistant",
        content: "I stopped after several tool steps. Review the timeline and ask a follow-up if needed.",
        createdAt: Date.now(),
        model: modelMeta,
      },
    ],
  }));
  setDraft("");
}
