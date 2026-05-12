import React from "react";
import { render } from "ink";
import { App } from "./App.js";
import type { Engine, AgentMode } from "../core/engine.js";

export function startTui(engine: Engine, mode: AgentMode): void {
  render(<App engine={engine} mode={mode} />);
}
