import { DEFAULT_STORE_SETTINGS } from "./lib/storeData";

export default function PublicPreviewApp() {
  return <main className="shop-shell shop-success-page">
    <header className="shop-topbar">
      <div className="shop-brand">
        <span className="shop-brand-mark" aria-hidden="true">🌿</span>
        <span><strong>{DEFAULT_STORE_SETTINGS.name}</strong><small>Fresquinho, do nosso jeito.</small></span>
      </div>
    </header>
    <section className="shop-success-card">
      <span className="success-check" aria-hidden="true">🌱</span>
      <span className="eyebrow">EM BREVE</span>
      <h1>Estamos preparando nossa vitrine</h1>
      <p>A Feira da Família está chegando à internet. Volte em breve para conhecer a loja.</p>
    </section>
  </main>;
}
