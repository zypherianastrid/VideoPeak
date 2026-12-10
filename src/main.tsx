import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens/index.css";
import "./styles/global.css";
import { App } from "./App";
import { PipWindowApp } from "./features/viewer/PipMiniPlayer";
import { isPipModeUrl } from "./lib/ipc/pip";
import { useLibraryStore } from "./stores/libraryStore";

const pipMode = isPipModeUrl();
if (!pipMode) {
  void useLibraryStore.getState().loadInitial();
}

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found");
}

createRoot(rootEl).render(
  <StrictMode>
    {pipMode ? <PipWindowApp /> : <App />}
  </StrictMode>,
);
