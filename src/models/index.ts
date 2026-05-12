export interface MessageRequest {
  model: string;
  messages: Message[];
  max_tokens: number;
  system?: SystemPrompt;
  tools?: Tool[];
  tool_choice?: unknown;
  reasoning_effort?: "off" | "low" | "medium" | "high" | "max";
  stream?: boolean;
  temperature?: number;
  top_p?: number;
}

export type SystemPrompt = string | SystemBlock[];

export interface SystemBlock {
  type: string;
  text: string;
  cache_control?: CacheControl;
}

export interface CacheControl {
  type: "ephemeral";
}

export interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content: ContentBlock[];
}

export type ContentBlock =
  | TextBlock
  | ThinkingBlock
  | ToolUseBlock
  | ToolResultBlock;

export interface TextBlock {
  type: "text";
  text: string;
}

export interface ThinkingBlock {
  type: "thinking";
  thinking: string;
}

export interface ToolUseBlock {
  type: "tool_use";
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface ToolResultBlock {
  type: "tool_result";
  tool_use_id: string;
  content: string;
  is_error?: boolean;
}

export interface Tool {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface Usage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface StreamEvent {
  id?: string;
  object?: string;
  choices?: StreamChoice[];
  usage?: Usage;
}

export interface StreamChoice {
  index: number;
  delta?: Delta;
  finish_reason?: string | null;
}

export interface Delta {
  role?: string;
  content?: string | null;
  tool_calls?: DeltaToolCall[];
  reasoning_content?: string | null;
}

export interface DeltaToolCall {
  index: number;
  id?: string;
  type?: string;
  function?: {
    name?: string;
    arguments?: string;
  };
}
