import React from "react";
import ReactDOM from "react-dom/client";
import App from "./entry";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  const reloadKey = "feira-stale-module-reload";
  const lastReload = Number(sessionStorage.getItem(reloadKey) ?? 0);
  if (Date.now() - lastReload > 30_000) {
    sessionStorage.setItem(reloadKey, String(Date.now()));
    window.location.reload();
  }
});

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: "none" });
  });
}
