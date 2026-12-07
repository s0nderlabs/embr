import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "allo-font";
import "./styles/tokens.css";
import "./styles/base.css";
import "./chip/chip.css";
import { watchKeyboard } from "./lib/keyboard";

watchKeyboard();

/*
  Two pages live here: the app, and the docs at /docs. Each is loaded only when it is the one
  asked for, so reading the docs never brings the wallet and the market code with it.
*/
const DOCS = /^\/docs(\/|$)/.test(location.pathname);
const page = DOCS ? import("./docs/Docs").then((m) => m.Docs) : import("./App").then((m) => m.App);

void page.then((Page) =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Page />
    </StrictMode>,
  ),
);
