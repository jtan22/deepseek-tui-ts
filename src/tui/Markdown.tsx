import React from "react";
import { Text } from "ink";
import { marked } from "marked";
import { markedTerminal } from "marked-terminal";

marked.use(markedTerminal() as Parameters<typeof marked.use>[0]);

interface MarkdownProps {
  children: string;
}

export function Markdown({ children }: MarkdownProps): React.ReactElement {
  const rendered = marked.parse(children, { async: false }) as string;
  const trimmed = rendered.replace(/\n$/, "");
  return <Text>{trimmed}</Text>;
}
