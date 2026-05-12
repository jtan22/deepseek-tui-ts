import React from "react";
import { Box, Text, useInput } from "ink";
import type { ApprovalRequest } from "./types.js";

interface ApprovalPromptProps {
  request: ApprovalRequest;
}

export function ApprovalPrompt({
  request,
}: ApprovalPromptProps): React.ReactElement {
  useInput((input, key) => {
    if (input === "y" || input === "Y") {
      request.resolve(true);
    } else if (input === "n" || input === "N" || key.escape) {
      request.resolve(false);
    }
  });

  const summary = JSON.stringify(request.input).slice(0, 100);

  return (
    <Box
      flexDirection="column"
      borderStyle="single"
      borderColor="yellow"
      paddingX={1}
    >
      <Text color="yellow" bold>
        Tool approval required
      </Text>
      <Text>
        <Text bold>{request.toolName}</Text>
        <Text color="gray">: {summary}</Text>
      </Text>
      <Text color="yellow">
        Allow? (y)es / (n)o
      </Text>
    </Box>
  );
}
