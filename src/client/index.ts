import type { Config } from "../config/index.js";
import type {
  DeltaToolCall,
  Message,
  StreamEvent,
  Tool,
  Usage,
} from "../models/index.js";

export interface StreamCallbacks {
  onToken?: (text: string) => void;
  onThinking?: (text: string) => void;
  onToolCall?: (toolCall: ParsedToolCall) => void;
  onUsage?: (usage: Usage) => void;
  onDone?: () => void;
  onError?: (error: Error) => void;
}

export interface ParsedToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

interface AccumulatedToolCall {
  id: string;
  name: string;
  argumentsJson: string;
}

export class DeepSeekClient {
  private config: Config;
  private abortController: AbortController | null = null;

  constructor(config: Config) {
    this.config = config;
  }

  async streamChat(
    messages: Message[],
    tools: Tool[],
    callbacks: StreamCallbacks,
    signal?: AbortSignal
  ): Promise<void> {
    const body: Record<string, unknown> = {
      model: this.config.model,
      messages: this.formatMessages(messages),
      max_tokens: this.config.maxTokens,
      stream: true,
      temperature: this.config.temperature,
    };

    if (tools.length > 0) {
      body.tools = tools;
      body.tool_choice = "auto";
    }

    this.abortController = new AbortController();
    const effectiveSignal = signal
      ? AbortSignal.any([signal, this.abortController.signal])
      : this.abortController.signal;

    const response = await fetch(this.config.apiEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: effectiveSignal,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(
        `API request failed (${response.status}): ${errorText}`
      );
    }

    if (!response.body) {
      throw new Error("No response body");
    }

    const toolCalls = new Map<number, AccumulatedToolCall>();
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith("data: ")) continue;

          const data = trimmed.slice(6);
          if (data === "[DONE]") {
            this.flushToolCalls(toolCalls, callbacks);
            callbacks.onDone?.();
            return;
          }

          try {
            const event: StreamEvent = JSON.parse(data);
            this.processStreamEvent(event, toolCalls, callbacks);
          } catch {
            // skip malformed SSE lines
          }
        }
      }

      this.flushToolCalls(toolCalls, callbacks);
      callbacks.onDone?.();
    } finally {
      reader.releaseLock();
    }
  }

  cancel(): void {
    this.abortController?.abort();
    this.abortController = null;
  }

  private processStreamEvent(
    event: StreamEvent,
    toolCalls: Map<number, AccumulatedToolCall>,
    callbacks: StreamCallbacks
  ): void {
    if (!event.choices || event.choices.length === 0) {
      if (event.usage) {
        callbacks.onUsage?.(event.usage);
      }
      return;
    }

    for (const choice of event.choices) {
      const delta = choice.delta;
      if (!delta) continue;

      if (delta.content) {
        callbacks.onToken?.(delta.content);
      }

      if (delta.reasoning_content) {
        callbacks.onThinking?.(delta.reasoning_content);
      }

      if (delta.tool_calls) {
        for (const tc of delta.tool_calls) {
          this.accumulateToolCall(tc, toolCalls);
        }
      }
    }
  }

  private accumulateToolCall(
    delta: DeltaToolCall,
    toolCalls: Map<number, AccumulatedToolCall>
  ): void {
    const existing = toolCalls.get(delta.index);

    if (!existing) {
      toolCalls.set(delta.index, {
        id: delta.id ?? "",
        name: delta.function?.name ?? "",
        argumentsJson: delta.function?.arguments ?? "",
      });
    } else {
      if (delta.id) existing.id = delta.id;
      if (delta.function?.name) existing.name += delta.function.name;
      if (delta.function?.arguments)
        existing.argumentsJson += delta.function.arguments;
    }
  }

  private flushToolCalls(
    toolCalls: Map<number, AccumulatedToolCall>,
    callbacks: StreamCallbacks
  ): void {
    for (const [, tc] of toolCalls) {
      if (!tc.id || !tc.name) continue;
      try {
        const args = tc.argumentsJson ? JSON.parse(tc.argumentsJson) : {};
        callbacks.onToolCall?.({ id: tc.id, name: tc.name, arguments: args });
      } catch {
        callbacks.onToolCall?.({
          id: tc.id,
          name: tc.name,
          arguments: { _raw: tc.argumentsJson },
        });
      }
    }
    toolCalls.clear();
  }

  private formatMessages(
    messages: Message[]
  ): Array<Record<string, unknown>> {
    return messages.map((msg) => {
      if (msg.role === "tool") {
        const toolResult = msg.content.find((b) => b.type === "tool_result");
        if (toolResult && toolResult.type === "tool_result") {
          return {
            role: "tool",
            tool_call_id: toolResult.tool_use_id,
            content: toolResult.content,
          };
        }
      }

      const textParts = msg.content
        .filter((b) => b.type === "text")
        .map((b) => (b as { type: "text"; text: string }).text)
        .join("");

      const toolCalls = msg.content
        .filter((b) => b.type === "tool_use")
        .map((b) => {
          const tu = b as {
            type: "tool_use";
            id: string;
            name: string;
            input: Record<string, unknown>;
          };
          return {
            id: tu.id,
            type: "function",
            function: { name: tu.name, arguments: JSON.stringify(tu.input) },
          };
        });

      const result: Record<string, unknown> = {
        role: msg.role,
        content: textParts || null,
      };

      if (toolCalls.length > 0) {
        result.tool_calls = toolCalls;
      }

      return result;
    });
  }
}
