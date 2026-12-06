import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens/index.css";
import "./styles/global.css";
import { App } from "./App";
import { useLibraryStore } from "./stores/libraryStore";

void useLibraryStore.getState().loadInitial();

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found");
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
