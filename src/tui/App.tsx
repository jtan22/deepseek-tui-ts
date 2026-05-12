import React, { useState, useCallback } from "react";
import { Box, useApp, useInput } from "ink";
import { v4 as uuid } from "uuid";
import { Transcript } from "./Transcript.js";
import { InputArea } from "./InputArea.js";
import { StatusBar } from "./StatusBar.js";
import { ApprovalPrompt } from "./ApprovalPrompt.js";
import type {
  TranscriptEntry,
  ToolCallEntry,
  ApprovalRequest,
} from "./types.js";
import type { Engine, AgentMode, EngineCallbacks } from "../core/engine.js";

interface AppProps {
  engine: Engine;
  mode: AgentMode;
}

export function App({ engine, mode }: AppProps): React.ReactElement {
  const { exit } = useApp();
  const [currentMode, setCurrentMode] = useState<AgentMode>(mode);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamBuffer, setStreamBuffer] = useState("");
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [toolCalls, setToolCalls] = useState<ToolCallEntry[]>([]);
  const [pendingApproval, setPendingApproval] = useState<ApprovalRequest | null>(null);
  const [tokenCount, setTokenCount] = useState<number | undefined>(undefined);

  useInput((input, key) => {
    if (key.ctrl && input === "c") {
      if (isStreaming) {
        engine.cancel();
      } else {
        exit();
      }
    }
  });

  const handleToggleToolCall = useCallback((id: string) => {
    setToolCalls((prev) =>
      prev.map((tc) =>
        tc.id === id ? { ...tc, collapsed: !tc.collapsed } : tc
      )
    );
  }, []);

  const handleSubmit = useCallback(
    async (input: string) => {
      if (input.startsWith("/")) {
        handleCommand(input);
        return;
      }

      setTranscript((prev) => [
        ...prev,
        { id: uuid(), type: "user", content: input, timestamp: Date.now() },
      ]);
      setIsStreaming(true);
      setStreamBuffer("");
      setToolCalls([]);

      const callbacks: EngineCallbacks = {
        onToken: (text) => {
          setStreamBuffer((prev) => prev + text);
        },
        onThinking: (text) => {
          setStreamBuffer((prev) => prev + text);
        },
        onToolStart: (name, toolInput) => {
          const tcId = uuid();
          setToolCalls((prev) => [
            ...prev,
            { id: tcId, name, input: toolInput, collapsed: false },
          ]);
        },
        onToolResult: (name, result, isError) => {
          setToolCalls((prev) => {
            const idx = prev.findLastIndex((tc: ToolCallEntry) => tc.name === name && tc.result === undefined);
            if (idx === -1) return prev;
            const updated = [...prev];
            updated[idx] = { ...updated[idx], result, isError, collapsed: true };
            return updated;
          });
        },
        onUsage: (usage) => {
          setTokenCount(usage.total_tokens);
        },
        onTurnComplete: () => {
          setIsStreaming(false);
          setStreamBuffer((buf) => {
            if (buf) {
              setTranscript((prev) => [
                ...prev,
                { id: uuid(), type: "assistant", content: buf, timestamp: Date.now() },
              ]);
            }
            return "";
          });
        },
        onError: (err) => {
          setTranscript((prev) => [
            ...prev,
            { id: uuid(), type: "system", content: `Error: ${err.message}`, timestamp: Date.now() },
          ]);
          setIsStreaming(false);
        },
        onApprovalNeeded: async (toolName, toolInput) => {
          return new Promise<boolean>((resolve) => {
            setPendingApproval({ toolName, input: toolInput, resolve: (approved) => {
              setPendingApproval(null);
              resolve(approved);
            }});
          });
        },
      };

      try {
        await engine.processUserMessage(input, callbacks);
      } catch (err) {
        setTranscript((prev) => [
          ...prev,
          { id: uuid(), type: "system", content: `Error: ${(err as Error).message}`, timestamp: Date.now() },
        ]);
        setIsStreaming(false);
      }
    },
    [engine]
  );

  const handleCommand = useCallback(
    (input: string) => {
      const parts = input.split(/\s+/);
      const cmd = parts[0];

      switch (cmd) {
        case "/exit":
        case "/quit":
        case "/q":
          exit();
          return;

        case "/mode": {
          const newMode = parts[1] as AgentMode | undefined;
          if (newMode && ["plan", "agent", "yolo"].includes(newMode)) {
            engine.setMode(newMode);
            setCurrentMode(newMode);
            setTranscript((prev) => [
              ...prev,
              { id: uuid(), type: "system", content: `Mode set to: ${newMode}`, timestamp: Date.now() },
            ]);
          } else {
            setTranscript((prev) => [
              ...prev,
              { id: uuid(), type: "system", content: "Usage: /mode <plan|agent|yolo>", timestamp: Date.now() },
            ]);
          }
          return;
        }

        case "/clear":
          setTranscript([]);
          setToolCalls([]);
          return;

        case "/help":
          setTranscript((prev) => [
            ...prev,
            {
              id: uuid(),
              type: "system",
              content: [
                "Commands:",
                "  /mode <plan|agent|yolo>  - Change agent mode",
                "  /clear                   - Clear transcript",
                "  /exit, /quit, /q         - Exit",
                "  /help                    - Show this help",
              ].join("\n"),
              timestamp: Date.now(),
            },
          ]);
          return;

        default:
          setTranscript((prev) => [
            ...prev,
            { id: uuid(), type: "system", content: `Unknown command: ${cmd}. Try /help`, timestamp: Date.now() },
          ]);
      }
    },
    [engine, exit]
  );

  return (
    <Box flexDirection="column" height="100%">
      <Transcript
        entries={transcript}
        toolCalls={toolCalls}
        streamBuffer={streamBuffer}
        isStreaming={isStreaming}
        onToggleToolCall={handleToggleToolCall}
      />
      {pendingApproval && <ApprovalPrompt request={pendingApproval} />}
      <StatusBar mode={currentMode} isStreaming={isStreaming} tokenCount={tokenCount} />
      <InputArea onSubmit={handleSubmit} disabled={isStreaming || !!pendingApproval} />
    </Box>
  );
}
