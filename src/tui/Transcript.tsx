import React from "react";
import { Box, Text } from "ink";
import { Markdown } from "./Markdown.js";
import { ToolCallView } from "./ToolCallView.js";
import type { TranscriptEntry, ToolCallEntry } from "./types.js";

interface TranscriptProps {
  entries: TranscriptEntry[];
  toolCalls: ToolCallEntry[];
  streamBuffer: string;
  isStreaming: boolean;
  onToggleToolCall: (id: string) => void;
}

export function Transcript({
  entries,
  toolCalls,
  streamBuffer,
  isStreaming,
  onToggleToolCall,
}: TranscriptProps): React.ReactElement {
  return (
    <Box flexDirection="column" flexGrow={1}>
      {entries.map((entry) => (
        <TranscriptEntryView key={entry.id} entry={entry} />
      ))}
      {toolCalls.map((tc) => (
        <ToolCallView
          key={tc.id}
          toolCall={tc}
          onToggle={() => onToggleToolCall(tc.id)}
        />
      ))}
      {isStreaming && streamBuffer && (
        <Box marginLeft={1}>
          <Markdown>{streamBuffer}</Markdown>
        </Box>
      )}
    </Box>
  );
}

function TranscriptEntryView({
  entry,
}: {
  entry: TranscriptEntry;
}): React.ReactElement {
  const roleColor =
    entry.type === "user"
      ? "green"
      : entry.type === "assistant"
        ? "cyan"
        : entry.type === "system"
          ? "blue"
          : "gray";

  const label =
    entry.type === "user"
      ? "you"
      : entry.type === "assistant"
        ? "deepseek"
        : entry.type;

  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text color={roleColor} bold>
        {label}&gt;
      </Text>
      <Box marginLeft={1}>
        {entry.type === "assistant" ? (
          <Markdown>{entry.content}</Markdown>
        ) : (
          <Text>{entry.content}</Text>
        )}
      </Box>
    </Box>
  );
}
