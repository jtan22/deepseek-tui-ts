import React from "react";
import { Box, Text } from "ink";
import type { AgentMode } from "../core/engine.js";

interface StatusBarProps {
  mode: AgentMode;
  isStreaming: boolean;
  tokenCount?: number;
}

export function StatusBar({
  mode,
  isStreaming,
  tokenCount,
}: StatusBarProps): React.ReactElement {
  const modeColor =
    mode === "yolo" ? "red" : mode === "agent" ? "green" : "blue";

  return (
    <Box borderStyle="single" borderColor="gray" paddingX={1} justifyContent="space-between">
      <Text>
        <Text color={modeColor} bold>
          {mode.toUpperCase()}
        </Text>
        {isStreaming && <Text color="yellow"> streaming...</Text>}
      </Text>
      <Text color="gray">
        {tokenCount !== undefined && `${tokenCount} tokens | `}
        Ctrl+C: cancel | /help
      </Text>
    </Box>
  );
}
