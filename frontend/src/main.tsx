// Global styles first, so feature styles imported by the views come after them (same order as the mockup).
import "./theme/themes.css";
import "./theme/base.css";
import "./theme/raised-boxes.css";
import "./theme/neon-logo.css";
import "./theme/neon-mist.css";
import "./theme/page.css";
import "./theme/phone.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element in index.html");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
