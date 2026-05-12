import type { AgentMode } from "../core/engine.js";

export interface TranscriptEntry {
  id: string;
  type: "user" | "assistant" | "tool" | "system";
  content: string;
  timestamp: number;
}

export interface ToolCallEntry {
  id: string;
  name: string;
  input: Record<string, unknown>;
  result?: string;
  isError?: boolean;
  collapsed: boolean;
}

export interface ApprovalRequest {
  toolName: string;
  input: Record<string, unknown>;
  resolve: (approved: boolean) => void;
}

export interface AppState {
  mode: AgentMode;
  isStreaming: boolean;
  streamBuffer: string;
  transcript: TranscriptEntry[];
  toolCalls: ToolCallEntry[];
  pendingApproval: ApprovalRequest | null;
  scrollOffset: number;
}
