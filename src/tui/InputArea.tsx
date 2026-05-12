import React, { useState } from "react";
import { Box, Text, useInput } from "ink";

interface InputAreaProps {
  onSubmit: (text: string) => void;
  disabled: boolean;
  prefix?: string;
}

export function InputArea({
  onSubmit,
  disabled,
  prefix = "you> ",
}: InputAreaProps): React.ReactElement {
  const [value, setValue] = useState("");

  useInput(
    (input, key) => {
      if (disabled) return;

      if (key.return) {
        if (value.trim()) {
          onSubmit(value);
          setValue("");
        }
        return;
      }

      if (key.backspace || key.delete) {
        setValue((v) => v.slice(0, -1));
        return;
      }

      if (key.ctrl && input === "u") {
        setValue("");
        return;
      }

      if (!key.ctrl && !key.meta && input) {
        setValue((v) => v + input);
      }
    },
    { isActive: !disabled }
  );

  return (
    <Box>
      <Text color="green" bold>
        {prefix}
      </Text>
      <Text>{disabled ? "" : value}</Text>
      {!disabled && <Text color="gray">_</Text>}
    </Box>
  );
}
