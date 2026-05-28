import type { Config } from "../config/index.js";
import { DeepSeekClient, type ParsedToolCall } from "../client/index.js";
import type { ContentBlock, Message, Usage } from "../models/index.js";
import { ToolRegistry, createDefaultRegistry } from "../tools/registry.js";
import type { ToolContext } from "../tools/spec.js";
import type { SessionStore } from "../session/index.js";

export type AgentMode = "plan" | "agent" | "yolo";

export interface EngineCallbacks {
  onToken?: (text: string) => void;
  onThinking?: (text: string) => void;
  onToolStart?: (name: string, input: Record<string, unknown>) => void;
  onToolResult?: (name: string, result: string, isError: boolean) => void;
  onUsage?: (usage: Usage) => void;
  onTurnComplete?: () => void;
  onError?: (error: Error) => void;
  onApprovalNeeded?: (
    toolName: string,
    input: Record<string, unknown>
  ) => Promise<boolean>;
}

export interface EngineConfig {
  config: Config;
  mode: AgentMode;
  systemPrompt?: string;
  maxTurns?: number;
  sessionStore?: SessionStore;
  sessionId?: string;
}

export class Engine {
  private client: DeepSeekClient;
  private registry: ToolRegistry;
  private messages: Message[] = [];
  private config: Config;
  private mode: AgentMode;
  private systemPrompt: string;
  private maxTurns: number;
  private toolContext: ToolContext;
  private cancelled = false;
  private sessionStore?: SessionStore;
  private sessionId?: string;

  constructor(engineConfig: EngineConfig) {
    this.config = engineConfig.config;
    this.client = new DeepSeekClient(this.config);
    this.registry = createDefaultRegistry();
    this.mode = engineConfig.mode;
    this.maxTurns = engineConfig.maxTurns ?? 50;
    this.systemPrompt =
      engineConfig.systemPrompt ?? this.buildDefaultSystemPrompt();
    this.toolContext = {
      workspace: this.config.workspace,
      trustMode: this.mode === "yolo",
      autoApprove: this.mode === "yolo",
    };
    this.sessionStore = engineConfig.sessionStore;
    this.sessionId = engineConfig.sessionId;
  }

  async processUserMessage(
    userInput: string,
    callbacks: EngineCallbacks
  ): Promise<void> {
    this.cancelled = false;

    const userMessage: Message = {
      role: "user",
      content: [{ type: "text", text: userInput }],
    };
    this.messages.push(userMessage);
    this.persistMessage(userMessage);

    let turnCount = 0;

    while (turnCount < this.maxTurns && !this.cancelled) {
      turnCount++;

      const pendingToolCalls: ParsedToolCall[] = [];
      let assistantText = "";

      await this.client.streamChat(
        this.buildApiMessages(),
        this.mode === "plan" ? [] : this.registry.toApiTools(),
        {
          onToken: (text) => {
            assistantText += text;
            callbacks.onToken?.(text);
          },
          onThinking: (text) => {
            callbacks.onThinking?.(text);
          },
          onToolCall: (tc) => {
            pendingToolCalls.push(tc);
          },
          onUsage: (usage) => {
            callbacks.onUsage?.(usage);
          },
          onError: (err) => {
            callbacks.onError?.(err);
          },
        }
      );

      if (this.cancelled) break;

      const assistantContent: ContentBlock[] = [];

      if (assistantText) {
        assistantContent.push({ type: "text", text: assistantText });
      }

      for (const tc of pendingToolCalls) {
        assistantContent.push({
          type: "tool_use",
          id: tc.id,
          name: tc.name,
          input: tc.arguments,
        });
      }

      if (assistantContent.length > 0) {
        const assistantMessage: Message = { role: "assistant", content: assistantContent };
        this.messages.push(assistantMessage);
        this.persistMessage(assistantMessage);
      }

      if (pendingToolCalls.length === 0) {
        callbacks.onTurnComplete?.();
        return;
      }

      for (const tc of pendingToolCalls) {
        if (this.cancelled) break;

        if (this.mode === "agent" && callbacks.onApprovalNeeded) {
          const tool = this.registry.get(tc.name);
          if (tool && tool.approvalRequirement !== "none") {
            const approved = await callbacks.onApprovalNeeded(
              tc.name,
              tc.arguments
            );
            if (!approved) {
              const deniedMsg: Message = {
                role: "tool",
                content: [
                  {
                    type: "tool_result",
                    tool_use_id: tc.id,
                    content: "Tool execution denied by user.",
                    is_error: true,
                  },
                ],
              };
              this.messages.push(deniedMsg);
              this.persistMessage(deniedMsg);
              continue;
            }
          }
        }

        callbacks.onToolStart?.(tc.name, tc.arguments);
        const result = await this.registry.execute(
          tc.name,
          tc.arguments,
          this.toolContext
        );
        callbacks.onToolResult?.(tc.name, result.content, result.isError);

        const toolMsg: Message = {
          role: "tool",
          content: [
            {
              type: "tool_result",
              tool_use_id: tc.id,
              content: result.content,
              is_error: result.isError || undefined,
            },
          ],
        };
        this.messages.push(toolMsg);
        this.persistMessage(toolMsg);
      }
    }

    callbacks.onTurnComplete?.();
  }

  cancel(): void {
    this.cancelled = true;
    this.client.cancel();
  }

  getMessages(): Message[] {
    return [...this.messages];
  }

  setMode(mode: AgentMode): void {
    this.mode = mode;
    this.toolContext.autoApprove = mode === "yolo";
    this.toolContext.trustMode = mode === "yolo";
  }

  private buildApiMessages(): Message[] {
    const systemMessage: Message = {
      role: "system",
      content: [{ type: "text", text: this.systemPrompt }],
    };
    return [systemMessage, ...this.messages];
  }

  loadSession(sessionId: string): boolean {
    if (!this.sessionStore) return false;

    const session = this.sessionStore.getSession(sessionId);
    if (!session) return false;

    this.messages = session.messages;
    this.sessionId = session.id;
    this.mode = session.mode;
    this.toolContext.autoApprove = session.mode === "yolo";
    this.toolContext.trustMode = session.mode === "yolo";
    return true;
  }

  getSessionId(): string | undefined {
    return this.sessionId;
  }

  setSessionId(id: string): void {
    this.sessionId = id;
  }

  private persistMessage(message: Message): void {
    if (this.sessionStore && this.sessionId) {
      this.sessionStore.saveMessage(this.sessionId, message);
    }
  }

  private buildDefaultSystemPrompt(): string {
    return `You are DeepSeek, an AI coding assistant running in a terminal.

You have access to tools for:
- Reading and writing files
- Executing shell commands
- Searching code with regex

Current workspace: ${this.config.workspace}
Mode: ${this.mode}

Guidelines:
- Be concise and direct
- Use tools to explore the codebase before making changes
- Always read files before editing them
- Run tests after making changes
- Prefer targeted edits over full file rewrites`;
  }
}
