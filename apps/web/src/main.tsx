import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "allo-font";
import "./styles/tokens.css";
import "./styles/base.css";
import "./chip/chip.css";
import { watchKeyboard } from "./lib/keyboard";

watchKeyboard();

/*
  Three pages live here: the app, the docs at /docs, and one day's evidence at /evidence/<day>/<chip>.
  Each is loaded only when it is the one asked for, so reading the docs or a day's evidence never
  brings the wallet and the market code with it.
*/
const at = location.pathname;
const page = /^\/docs(\/|$)/.test(at)
  ? import("./docs/Docs").then((m) => m.Docs)
  : /^\/evidence\//.test(at)
    ? import("./evidence/Evidence").then((m) => m.Evidence)
    : import("./App").then((m) => m.App);

void page.then((Page) =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Page />
    </StrictMode>,
  ),
);
