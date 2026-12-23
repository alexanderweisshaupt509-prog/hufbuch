import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { startUpdates } from "./lib/update";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/700.css";
import "./styles.css";

startUpdates();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
