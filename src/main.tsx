/// <reference types="vite-plugin-pwa/client" />
import React from "react";
import ReactDOM from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

function isPreviewHost(hostname: string): boolean {
  const host = (hostname || "").toLowerCase();
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.startsWith("ais-dev-") ||
    host.startsWith("ais-pre-")
  );
}

function showUpdateAvailableToast(onRefresh: () => void): void {
  if (typeof document === "undefined") return;
  const existing = document.getElementById("ask-elon-sw-update-toast");
  if (existing) existing.remove();

  const bar = document.createElement("div");
  bar.id = "ask-elon-sw-update-toast";
  bar.setAttribute("role", "status");
  bar.style.cssText = [
    "position:fixed",
    "bottom:calc(env(safe-area-inset-bottom,0px) + 84px)",
    "left:50%",
    "transform:translateX(-50%)",
    "z-index:9999",
    "display:flex",
    "align-items:center",
    "gap:12px",
    "padding:10px 14px",
    "border-radius:12px",
    "background:#132B41",
    "color:#F1F5F9",
    "border:1px solid #FF7A18",
    "box-shadow:0 10px 28px rgba(0,0,0,0.4)",
    "font-family:'Plus Jakarta Sans',system-ui,-apple-system,sans-serif",
    "font-size:13px",
    "font-weight:600",
    "max-width:calc(100vw - 32px)",
  ].join(";");

  const label = document.createElement("span");
  label.textContent = "Dostępna nowa wersja – odśwież";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = "Odśwież";
  btn.style.cssText = [
    "padding:6px 12px",
    "border-radius:8px",
    "border:none",
    "background:#FF7A18",
    "color:#0F1A24",
    "font-weight:800",
    "font-size:12px",
    "cursor:pointer",
    "flex-shrink:0",
  ].join(";");
  btn.addEventListener("click", () => {
    bar.remove();
    onRefresh();
  });

  bar.appendChild(label);
  bar.appendChild(btn);
  document.body.appendChild(bar);
}

if (
  typeof window !== "undefined" &&
  typeof navigator !== "undefined" &&
  "serviceWorker" in navigator &&
  !isPreviewHost(window.location.hostname)
) {
  try {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        showUpdateAvailableToast(() => {
          void updateSW(true);
        });
      },
      onOfflineReady() {
        console.info(
          `[Ask Elon PWA] Aplikacja gotowa do pracy offline (wersja ${__APP_VERSION__}, cache ${__SW_CACHE_VERSION__}).`
        );
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        if (navigator.onLine) {
          void registration.update().catch(() => {});
        }
        window.setInterval(() => {
          if (navigator.onLine) {
            void registration.update().catch(() => {});
          }
        }, 60 * 60 * 1000);
      },
      onRegisterError(error) {
        console.warn("[Ask Elon PWA] Błąd rejestracji Service Workera:", error);
      },
    });
  } catch (err) {
    console.warn("[Ask Elon PWA] Rejestracja Service Workera pominięta:", err);
  }
}
