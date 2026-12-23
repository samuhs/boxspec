import "./no-eval.js";
import "@xyflow/react/base.css";
import "./styles.css";
import "./layout.css";
import "./drawing.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.js";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
