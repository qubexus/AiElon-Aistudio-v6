import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import { registerAskElonServiceWorker } from "./services/pwaOfflineCache";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

try {
  registerAskElonServiceWorker();
} catch (err) {
  console.warn("Service worker initialization skipped:", err);
}
