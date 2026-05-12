import React from "react";
import { Box, Text } from "ink";
import type { ToolCallEntry } from "./types.js";

interface ToolCallViewProps {
  toolCall: ToolCallEntry;
  onToggle: () => void;
}

export function ToolCallView({
  toolCall,
  onToggle: _onToggle,
}: ToolCallViewProps): React.ReactElement {
  const summary =
    toolCall.name === "exec_shell"
      ? (toolCall.input.command as string) ?? ""
      : JSON.stringify(toolCall.input).slice(0, 80);

  const statusIcon = toolCall.result === undefined ? "..." : toolCall.isError ? "x" : "v";
  const statusColor =
    toolCall.result === undefined ? "yellow" : toolCall.isError ? "red" : "green";

  return (
    <Box flexDirection="column" marginLeft={1}>
      <Text>
        <Text color={statusColor}>[{statusIcon}]</Text>{" "}
        <Text color="yellow" bold>
          {toolCall.name}
        </Text>
        <Text color="gray"> {summary}</Text>
      </Text>
      {!toolCall.collapsed && toolCall.result && (
        <Box marginLeft={2} marginTop={0}>
          <Text color={toolCall.isError ? "red" : "gray"} wrap="truncate-end">
            {toolCall.result.slice(0, 500)}
          </Text>
        </Box>
      )}
    </Box>
  );
}
