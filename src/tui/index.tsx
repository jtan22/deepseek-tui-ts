import React from "react";
import { render } from "ink";
import { App } from "./App.js";
import type { Engine, AgentMode } from "../core/engine.js";
import type { SessionStore } from "../session/index.js";

export function startTui(engine: Engine, mode: AgentMode, sessionStore: SessionStore): void {
  render(<App engine={engine} mode={mode} sessionStore={sessionStore} />);
}
