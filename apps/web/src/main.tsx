import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "allo-font";
import "./styles/tokens.css";
import "./styles/base.css";
import "./chip/chip.css";
import { App } from "./App";
import { watchKeyboard } from "./lib/keyboard";

watchKeyboard();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
