import { render } from "@solidjs/web";
import App from "./App";
import { applyTheme, theme } from "./lib/theme";
import "./index.css";

const root = document.querySelector("#root");
if (!root) {
  throw new Error("missing #root element");
}

// Settings is where it is chosen. This only reapplies the remembered choice
applyTheme(theme());
render(() => <App />, root);
