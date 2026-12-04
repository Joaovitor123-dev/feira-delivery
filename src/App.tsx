import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";
import {
  currentProductPrice,
  DELIVERY_FEE_STORAGE_KEY,
  EXPENSES_STORAGE_KEY,
  FREE_DELIVERY_STORAGE_KEY,
  isExpenseCategory,
  localDateValue,
  money,
  OFFERS_STORAGE_KEY,
  ORDERS_STORAGE_KEY,
  offerForProduct,
  orderDateTimeLabel,
  PRODUCTS_STORAGE_KEY,
  rankSoldProducts,
  readAppRoute,
  readDeliveryFee,
  readExpenses,
  readFreeDelivery,
  readOffers,
  readOrders,
  readProducts,
  readStoreSettings,
  STORE_SETTINGS_STORAGE_KEY,
  storeInitial,
  storefrontPath,
  tenantStorageKey,
  type Expense,
  type ExpenseCategory,
  type Offer,
  type Order,
  type Product,
  type StoreSettings,
} from "./lib/storeData";

type Page = "Início" | "Produtos" | "Pedidos" | "Ofertas" | "Minha loja" | "Mais" | "Relatórios" | "Financeiro" | "Configurações";
const dashboardPeriodOptions = [
  { value: "today", label: "Hoje" },
  { value: "yesterday", label: "Ontem" },
  { value: "last7days", label: "Últimos 7 dias" },
  { value: "thisMonth", label: "Este mês" },
  { value: "all", label: "Todo o período" },
] as const;
type DashboardPeriod = typeof dashboardPeriodOptions[number]["value"];

function isDashboardPeriod(value: string): value is DashboardPeriod {
  return dashboardPeriodOptions.some((option) => option.value === value);
}

function orderMatchesDashboardPeriod(order: Order, period: DashboardPeriod, now: Date): boolean {
  if (period === "all") return true;
  if (!order.createdAt) return false;

  const createdAt = new Date(order.createdAt);
  if (Number.isNaN(createdAt.getTime())) return false;

  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  if (period === "today") return createdAt >= todayStart && createdAt <= now;

  if (period === "yesterday") {
    const yesterdayStart = new Date(todayStart);
    yesterdayStart.setDate(yesterdayStart.getDate() - 1);
    return createdAt >= yesterdayStart && createdAt < todayStart;
  }

  const rangeStart = new Date(todayStart);
  if (period === "last7days") rangeStart.setDate(rangeStart.getDate() - 6);
  else rangeStart.setDate(1);
  return createdAt >= rangeStart && createdAt <= now;
}

function resizeImage(file: File, maxDimension = 1000, quality = 0.82): Promise<string> {
  if (!file.type.startsWith("image/")) {
    return Promise.reject(new Error("Selecione um arquivo de imagem."));
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Não foi possível ler a imagem selecionada."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("Não foi possível abrir a imagem selecionada."));
      image.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error("Não foi possível preparar a imagem."));
          return;
        }
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
    box: <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="M3 8v9l9 5 9-5V8M12 13v9" /></>,
    bag: <><path d="M5 8h14l-1 13H6L5 8Z" /><path d="M9 8a3 3 0 0 1 6 0" /></>,
    tag: <><path d="M20 13 13 20 3 10V4h6l11 9Z" /><circle cx="7.5" cy="7.5" r=".7" /></>,
    store: <><path d="M3 10h18l-2-6H5l-2 6Z" /><path d="M5 10v10h14V10M9 20v-6h6v6" /><path d="M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" /></>,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6" /></>,
    down: <><path d="m7 10 5 5 5-5" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    chart: <><path d="M3 3v18h18" /><path d="m8 14 4-4 4 3 5-7" /></>,
    leaf: <><path d="M20 4c-9 0-15 4-15 11a5 5 0 0 0 5 5c7 0 11-6 10-16Z" /><path d="M4 21c3-5 6-8 12-11" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 1.1 1.8-1.8 3.1-2.1-.4a8 8 0 0 1-1.8 1l-.8 1.9h-3.6l-.8-1.9a8 8 0 0 1-1.8-1l-2.1.4-1.8-3.1L5 15a8 8 0 0 1 0-2l-1.1-1.8 1.8-3.1 2.1.4a8 8 0 0 1 1.8-1l.8-1.9H14l.8 1.9a8 8 0 0 1 1.8 1l2.1-.4 1.8 3.1-1.1 1.8a8 8 0 0 1 0 2Z" /></>,
    external: <><path d="M14 3h7v7M10 14 21 3" /><path d="M19 13v7H4V5h7" /></>,
    trash: <><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /><path d="M10 11v5M14 11v5" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] ?? paths.leaf}</svg>;
}

function App() {
  const { tenantSlug, isCustomerStore } = readAppRoute();
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState("");
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [page, setPage] = useState<Page>("Início");
  const [products, setProducts] = useState<Product[]>(() => readProducts(tenantSlug));
  const [orders, setOrders] = useState<Order[]>(() => readOrders(tenantSlug));
  const [expenses, setExpenses] = useState<Expense[]>(() => readExpenses(tenantSlug));
  const [offers, setOffers] = useState<Offer[]>(() => readOffers(tenantSlug));
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(() => readStoreSettings(tenantSlug));
  const [deliveryFee, setDeliveryFee] = useState(() => readDeliveryFee(tenantSlug));
  const [freeDelivery, setFreeDelivery] = useState(() => readFreeDelivery(tenantSlug));
  const [category, setCategory] = useState("Todos");
  const [query, setQuery] = useState("");
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [productName, setProductName] = useState("");
  const [productPrice, setProductPrice] = useState("");
  const [productUnit, setProductUnit] = useState("kg");
  const [productCategory, setProductCategory] = useState("Frutas");
  const [productStock, setProductStock] = useState("0");
  const [productImage, setProductImage] = useState("");
  const [toast, setToast] = useState("");

  useEffect(() => {
    if (isCustomerStore || !supabase) return;

    let active = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setAuthReady(true);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setAuthError(error.message);
      setSession(data.session);
      setAuthReady(true);
    }).catch((error: unknown) => {
      if (!active) return;
      console.error("Não foi possível validar a sessão do responsável.", error);
      setAuthError(error instanceof Error ? error.message : "Não foi possível validar a sessão.");
      setAuthReady(true);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [isCustomerStore]);

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase) return;

    setIsSigningIn(true);
    setAuthError("");
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPassword,
      });
      if (error) throw error;
      setSession(data.session);
      setLoginPassword("");
    } catch (error) {
      console.error("Não foi possível entrar no painel do lojista.", error);
      setAuthError(error instanceof Error ? error.message : "Não foi possível entrar. Confira seus dados e tente novamente.");
    } finally {
      setIsSigningIn(false);
    }
  };

  const signOut = async () => {
    if (!supabase) return;
    setAuthError("");
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setSession(null);
    } catch (error) {
      console.error("Não foi possível encerrar a sessão do responsável.", error);
      setToast("Não foi possível encerrar a sessão. Tente novamente.");
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(tenantStorageKey(PRODUCTS_STORAGE_KEY, tenantSlug), JSON.stringify(products));
    } catch (error) {
      console.error("Não foi possível salvar o catálogo local.", error);
      setToast("Não foi possível salvar. Remova a foto ou escolha uma imagem menor.");
    }
  }, [products, tenantSlug]);

  useEffect(() => {
    try {
      localStorage.setItem(tenantStorageKey(ORDERS_STORAGE_KEY, tenantSlug), JSON.stringify(orders));
    } catch (error) {
      console.error("Não foi possível salvar os pedidos locais.", error);
      setToast("Não foi possível salvar o pedido neste dispositivo.");
    }
  }, [orders, tenantSlug]);

  useEffect(() => {
    try {
      localStorage.setItem(tenantStorageKey(EXPENSES_STORAGE_KEY, tenantSlug), JSON.stringify(expenses));
    } catch (error) {
      console.error("Não foi possível salvar as despesas locais.", error);
      setToast("Não foi possível salvar as despesas neste dispositivo.");
    }
  }, [expenses, tenantSlug]);

  useEffect(() => {
    try {
      localStorage.setItem(tenantStorageKey(OFFERS_STORAGE_KEY, tenantSlug), JSON.stringify(offers));
    } catch (error) {
      console.error("Não foi possível salvar as ofertas locais.", error);
      setToast("Não foi possível salvar as ofertas neste dispositivo.");
    }
  }, [offers, tenantSlug]);

  useEffect(() => {
    try {
      localStorage.setItem(tenantStorageKey(DELIVERY_FEE_STORAGE_KEY, tenantSlug), String(deliveryFee));
    } catch (error) {
      console.error("Não foi possível salvar a taxa de entrega local.", error);
      setToast("Não foi possível salvar a taxa de entrega.");
    }
  }, [deliveryFee, tenantSlug]);

  useEffect(() => {
    try {
      localStorage.setItem(tenantStorageKey(FREE_DELIVERY_STORAGE_KEY, tenantSlug), String(freeDelivery));
    } catch (error) {
      console.error("Não foi possível salvar a opção de entrega grátis.", error);
      setToast("Não foi possível salvar a opção de entrega.");
    }
  }, [freeDelivery, tenantSlug]);

  useEffect(() => {
    try {
      localStorage.setItem(tenantStorageKey(STORE_SETTINGS_STORAGE_KEY, tenantSlug), JSON.stringify(storeSettings));
    } catch (error) {
      console.error("Não foi possível salvar as configurações locais da loja.", error);
      setToast("Não foi possível salvar as configurações.");
    }
  }, [storeSettings, tenantSlug]);

  useEffect(() => {
    const handlePopState = () => window.location.reload();
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const filteredProducts = useMemo(() => products.filter((product) => {
    const matchesCategory = category === "Todos" || product.category === category;
    const matchesQuery = product.name.toLocaleLowerCase("pt-BR").includes(query.toLocaleLowerCase("pt-BR"));
    return matchesCategory && matchesQuery;
  }), [category, products, query]);

  const navigate = (nextPage: Page) => {
    setPage(nextPage);
    setQuery("");
  };

  const saveStoreSettings = (nextSettings: StoreSettings) => {
    setStoreSettings({
      name: nextSettings.name.trim(),
      description: nextSettings.description.trim(),
      whatsapp: nextSettings.whatsapp.trim(),
      pixKey: nextSettings.pixKey.trim(),
      openingHours: nextSettings.openingHours.trim(),
    });
    setToast("Configurações salvas neste dispositivo.");
  };

  const toggleProduct = (id: number) => {
    const target = products.find((product) => product.id === id);
    if (!target || target.stock === 0) return;
    setProducts((current) => current.map((product) => product.id === id ? { ...product, available: !product.available } : product));
  };

  const openNewProduct = () => {
    setEditingProduct(null);
    setProductName("");
    setProductPrice("");
    setProductUnit("kg");
    setProductCategory("Frutas");
    setProductStock("0");
    setProductImage("");
    setShowProductForm(true);
  };

  const openEditProduct = (product: Product) => {
    setEditingProduct(product);
    setProductName(product.name);
    setProductPrice(String(product.price).replace(".", ","));
    setProductUnit(product.unit);
    setProductCategory(product.category);
    setProductStock(String(product.stock));
    setProductImage(product.image ?? "");
    setShowProductForm(true);
  };

  const chooseProductImage = async (file?: File) => {
    if (!file) return;
    try {
      setProductImage(await resizeImage(file));
    } catch (error) {
      console.error("Não foi possível processar a foto do produto.", error);
      setToast(error instanceof Error ? error.message : "Não foi possível carregar essa imagem.");
    }
  };

  const addProduct = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const price = Number(productPrice.replace(",", "."));
    const stock = Number(productStock);
    if (!productName.trim() || !Number.isFinite(price) || price <= 0 || !Number.isInteger(stock) || stock < 0) {
      setToast("Informe nome, preço e estoque válidos.");
      return;
    }
    if (editingProduct) {
      setProducts((current) => current.map((product) => product.id === editingProduct.id
        ? { ...product, name: productName.trim(), category: productCategory, price, unit: productUnit, stock, image: productImage || undefined, available: stock === 0 ? false : product.available }
        : product));
      setShowProductForm(false);
      setEditingProduct(null);
      setToast("Produto atualizado neste dispositivo.");
      return;
    }
    const product: Product = {
      id: Date.now(),
      name: productName.trim(),
      category: productCategory,
      price,
      unit: productUnit,
      stock,
      available: stock > 0,
      emoji: "🥕",
      color: "orange",
      image: productImage || undefined,
    };
    setProducts((current) => [product, ...current]);
    setProductName("");
    setProductPrice("");
    setProductStock("0");
    setProductImage("");
    setShowProductForm(false);
    setToast("Produto adicionado neste dispositivo.");
  };

  const duplicateProduct = (product: Product) => {
    setProducts((current) => [{
      ...product,
      id: Date.now(),
      name: `${product.name} (cópia)`,
      stock: 0,
      available: false,
    }, ...current]);
    setToast("Cópia criada sem estoque; atualize antes de disponibilizar.");
  };

  const deleteProduct = (product: Product) => {
    if (!window.confirm(`Excluir "${product.name}" deste dispositivo?`)) return;
    setProducts((current) => current.filter((item) => item.id !== product.id));
    setOffers((current) => current.filter((offer) => offer.productId !== product.id));
    setToast("Produto excluído deste dispositivo.");
  };

  const saveOffer = (offer: Offer) => {
    setOffers((current) => {
      const exists = current.some((item) => item.id === offer.id);
      return exists
        ? current.map((item) => item.id === offer.id ? offer : item)
        : [offer, ...current];
    });
    setToast("Oferta salva neste dispositivo.");
  };

  const toggleOffer = (offerId: string) => {
    setOffers((current) => current.map((offer) => offer.id === offerId ? { ...offer, active: !offer.active } : offer));
  };

  const deleteOffer = (offerId: string) => {
    setOffers((current) => current.filter((offer) => offer.id !== offerId));
    setToast("Oferta removida.");
  };

  const addExpense = (details: Omit<Expense, "id">) => {
    setExpenses((current) => [{ ...details, id: crypto.randomUUID() }, ...current]);
    setToast("Despesa registrada.");
  };

  const deleteExpense = (expenseId: string) => {
    setExpenses((current) => current.filter((expense) => expense.id !== expenseId));
    setToast("Despesa removida.");
  };

  const advanceOrder = (orderId: string) => {
    setOrders((current) => current.map((order) => {
      if (order.id !== orderId) return order;
      const next: Order["status"] = order.status === "Recebido"
        ? "Em preparo"
        : order.status === "Em preparo"
          ? order.fulfillment === "Retirada" ? "Pronto para retirada" : "Saiu para entrega"
          : "Concluído";
      return { ...order, status: next };
    }));
    setToast("Status do pedido atualizado.");
  };

  const openCustomerStore = () => {
    window.open(storefrontPath(tenantSlug), "_blank", "noopener,noreferrer");
  };

  const placeOrder = (details: {
    customer: string;
    phone: string;
    fulfillment: "Entrega" | "Retirada";
    address: string;
    payment: string;
    receiptData?: string;
    receiptName?: string;
    lines: { productId: number; quantity: number }[];
  }) => {
    const checkedLines = details.lines.map((line) => {
      const product = products.find((item) => item.id === line.productId);
      if (!product || !product.available || line.quantity <= 0 || line.quantity > product.stock) return null;
      return { product, quantity: line.quantity };
    });
    if (checkedLines.some((line) => line === null)) {
      setToast("A disponibilidade de um produto mudou. Revise seu carrinho.");
      return null;
    }

    const validLines = checkedLines.filter((line): line is NonNullable<typeof line> => line !== null);
    const subtotal = validLines.reduce((sum, line) => sum + currentProductPrice(line.product, offers) * line.quantity, 0);
    const fee = details.fulfillment === "Entrega" && !freeDelivery ? deliveryFee : 0;
    const createdAt = new Date();
    const newOrder: Order = {
      id: `#${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      customer: details.customer.trim(),
      phone: details.phone.trim(),
      time: `Hoje às ${createdAt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`,
      createdAt: createdAt.toISOString(),
      items: validLines.length,
      subtotal,
      deliveryFee: fee,
      total: subtotal + fee,
      status: "Recebido",
      fulfillment: details.fulfillment,
      address: details.address.trim(),
      payment: details.payment,
      ...(details.receiptData ? { receiptData: details.receiptData } : {}),
      ...(details.receiptName ? { receiptName: details.receiptName } : {}),
      lines: validLines.map(({ product, quantity }) => ({
        name: product.name,
        quantity,
        unit: product.unit,
        unitPrice: currentProductPrice(product, offers),
      })),
    };

    setProducts((current) => current.map((product) => {
      const orderedLine = validLines.find((line) => line.product.id === product.id);
      if (!orderedLine) return product;
      const remainingStock = Math.max(0, product.stock - orderedLine.quantity);
      return { ...product, stock: remainingStock, available: remainingStock > 0 && product.available };
    }));
    setOrders((current) => [newOrder, ...current]);
    return newOrder;
  };

  if (isCustomerStore) {
    return <CustomerStore products={products} offers={offers} deliveryFee={deliveryFee} freeDelivery={freeDelivery} storeSettings={storeSettings} onPlaceOrder={placeOrder} />;
  }

  if (supabase && !authReady) {
    return <div className="auth-page"><div className="auth-card auth-loading" role="status"><span className="auth-brand-mark"><Icon name="leaf" size={22} /></span><strong>Verificando acesso...</strong></div></div>;
  }

  if (supabase && !session) {
    return <AdminLogin email={loginEmail} password={loginPassword} error={authError} isSubmitting={isSigningIn} storeName={storeSettings.name} storePath={storefrontPath(tenantSlug)} onEmailChange={setLoginEmail} onPasswordChange={setLoginPassword} onSubmit={signIn} />;
  }

  const accountEmail = session?.user.email ?? (supabase ? "Responsável" : "Prévia local");
  const accountInitial = session?.user.email?.charAt(0).toLocaleUpperCase("pt-BR") ?? "P";

  const navigation: { name: Page; icon: string }[] = [
    { name: "Início", icon: "home" },
    { name: "Produtos", icon: "box" },
    { name: "Pedidos", icon: "bag" },
    { name: "Ofertas", icon: "tag" },
    { name: "Minha loja", icon: "store" },
    { name: "Mais", icon: "more" },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); navigate("Início"); }}>
          <span className="brand-mark"><Icon name="leaf" size={23} /></span>
          <span className="brand-copy"><strong>feira<span>delivery</span></strong><small>Painel do lojista</small></span>
        </a>
        <div className="store-switcher">
          <div className="store-avatar">{storeInitial(storeSettings.name)}</div>
          <div className="store-copy"><strong>{storeSettings.name}</strong><small>Plano Inicial</small></div>
          <Icon name="down" size={16} />
        </div>
        <p className="nav-caption">MENU PRINCIPAL</p>
        <nav className="side-nav" aria-label="Navegação principal">
          {navigation.map((item) => (
            <button key={item.name} className={`nav-item ${page === item.name || (item.name === "Mais" && (page === "Relatórios" || page === "Financeiro" || page === "Configurações")) ? "active" : ""}`} onClick={() => navigate(item.name)}>
              <Icon name={item.icon} /><span>{item.name}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card"><span className="help-icon">?</span><strong>Precisa de ajuda?</strong><p>Estamos aqui para você.</p><button onClick={() => setToast("O suporte ficará disponível após a configuração da conta.")}>Falar com suporte <Icon name="arrow" size={15} /></button></div>
          <div className="profile-row"><div className="profile-avatar">{accountInitial}</div><div><strong>{accountEmail}</strong><small>Responsável</small></div></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><span>Painel</span><b>/</b><strong>{page}</strong></div>
          <div className="top-actions">
            <button className="store-link" onClick={openCustomerStore}><Icon name="external" size={16} /> Ver minha loja</button>
            {session && <button className="logout-button" onClick={() => { void signOut(); }}>Sair</button>}
            <button className="icon-button notification-button" aria-label="Notificações" onClick={() => setToast("Você está em dia! Nenhuma notificação nova.")}><Icon name="bell" /><i /></button>
            <div className="top-avatar">{accountInitial}</div>
          </div>
        </header>

        <div className="page-content">
          {!supabase && <div className="preview-mode-notice" role="status"><strong>Modo de prévia:</strong> painel sem login, disponível para você testar. A proteção será ativada quando configurar o Supabase.</div>}
          {page === "Início" && <Dashboard products={products} orders={orders} onNavigate={navigate} onAdvance={advanceOrder} />}
          {page === "Produtos" && <ProductsPage products={filteredProducts} allProducts={products} category={category} query={query} setCategory={setCategory} setQuery={setQuery} onToggle={toggleProduct} onAdd={openNewProduct} onEdit={openEditProduct} onDuplicate={duplicateProduct} onDelete={deleteProduct} />}
          {page === "Pedidos" && <OrdersPage orders={orders} onAdvance={advanceOrder} />}
          {page === "Ofertas" && <OffersPage products={products} offers={offers} onSave={saveOffer} onToggle={toggleOffer} onDelete={deleteOffer} onNavigate={navigate} onToast={setToast} />}
          {page === "Minha loja" && <StorePage deliveryFee={deliveryFee} freeDelivery={freeDelivery} settings={storeSettings} tenantSlug={tenantSlug} onDeliveryFeeChange={setDeliveryFee} onFreeDeliveryChange={setFreeDelivery} onOpenStore={openCustomerStore} onSaveSettings={saveStoreSettings} onToast={setToast} />}
          {page === "Mais" && <MorePage onNavigate={navigate} onToast={setToast} />}
          {page === "Relatórios" && <ReportsPage orders={orders} />}
          {page === "Financeiro" && <FinancePage orders={orders} expenses={expenses} onAddExpense={addExpense} onDeleteExpense={deleteExpense} onToast={setToast} />}
          {page === "Configurações" && <SettingsPage settings={storeSettings} onSave={saveStoreSettings} />}
        </div>
      </main>

      <nav className="mobile-nav" aria-label="Navegação mobile">
        {navigation.map((item) => <button key={item.name} className={page === item.name || (item.name === "Mais" && (page === "Relatórios" || page === "Financeiro" || page === "Configurações")) ? "active" : ""} onClick={() => navigate(item.name)}><Icon name={item.icon} size={21} /><span>{item.name}</span></button>)}
      </nav>

      {showProductForm && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowProductForm(false); }}>
        <form className="product-modal" onSubmit={addProduct}>
          <div className="modal-heading"><div><span className="eyebrow">CATÁLOGO</span><h2>{editingProduct ? "Editar produto" : "Novo produto"}</h2></div><button type="button" className="close-button" onClick={() => setShowProductForm(false)} aria-label="Fechar">×</button></div>
          <div className="photo-field"><span className="photo-label">Foto do produto</span><div className="photo-picker-row">{productImage ? <img className="photo-preview" src={productImage} alt="Prévia da foto do produto" /> : <span className="photo-placeholder">🖼️</span>}<div className="photo-picker-copy"><strong>{productImage ? "Foto selecionada" : "Escolha uma foto da galeria"}</strong><small>JPG, PNG ou outro formato de imagem</small><label className="photo-picker-button">{productImage ? "Trocar foto" : "Selecionar foto"}<input type="file" accept="image/*" onChange={(event) => { void chooseProductImage(event.target.files?.[0]); event.target.value = ""; }} /></label></div>{productImage && <button className="remove-photo" type="button" onClick={() => setProductImage("")}>Remover</button>}</div></div>
          <label>Nome do produto<input autoFocus value={productName} onChange={(event) => setProductName(event.target.value)} placeholder="Ex.: Maçã fuji" /></label>
          <div className="form-grid"><label>Preço<input inputMode="decimal" value={productPrice} onChange={(event) => setProductPrice(event.target.value)} placeholder="0,00" /></label><label>Unidade<select value={productUnit} onChange={(event) => setProductUnit(event.target.value)}><option>kg</option><option>gramas</option><option>un.</option><option>dúzia</option><option>bandeja</option><option>pacote</option><option>litro</option><option>caixa</option></select></label><label>Categoria<select value={productCategory} onChange={(event) => setProductCategory(event.target.value)}><option>Frutas</option><option>Verduras</option><option>Legumes</option><option>Mercearia</option></select></label><label>Estoque<input type="number" min="0" step="1" value={productStock} onChange={(event) => setProductStock(event.target.value)} /></label></div>
          <p className="form-note">O produto será salvo apenas neste dispositivo nesta versão inicial.</p>
          <div className="modal-actions"><button type="button" className="button-secondary" onClick={() => setShowProductForm(false)}>Cancelar</button><button type="submit" className="button-primary">{editingProduct ? "Salvar alterações" : "Adicionar produto"}</button></div>
        </form>
      </div>}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function AdminLogin({ email, password, error, isSubmitting, storeName, storePath, onEmailChange, onPasswordChange, onSubmit }: {
  email: string;
  password: string;
  error: string;
  isSubmitting: boolean;
  storeName: string;
  storePath: string;
  onEmailChange: (email: string) => void;
  onPasswordChange: (password: string) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
}) {
  return <main className="auth-page">
    <section className="auth-card">
      <span className="auth-brand-mark"><Icon name="leaf" size={22} /></span>
      <span className="eyebrow">ÁREA RESTRITA</span>
      <h1>Entrar no painel</h1>
      <p>Acesso exclusivo para quem administra {storeName}.</p>
      <form className="auth-form" onSubmit={onSubmit}>
        <label>E-mail<input type="email" autoComplete="username" required value={email} onChange={(event) => onEmailChange(event.target.value)} placeholder="voce@email.com" /></label>
        <label>Senha<input type="password" autoComplete="current-password" required value={password} onChange={(event) => onPasswordChange(event.target.value)} placeholder="Sua senha" /></label>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="button-primary auth-submit" type="submit" disabled={isSubmitting}>{isSubmitting ? "Entrando..." : "Entrar"}</button>
      </form>
      <a className="auth-public-link" href={storePath}>Sou cliente: abrir a loja pública</a>
    </section>
  </main>;
}

function Dashboard({ products, orders, onNavigate, onAdvance }: { products: Product[]; orders: Order[]; onNavigate: (page: Page) => void; onAdvance: (id: string) => void }) {
  const [period, setPeriod] = useState<DashboardPeriod>("today");
  const lowStock = products.filter((product) => product.stock <= 3).length;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const now = new Date();
  const today = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long" }).format(now);
  const periodLabel = dashboardPeriodOptions.find((option) => option.value === period)?.label ?? "Hoje";
  const periodOrders = orders.filter((order) => orderMatchesDashboardPeriod(order, period, now));
  const sales = periodOrders.reduce((total, order) => total + order.total, 0);
  const bestSellers = rankSoldProducts(periodOrders).slice(0, 3);
  const salesLabel = period === "today" ? "Vendas de hoje"
    : period === "yesterday" ? "Vendas de ontem"
      : period === "last7days" ? "Vendas nos últimos 7 dias"
        : period === "thisMonth" ? "Vendas deste mês" : "Vendas registradas";
  const orderNote = period === "today" ? "Pedidos de hoje"
    : period === "yesterday" ? "Pedidos de ontem"
      : period === "all" ? "Todos os pedidos registrados" : "No período selecionado";
  const kpis = [
    { label: salesLabel, value: money(sales), icon: "chart", tone: "mint", note: periodOrders.length ? `${periodOrders.length} pedido(s) no período` : "Nenhuma venda no período" },
    { label: "Pedidos recebidos", value: String(periodOrders.length), icon: "bag", tone: "lavender", note: orderNote },
    { label: "Em preparação", value: String(periodOrders.filter((order) => order.status === "Em preparo").length), icon: "clock", tone: "peach", note: "Pedidos em andamento no período" },
    { label: "Estoque baixo", value: String(lowStock), icon: "box", tone: "blue", note: "Produtos para repor" },
  ];
  return <>
    <section className="welcome-row"><div><span className="eyebrow">{today.toLocaleUpperCase("pt-BR")}</span><h1>{greeting}, João <span>{hour < 18 ? "☀️" : "🌙"}</span></h1><p>Resumo da sua loja: {periodLabel.toLocaleLowerCase("pt-BR")}.</p></div><button className="button-primary" onClick={() => onNavigate("Produtos")}><Icon name="plus" size={18} /> Adicionar produto</button></section>
    <section className="store-banner"><div className="banner-art"><div className="art-sun" /><span className="art-fruit fruit-one">🍊</span><span className="art-fruit fruit-two">🍐</span><span className="art-fruit fruit-three">🥑</span><span className="art-leaf leaf-one">⌁</span><span className="art-leaf leaf-two">⌁</span></div><div className="banner-copy"><span className="banner-label"><i /> SUA LOJA ESTÁ ABERTA</span><h2>Um dia fresquinho<br />começa por aqui.</h2><p>Continue cuidando bem da sua loja. Seus clientes agradecem! 🌿</p><button onClick={() => onNavigate("Minha loja")}>Ver minha loja <Icon name="arrow" size={16} /></button></div><div className="banner-sparkle">✳</div></section>
    <div className="section-heading kpi-heading"><div><h2>Visão geral</h2><p>Desempenho no período selecionado</p></div><label className="date-filter"><select aria-label="Período da visão geral" value={period} onChange={(event) => { if (isDashboardPeriod(event.currentTarget.value)) setPeriod(event.currentTarget.value); }}>{dashboardPeriodOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select><Icon name="down" size={15} /></label></div>
    <section className="kpi-grid">{kpis.map((kpi) => <article className="kpi-card" key={kpi.label}><div className="kpi-top"><span>{kpi.label}</span><span className={`kpi-icon ${kpi.tone}`}><Icon name={kpi.icon} size={18} /></span></div><strong className="kpi-value">{kpi.value}</strong><div className="kpi-foot"><span>{kpi.note}</span></div></article>)}</section>
    <section className="dashboard-grid">
      <article className="panel orders-panel"><div className="panel-heading"><div><h2>Pedidos recentes</h2><p>Fique de olho no que está chegando</p></div><button className="text-button" onClick={() => onNavigate("Pedidos")}>Ver todos <Icon name="arrow" size={15} /></button></div>{periodOrders.length ? <div className="orders-list">{periodOrders.slice(0, 3).map((order) => <OrderRow key={order.id} order={order} onAdvance={onAdvance} />)}</div> : <div className="dashboard-empty"><span>🛍️</span><strong>{orders.length === 0 ? "Nenhum pedido ainda" : "Nenhum pedido neste período"}</strong><p>{orders.length === 0 ? "Os novos pedidos aparecerão aqui." : "Selecione outro período para consultar pedidos."}</p></div>}</article>
      <article className="panel best-sellers"><div className="panel-heading"><div><h2>Mais vendidos</h2><p>Seus produtos em destaque</p></div></div>{bestSellers.length ? bestSellers.map((product) => {
        const catalogProduct = products.find((item) => item.name === product.name && item.unit === product.unit);
        return <div className="seller-row" key={`${product.name}-${product.unit}`}>{catalogProduct?.image ? <img className="product-thumb product-photo" src={catalogProduct.image} alt="" /> : <span className={`product-thumb ${catalogProduct?.color ?? "green"}`}>{catalogProduct?.emoji ?? "🌿"}</span>}<span className="seller-details"><strong>{product.name}</strong><small>{product.quantity.toLocaleString("pt-BR")} {product.unit} vendidos</small></span><span className="seller-stats"><strong>{money(product.revenue)}</strong><small>Faturamento</small></span></div>;
      }) : <div className="dashboard-empty"><span>🌱</span><strong>{orders.length === 0 ? "Sem produtos vendidos ainda" : "Sem vendas neste período"}</strong><p>{orders.length === 0 ? "Quando as vendas começarem, você verá os destaques aqui." : "Selecione outro período para consultar os produtos vendidos."}</p></div>}</article>
    </section>
    {products.length === 0 && <section className="empty-start-card"><span>🥬</span><div><strong>Sua loja está pronta para começar</strong><p>Cadastre seus produtos para montar sua vitrine.</p></div><button onClick={() => onNavigate("Produtos")}>Adicionar primeiro produto <Icon name="arrow" size={15} /></button></section>}
  </>;
}

function OrderRow({ order, onAdvance }: { order: Order; onAdvance: (id: string) => void }) {
  const [showReceipt, setShowReceipt] = useState(false);
  const statusClass = order.status.toLowerCase().replaceAll(" ", "-");
  const nextLabel: Record<Order["status"], string> = { Recebido: "Aceitar", "Em preparo": order.fulfillment === "Retirada" ? "Pronto p/ retirada" : "Pronto", "Saiu para entrega": "Concluir", "Pronto para retirada": "Concluir retirada", Concluído: "Concluído" };
  return <>
    <div className="order-row">
      <div className="order-number"><strong>{order.id}</strong><small>{orderDateTimeLabel(order)}</small></div>
      <div className="order-customer">
        <span className="customer-avatar">{order.customer.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span>
        <span><strong>{order.customer}</strong><small>{order.items} {order.items === 1 ? "item" : "itens"} · {order.fulfillment}{order.receiptData && <> · <button type="button" className="order-receipt-dashboard" onClick={() => setShowReceipt(true)}>Ver comprovante Pix</button></>}</small></span>
      </div>
      <strong className="order-total">{money(order.total)}</strong>
      <span className={`status-pill ${statusClass}`}><i />{order.status}</span>
      <button className="order-action" disabled={order.status === "Concluído"} onClick={() => onAdvance(order.id)}>{nextLabel[order.status]}</button>
    </div>
    {showReceipt && order.receiptData && <ReceiptModal order={order} onClose={() => setShowReceipt(false)} />}
  </>;
}

function ReceiptViewer({ order, className }: { order: Order; className?: string }) {
  const [showReceipt, setShowReceipt] = useState(false);
  if (!order.receiptData) return null;
  return <>
    <button type="button" className={className ?? "receipt-view-button"} onClick={() => setShowReceipt(true)}>Ver comprovante</button>
    {showReceipt && <ReceiptModal order={order} onClose={() => setShowReceipt(false)} />}
  </>;
}

function ReceiptModal({ order, onClose }: { order: Order; onClose: () => void }) {
  if (!order.receiptData) return null;
  return <div className="receipt-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="receipt-modal" role="dialog" aria-modal="true" aria-label={`Comprovante Pix do pedido ${order.id}`}>
      <div className="receipt-modal-heading"><div><strong>Comprovante Pix</strong><small>{order.id} · {order.receiptName || "Imagem enviada pelo cliente"}</small></div><button type="button" className="close-button" onClick={onClose} aria-label="Fechar comprovante">×</button></div>
      <img className="receipt-modal-image" src={order.receiptData} alt={`Comprovante Pix enviado para o pedido ${order.id}`} />
    </section>
  </div>;
}

function ProductsPage({ products, allProducts, category, query, setCategory, setQuery, onToggle, onAdd, onEdit, onDuplicate, onDelete }: { products: Product[]; allProducts: Product[]; category: string; query: string; setCategory: (value: string) => void; setQuery: (value: string) => void; onToggle: (id: number) => void; onAdd: () => void; onEdit: (product: Product) => void; onDuplicate: (product: Product) => void; onDelete: (product: Product) => void }) {
  const categories = ["Todos", ...new Set(allProducts.map((product) => product.category))];
  return <><section className="page-title-row"><div><span className="eyebrow">SEU CATÁLOGO</span><h1>Produtos <span className="title-count">{allProducts.length}</span></h1><p>Organize sua vitrine e mantenha tudo fresquinho.</p></div><button className="button-primary" onClick={onAdd}><Icon name="plus" size={18} /> Novo produto</button></section>{allProducts.length > 0 && <div className="product-toolbar"><label className="search-field"><Icon name="search" size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar produto..." /></label><div className="filter-chips">{categories.map((item) => <button key={item} className={category === item ? "selected" : ""} onClick={() => setCategory(item)}>{item}</button>)}</div></div>}<section className="panel product-table">{allProducts.length > 0 && <div className="product-table-head"><span>PRODUTO</span><span>CATEGORIA</span><span>PREÇO</span><span>ESTOQUE</span><span>DISPONÍVEL</span><span /></div>}{products.length === 0 && <div className="empty-state"><span>{allProducts.length === 0 ? "🧺" : "🔎"}</span><strong>{allProducts.length === 0 ? "Sua vitrine começa por aqui" : "Nenhum produto encontrado"}</strong><p>{allProducts.length === 0 ? "Adicione seu primeiro produto e escolha uma foto da galeria." : "Tente mudar a busca ou o filtro da categoria."}</p>{allProducts.length === 0 && <button className="button-primary" onClick={onAdd}><Icon name="plus" size={16} /> Adicionar primeiro produto</button>}</div>}{products.map((product) => <div className="product-row" key={product.id}><div className="product-name-cell">{product.image ? <img className="product-thumb product-photo" src={product.image} alt="" /> : <span className={`product-thumb ${product.color}`}>{product.emoji}</span>}<strong>{product.name}</strong></div><span className="product-category">{product.category}</span><strong className="product-price">{money(product.price)} <small>/ {product.unit}</small></strong><span className={`stock-value ${product.stock <= 3 ? "low" : ""}`}>{product.stock === 0 ? "Sem estoque" : `${product.stock} ${product.unit}`}{product.stock > 0 && product.stock <= 3 && <small>Estoque baixo</small>}</span><button className={`toggle ${product.available ? "on" : ""}`} disabled={product.stock === 0} onClick={() => onToggle(product.id)} aria-label={`${product.available ? "Desativar" : product.stock === 0 ? "Sem estoque" : "Ativar"} ${product.name}`} aria-pressed={product.available}><i /></button><details className="product-actions" onClick={(event) => { if (event.target instanceof HTMLButtonElement) event.currentTarget.open = false; }}><summary aria-label={`Opções de ${product.name}`}>···</summary><div className="product-menu"><button onClick={() => onEdit(product)}>Editar</button><button onClick={() => onDuplicate(product)}>Duplicar</button><button className="danger-action" onClick={() => onDelete(product)}>Excluir</button></div></details></div>)}</section>{allProducts.length > 0 && <p className="local-data-note"><span>ⓘ</span> Alterações do catálogo ficam salvas localmente neste dispositivo.</p>}</>;
}

function OrdersPage({ orders, onAdvance }: { orders: Order[]; onAdvance: (id: string) => void }) {
  const [filter, setFilter] = useState("Todos");
  const filters = ["Todos", "Recebido", "Em preparo", "Saiu para entrega", "Pronto para retirada", "Concluído"];
  const visible = filter === "Todos" ? orders : orders.filter((order) => order.status === filter);
  return <>
    <section className="page-title-row">
      <div><span className="eyebrow">ACOMPANHE CADA ETAPA</span><h1>Pedidos <span className="title-count">{orders.filter((order) => order.status !== "Concluído").length}</span></h1><p>Acompanhe e atualize cada pedido da sua loja.</p></div>
      {orders.length > 0 && <span className="live-indicator"><i /> Atualização local</span>}
    </section>
    {orders.length > 0 && <div className="filter-chips order-filters">{filters.map((item) => <button key={item} className={filter === item ? "selected" : ""} onClick={() => setFilter(item)}>{item}</button>)}</div>}
    <section className="orders-page-list">
      {visible.length === 0 && <div className="panel empty-state"><span>🛍️</span><strong>Nenhum pedido por aqui</strong><p>Quando seus clientes fizerem pedidos, eles aparecerão aqui.</p></div>}
      {visible.map((order) => <article className="panel order-card" key={order.id}>
        <div className="order-card-top"><div><strong>{order.id}</strong><span>{orderDateTimeLabel(order)}</span></div><span className={`status-pill ${order.status.toLowerCase().replaceAll(" ", "-")}`}><i />{order.status}</span></div>
        <div className="order-card-customer"><span className="customer-avatar">{order.customer.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span><div><strong>{order.customer}</strong><small>{order.phone} · {order.fulfillment}</small></div><strong className="order-total">{money(order.total)}</strong></div>
        <div className="order-details"><strong>Itens do pedido</strong>{order.lines.map((line, index) => <span key={`${line.name}-${index}`}>{line.quantity.toLocaleString("pt-BR")} {line.unit} · {line.name} <b>{money(line.quantity * line.unitPrice)}</b></span>)}<span>Subtotal <b>{money(order.subtotal)}</b></span>{order.fulfillment === "Entrega" && <span>Entrega <b>{money(order.deliveryFee)}</b></span>}{order.fulfillment === "Entrega" && <p><strong>Endereço:</strong> {order.address}</p>}<p><strong>Pagamento:</strong> {order.payment}</p>{order.receiptData && <p className="order-receipt"><strong>Comprovante Pix:</strong> <ReceiptViewer order={order} className="receipt-view-button" /></p>}</div>
        <button className="order-card-action" disabled={order.status === "Concluído"} onClick={() => onAdvance(order.id)}>{order.status === "Recebido" ? "Aceitar pedido" : order.status === "Em preparo" ? order.fulfillment === "Retirada" ? "Pronto para retirada" : "Marcar como pronto" : order.status === "Saiu para entrega" || order.status === "Pronto para retirada" ? order.fulfillment === "Retirada" ? "Concluir retirada" : "Concluir pedido" : "Pedido concluído"}{order.status !== "Concluído" && <Icon name="arrow" size={16} />}</button>
      </article>)}
    </section>
  </>;
}

function OffersPage({ products, offers, onSave, onToggle, onDelete, onNavigate, onToast }: {
  products: Product[];
  offers: Offer[];
  onSave: (offer: Offer) => void;
  onToggle: (offerId: string) => void;
  onDelete: (offerId: string) => void;
  onNavigate: (page: Page) => void;
  onToast: (message: string) => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [editingOffer, setEditingOffer] = useState<Offer | null>(null);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [discountPercent, setDiscountPercent] = useState("10");
  const eligibleProducts = products.filter((product) =>
    product.available
    && product.stock > 0
    && !offers.some((offer) => offer.productId === product.id && offer.id !== editingOffer?.id),
  );
  const formProducts = editingOffer
    ? products.filter((product) => product.id === editingOffer.productId || eligibleProducts.some((eligible) => eligible.id === product.id))
    : eligibleProducts;

  const openNewOffer = () => {
    if (eligibleProducts.length === 0) {
      onToast(products.some((product) => product.stock > 0 && product.available)
        ? "Todos os produtos disponíveis já têm uma oferta."
        : "Cadastre e disponibilize um produto antes de criar uma oferta.");
      return;
    }
    setEditingOffer(null);
    setSelectedProductId(String(eligibleProducts[0].id));
    setDiscountPercent("10");
    setShowForm(true);
  };

  const openEditOffer = (offer: Offer) => {
    setEditingOffer(offer);
    setSelectedProductId(String(offer.productId));
    setDiscountPercent(String(offer.discountPercent));
    setShowForm(true);
  };

  const submitOffer = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const productId = Number(selectedProductId);
    const discount = Number(discountPercent);
    if (!formProducts.some((product) => product.id === productId) || !Number.isInteger(discount) || discount < 1 || discount > 90) {
      onToast("Escolha um produto disponível e um desconto de 1% a 90%.");
      return;
    }
    onSave({
      id: editingOffer?.id ?? crypto.randomUUID(),
      productId,
      discountPercent: discount,
      active: editingOffer?.active ?? true,
    });
    setShowForm(false);
    setEditingOffer(null);
  };

  const removeOffer = (offer: Offer) => {
    const product = products.find((item) => item.id === offer.productId);
    if (window.confirm(`Remover a oferta de "${product?.name ?? "produto removido"}"?`)) onDelete(offer.id);
  };

  return <>
    <section className="page-title-row">
      <div><span className="eyebrow">MAIS MOTIVOS PARA ESCOLHER VOCÊ</span><h1>Ofertas <span className="title-count">{offers.filter((offer) => offer.active).length}</span></h1><p>Crie descontos para os produtos da sua loja.</p></div>
      <button className="button-primary" onClick={openNewOffer}><Icon name="plus" size={18} /> Nova oferta</button>
    </section>
    <div className="offer-hero"><span className="offer-emoji">🏷️</span><div><span className="eyebrow">UM EMPURRÃOZINHO NAS VENDAS</span><h2>Uma boa oferta<br />faz o dia mais doce.</h2><p>Escolha um produto e defina um desconto. O novo preço aparece na loja e na sacola.</p><button onClick={openNewOffer}>Criar uma oferta <Icon name="arrow" size={16} /></button></div><div className="offer-decoration">%</div></div>
    <div className="section-heading"><div><h2>Suas ofertas</h2><p>Descontos configurados para esta loja</p></div></div>
    {offers.length === 0
      ? <div className="panel offer-empty"><span>🍊</span><strong>Ainda não há ofertas</strong><p>Crie uma oferta e ela ficará visível na vitrine pública.</p><button className="button-secondary" onClick={products.length > 0 ? openNewOffer : () => onNavigate("Produtos")}>{products.length > 0 ? "Criar oferta" : "Cadastrar produtos"}</button></div>
      : <section className="panel offer-list">{offers.map((offer) => {
        const product = products.find((item) => item.id === offer.productId);
        const offerPrice = product ? Math.round(product.price * (100 - offer.discountPercent)) / 100 : null;
        return <article className="offer-row" key={offer.id}>
          {product?.image ? <img className="product-thumb product-photo" src={product.image} alt="" /> : <span className={`product-thumb ${product?.color ?? "orange"}`}>{product?.emoji ?? "🏷️"}</span>}
          <div className="offer-product-details"><strong>{product?.name ?? "Produto removido"}</strong><small>{product ? `${product.category} · ${product.unit}` : "Edite ou remova esta oferta"}</small></div>
          <div className="offer-prices"><span className="offer-discount">-{offer.discountPercent}%</span><strong>{offerPrice === null ? "—" : money(offerPrice)}</strong>{product && <del>{money(product.price)}</del>}</div>
          <span className={`offer-status ${offer.active ? "active" : ""}`}>{offer.active ? "Ativa" : "Pausada"}</span>
          <div className="offer-actions"><button onClick={() => onToggle(offer.id)}>{offer.active ? "Pausar" : "Ativar"}</button><button onClick={() => openEditOffer(offer)}>Editar</button><button className="danger-action" onClick={() => removeOffer(offer)}>Remover</button></div>
        </article>;
      })}</section>}
    {showForm && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) { setShowForm(false); setEditingOffer(null); } }}>
      <form className="product-modal offer-modal" onSubmit={submitOffer}>
        <div className="modal-heading"><div><span className="eyebrow">PROMOÇÃO</span><h2>{editingOffer ? "Editar oferta" : "Nova oferta"}</h2></div><button type="button" className="close-button" onClick={() => { setShowForm(false); setEditingOffer(null); }} aria-label="Fechar">×</button></div>
        <label>Produto<select required value={selectedProductId} onChange={(event) => setSelectedProductId(event.target.value)}>{formProducts.map((product) => <option key={product.id} value={product.id}>{product.name} · {money(product.price)}</option>)}</select></label>
        <label>Desconto (%)<input type="number" min="1" max="90" step="1" required value={discountPercent} onChange={(event) => setDiscountPercent(event.target.value)} /></label>
        <p className="form-note">O preço promocional será calculado automaticamente e aplicado aos novos pedidos.</p>
        <div className="modal-actions"><button type="button" className="button-secondary" onClick={() => { setShowForm(false); setEditingOffer(null); }}>Cancelar</button><button type="submit" className="button-primary">Salvar oferta</button></div>
      </form>
    </div>}
  </>;
}

function StorePage({ deliveryFee, freeDelivery, settings, tenantSlug, onDeliveryFeeChange, onFreeDeliveryChange, onOpenStore, onSaveSettings, onToast }: {
  deliveryFee: number;
  freeDelivery: boolean;
  settings: StoreSettings;
  tenantSlug: string;
  onDeliveryFeeChange: (fee: number) => void;
  onFreeDeliveryChange: (free: boolean) => void;
  onOpenStore: () => void;
  onSaveSettings: (settings: StoreSettings) => void;
  onToast: (message: string) => void;
}) {
  const [showHoursForm, setShowHoursForm] = useState(false);
  const [openingHours, setOpeningHours] = useState(settings.openingHours);

  useEffect(() => setOpeningHours(settings.openingHours), [settings.openingHours]);

  const saveOpeningHours = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = openingHours.trim();
    if (!value) {
      onToast("Informe o horário de funcionamento.");
      return;
    }
    onSaveSettings({ ...settings, openingHours: value });
    setShowHoursForm(false);
  };

  return <>
    <section className="page-title-row">
      <div><span className="eyebrow">SEU CANTINHO NA INTERNET</span><h1>Minha loja</h1><p>Cuide da fachada digital da {settings.name}.</p></div>
      <button className="button-primary" onClick={onOpenStore}><Icon name="external" size={16} /> Abrir loja para clientes</button>
    </section>
    <section className="store-settings-grid">
      <article className="panel store-preview">
        <div className="preview-cover"><span>🌿 Da nossa feira para sua casa</span></div>
        <div className="preview-info"><div className="preview-logo">{storeInitial(settings.name)}</div><div><h2>{settings.name}</h2><p>{settings.description}</p><span className="store-url">feiradelivery.com.br/{tenantSlug}</span></div></div>
        <div className="preview-footer"><span><i /> Loja aberta</span><button onClick={onOpenStore}>Abrir loja <Icon name="arrow" size={15} /></button></div>
      </article>
      <article className="panel checklist-panel">
        <span className="eyebrow">PRÓXIMOS PASSOS</span>
        <h2>Deixe a loja com a sua cara</h2>
        <p>Complete estas informações para seus clientes encontrarem tudo o que precisam.</p>
        <div className="checklist-item"><span className="check-done">✓</span><span><strong>Nome da loja</strong><small>{settings.name}</small></span><b>Concluído</b></div>
        <div className="checklist-item"><span className="check-pending">2</span><span><strong>Horário de funcionamento</strong><small>{settings.openingHours || "Ainda não configurado"}</small></span><button onClick={() => { setOpeningHours(settings.openingHours); setShowHoursForm(true); }}>{settings.openingHours ? "Editar" : "Configurar"} <Icon name="arrow" size={14} /></button></div>
        <div className="checklist-item delivery-checklist-item">
          <span className="check-pending">3</span>
          <span><strong>Entrega e retirada</strong><small>Defina o valor da entrega ou ofereça entrega grátis.</small></span>
          <div className="delivery-settings">
            {!freeDelivery && <label className="delivery-fee-field"><span>Valor da entrega</span><span className="delivery-fee-input"><b>R$</b><input type="number" min="0" step="0.5" value={deliveryFee} onChange={(event) => onDeliveryFeeChange(Math.max(0, Number(event.target.value) || 0))} /></span></label>}
            <label className="delivery-free-toggle"><input type="checkbox" checked={freeDelivery} onChange={(event) => onFreeDeliveryChange(event.target.checked)} /><span>Entrega grátis</span></label>
          </div>
        </div>
        <p className="delivery-fee-note">{freeDelivery ? "A entrega está grátis. O valor configurado fica guardado caso queira voltar a cobrar." : "O valor será mostrado ao cliente antes de confirmar o pedido."}</p>
      </article>
    </section>
    {showHoursForm && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowHoursForm(false); }}>
      <form className="product-modal" onSubmit={saveOpeningHours}>
        <div className="modal-heading"><div><span className="eyebrow">MINHA LOJA</span><h2>Horário de funcionamento</h2></div><button type="button" className="close-button" onClick={() => setShowHoursForm(false)} aria-label="Fechar">×</button></div>
        <label>Horário de atendimento<input autoFocus required maxLength={120} value={openingHours} onChange={(event) => setOpeningHours(event.target.value)} placeholder="Ex.: Segunda a sábado, das 8h às 18h" /></label>
        <p className="form-note">Esse horário será exibido na vitrine pública da sua loja.</p>
        <div className="modal-actions"><button type="button" className="button-secondary" onClick={() => setShowHoursForm(false)}>Cancelar</button><button type="submit" className="button-primary">Salvar horário</button></div>
      </form>
    </div>}
  </>;
}

type CartLine = { productId: number; quantity: number };
type CheckoutDetails = {
  customer: string;
  phone: string;
  fulfillment: "Entrega" | "Retirada";
  address: string;
  payment: string;
  receiptData?: string;
  receiptName?: string;
  lines: CartLine[];
};

function CustomerStore({ products, offers, deliveryFee, freeDelivery, storeSettings, onPlaceOrder }: { products: Product[]; offers: Offer[]; deliveryFee: number; freeDelivery: boolean; storeSettings: StoreSettings; onPlaceOrder: (details: CheckoutDetails) => Order | null }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("Todos");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [fulfillment, setFulfillment] = useState<"Entrega" | "Retirada">("Entrega");
  const [payment, setPayment] = useState(storeSettings.pixKey.trim() ? "Pix" : "Dinheiro na entrega/retirada");
  const [notice, setNotice] = useState("");
  const [pixCopyMessage, setPixCopyMessage] = useState("");
  const [receiptData, setReceiptData] = useState("");
  const [receiptName, setReceiptName] = useState("");
  const [isProcessingReceipt, setIsProcessingReceipt] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);

  const availableProducts = useMemo(() => products.filter((product) => product.available && product.stock > 0), [products]);
  const categories = ["Todos", ...new Set(availableProducts.map((product) => product.category))];
  const visibleProducts = availableProducts.filter((product) =>
    (category === "Todos" || product.category === category)
    && product.name.toLocaleLowerCase("pt-BR").includes(query.toLocaleLowerCase("pt-BR")),
  );
  const cartItems = cart.flatMap((line) => {
    const product = products.find((item) => item.id === line.productId);
    return product ? [{
      product,
      quantity: line.quantity,
      offer: offerForProduct(product.id, offers),
      unitPrice: currentProductPrice(product, offers),
    }] : [];
  });
  const cartCount = cartItems.length;
  const subtotal = cartItems.reduce((total, line) => total + line.unitPrice * line.quantity, 0);
  const deliveryCharge = fulfillment === "Entrega" && !freeDelivery ? deliveryFee : 0;
  const total = subtotal + deliveryCharge;
  const whatsappNumber = storeSettings.whatsapp.replace(/\D/g, "");
  const pixKey = storeSettings.pixKey.trim();
  const paymentMethods = [
    ...(pixKey ? ["Pix"] : []),
    "Dinheiro na entrega/retirada",
    "Cartão na entrega/retirada",
  ];

  useEffect(() => {
    if (!pixKey && payment === "Pix") setPayment("Dinheiro na entrega/retirada");
  }, [payment, pixKey]);

  const copyPixKey = async () => {
    try {
      await navigator.clipboard.writeText(pixKey);
      setPixCopyMessage("Chave Pix copiada.");
    } catch (error) {
      console.error("Não foi possível copiar a chave Pix.", error);
      setPixCopyMessage("Não foi possível copiar. Selecione e copie a chave manualmente.");
    }
  };

  const chooseReceipt = async (file?: File) => {
    setReceiptData("");
    setReceiptName("");
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setNotice("A imagem deve ter até 15 MB.");
      return;
    }

    setIsProcessingReceipt(true);
    try {
      const compressedImage = await resizeImage(file, 1600, 0.84);
      if (compressedImage.length > 1_000_000) {
        throw new Error("O comprovante ficou muito grande. Escolha uma imagem menor.");
      }
      setReceiptData(compressedImage);
      setReceiptName(file.name);
      setNotice("");
    } catch (error) {
      console.error("Não foi possível preparar o comprovante de pagamento.", error);
      setNotice(error instanceof Error ? error.message : "Não foi possível preparar o comprovante.");
    } finally {
      setIsProcessingReceipt(false);
    }
  };

  const changeQuantity = (product: Product, change: number) => {
    const step = product.unit === "kg" ? 0.5 : 1;
    const currentLine = cart.find((line) => line.productId === product.id);
    const nextQuantity = (currentLine?.quantity ?? 0) + change * step;
    if (nextQuantity > product.stock) {
      setNotice(`Estoque disponível de ${product.name}: ${product.stock} ${product.unit}.`);
      return;
    }
    setNotice("");
    if (nextQuantity <= 0) {
      setCart((current) => current.filter((line) => line.productId !== product.id));
      return;
    }
    setCart((current) => currentLine
      ? current.map((line) => line.productId === product.id ? { ...line, quantity: nextQuantity } : line)
      : [...current, { productId: product.id, quantity: nextQuantity }]);
  };

  const removeFromCart = (productId: number) => {
    setCart((current) => current.filter((line) => line.productId !== productId));
    setNotice("");
  };

  const submitOrder = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (payment === "Pix" && !pixKey) {
      setNotice("A chave Pix da loja não está configurada. Escolha outra forma de pagamento.");
      setPayment(paymentMethods[0]);
      return;
    }
    if (payment === "Pix" && !receiptData) {
      setNotice("Anexe o comprovante do pagamento para continuar.");
      return;
    }
    const formData = new FormData(event.currentTarget);
    const order = onPlaceOrder({
      customer: String(formData.get("customer") ?? ""),
      phone: String(formData.get("phone") ?? ""),
      fulfillment,
      address: fulfillment === "Entrega" ? String(formData.get("address") ?? "") : "",
      payment,
      ...(payment === "Pix" ? { receiptData, receiptName } : {}),
      lines: cart,
    });
    if (!order) {
      setNotice("Um produto não está mais disponível na quantidade escolhida. Revise seu carrinho.");
      return;
    }
    setCompletedOrder(order);
    setCart([]);
    setCheckingOut(false);
    setCartOpen(false);
    setReceiptData("");
    setReceiptName("");
    setNotice("");
    window.scrollTo(0, 0);
  };

  if (completedOrder) {
    return <main className="shop-shell shop-success-page">
      <header className="shop-topbar"><div className="shop-brand"><span className="shop-brand-mark"><Icon name="leaf" size={22} /></span><span><strong>{storeSettings.name}</strong><small>{storeSettings.description}</small></span></div></header>
      <section className="shop-success-card"><span className="success-check">✓</span><span className="eyebrow">PEDIDO {completedOrder.id}</span><h1>Pedido enviado à loja!</h1><p>{storeSettings.name} recebeu seu pedido para {completedOrder.fulfillment.toLocaleLowerCase("pt-BR")}.</p><div className="success-total"><span>Total do pedido</span><strong>{money(completedOrder.total)}</strong></div>{completedOrder.payment === "Pix" && pixKey && <div className="shop-pix-details"><strong>Chave Pix da loja</strong><code>{pixKey}</code><button type="button" className="shop-pix-copy-button" onClick={() => { void copyPixKey(); }}>Copiar chave Pix</button>{pixCopyMessage && <small role="status">{pixCopyMessage}</small>}</div>}{completedOrder.receiptData && <p className="shop-receipt-confirmation">Comprovante Pix anexado ao pedido: {completedOrder.receiptName}</p>}<p className="payment-disclaimer">{completedOrder.payment === "Pix" ? "Faça o pagamento pelo seu banco e combine a confirmação com a loja. Nenhuma cobrança foi processada pelo site." : `Pagamento escolhido: ${completedOrder.payment}. Nenhuma cobrança foi feita online; a loja combinará a confirmação com você.`}</p><button className="button-primary" onClick={() => setCompletedOrder(null)}>Continuar comprando</button></section>
    </main>;
  }

  return <main className="shop-shell">
    <header className="shop-topbar">
      <div className="shop-brand"><span className="shop-brand-mark"><Icon name="leaf" size={22} /></span><span><strong>{storeSettings.name}</strong><small>{storeSettings.description}</small></span></div>
      <div className="shop-top-actions"><span className="shop-open-label"><i /> {storeSettings.openingHours || "Aberta hoje"}</span><button className="shop-cart-button" onClick={() => { setCartOpen(true); setCheckingOut(false); }}><Icon name="bag" size={18} /> Sacola <b>{cartCount}</b></button></div>
    </header>
    <section className="shop-hero">
      <div className="shop-hero-copy"><span className="eyebrow">DA NOSSA FEIRA PARA SUA CASA</span><h1>Fresquinho de verdade.<br /><span>Com carinho, pertinho.</span></h1><p>Escolha seus favoritos e receba em casa ou retire na feira.</p><a href="#catalogo">Ver produtos <Icon name="arrow" size={16} /></a></div>
      <div className="shop-hero-art" aria-hidden="true"><span>🥬</span><span>🍊</span><span>🥑</span><i /></div>
      <div className="shop-delivery-note"><span>🚲</span><div><strong>Entrega e retirada</strong><small>Entrega {freeDelivery ? "grátis" : money(deliveryFee)} · Retirada grátis</small></div></div>
    </section>
    <section className="shop-catalog" id="catalogo">
      <div className="shop-section-heading"><div><span className="eyebrow">ESCOLHIDOS COM CARINHO</span><h2>Produtos fresquinhos</h2><p>O melhor da feira, esperando por você.</p></div><label className="shop-search"><Icon name="search" size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar produto" /></label></div>
      {categories.length > 1 && <div className="shop-category-list">{categories.map((item) => <button key={item} className={category === item ? "selected" : ""} onClick={() => setCategory(item)}>{item}</button>)}</div>}
      {visibleProducts.length === 0 ? <div className="shop-empty"><span>🧺</span><h3>{availableProducts.length === 0 ? "Estamos preparando a banca" : "Não encontramos esse produto"}</h3><p>{availableProducts.length === 0 ? "A loja ainda não tem produtos disponíveis. Volte em breve para escolher seus favoritos." : "Tente buscar por outro nome ou escolha uma categoria diferente."}</p></div> : <div className="shop-product-grid">{visibleProducts.map((product) => {
        const offer = offerForProduct(product.id, offers);
        const price = currentProductPrice(product, offers);
        return <article className="shop-product-card" key={product.id}>
          {offer && <span className="shop-offer-badge">-{offer.discountPercent}%</span>}
          {product.image ? <img className="shop-product-image" src={product.image} alt={product.name} /> : <div className={`shop-product-placeholder ${product.color}`}>{product.emoji}</div>}
          <div className="shop-product-info"><span>{product.category}</span><h3>{product.name}</h3><p>{offer && <del>{money(product.price)}</del>} <strong>{money(price)}</strong> / {product.unit}</p><small>{offer ? "Oferta especial" : product.stock <= 3 ? `Só mais ${product.stock} ${product.unit}` : "Fresquinho para você"}</small><button onClick={() => changeQuantity(product, 1)}><Icon name="plus" size={16} /> Adicionar à sacola</button></div>
        </article>;
      })}</div>}
    </section>
    <footer className="shop-footer"><span>{storeSettings.name} · Fresquinho, do nosso jeito.</span>{whatsappNumber.length >= 10 && <a href={`https://wa.me/${whatsappNumber}`} target="_blank" rel="noreferrer">Fale conosco no WhatsApp</a>}</footer>
    {cartCount > 0 && <button className="shop-mobile-cart" onClick={() => { setCartOpen(true); setCheckingOut(false); }}><span><Icon name="bag" size={18} /> Ver sacola ({cartCount})</span><strong>{money(subtotal)}</strong></button>}
    {cartOpen && <div className="shop-cart-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) { setCartOpen(false); setCheckingOut(false); } }}>
      <aside className="shop-cart-panel" aria-label={checkingOut ? "Finalizar pedido" : "Sua sacola"}>
        <div className="shop-cart-heading"><div><span className="eyebrow">{checkingOut ? "QUASE LÁ" : storeSettings.name.toLocaleUpperCase("pt-BR")}</span><h2>{checkingOut ? "Finalizar pedido" : "Sua sacola"}</h2></div><button className="close-button" onClick={() => { setCartOpen(false); setCheckingOut(false); }} aria-label="Fechar sacola">×</button></div>
        {checkingOut ? <form className="shop-checkout-form" onSubmit={submitOrder}>
          <label>Seu nome<input name="customer" autoComplete="name" required placeholder="Nome completo" /></label>
          <label>Telefone / WhatsApp<input name="phone" type="tel" autoComplete="tel" required placeholder="(00) 00000-0000" /></label>
          {fulfillment === "Entrega" && <label>Endereço de entrega<textarea name="address" autoComplete="street-address" required placeholder="Rua, número, bairro e complemento" rows={3} /></label>}
          <fieldset><legend>Forma de pagamento</legend>{paymentMethods.map((method) => <label className="shop-payment-option" key={method}><input type="radio" name="payment-choice" checked={payment === method} onChange={() => { setPayment(method); setPixCopyMessage(""); }} /><span>{method === "Pix" ? "Pix" : method}</span></label>)}</fieldset>
          {payment === "Pix" && <div className="shop-pix-details"><strong>Chave Pix do administrador</strong><code>{pixKey}</code><button type="button" className="shop-pix-copy-button" onClick={() => { void copyPixKey(); }}>Copiar chave Pix</button>{pixCopyMessage && <small role="status">{pixCopyMessage}</small>}<small>Confira o valor do pedido antes de pagar.</small></div>}
          {payment === "Pix" && <div className="shop-receipt-upload"><label>Comprovante do pagamento<input type="file" accept="image/*" onChange={(event) => { void chooseReceipt(event.target.files?.[0]); event.target.value = ""; }} /></label><small>Envie uma foto ou captura de tela após pagar. O arquivo fica salvo neste dispositivo nesta versão inicial.</small>{receiptData && <div className="shop-receipt-preview"><img src={receiptData} alt="Prévia do comprovante selecionado" /><span>{receiptName}</span><button type="button" onClick={() => { setReceiptData(""); setReceiptName(""); }}>Remover</button></div>}</div>}
          <div className="shop-checkout-total"><span>Produtos</span><strong>{money(subtotal)}</strong></div><div className="shop-checkout-total"><span>{fulfillment === "Entrega" ? "Entrega" : "Retirada no local"}</span><strong>{deliveryCharge > 0 ? money(deliveryCharge) : "Grátis"}</strong></div><div className="shop-checkout-total grand-total"><span>Total</span><strong>{money(total)}</strong></div>
          <p className="payment-disclaimer">O pedido será enviado à loja. Este site não processa pagamentos online; a confirmação será combinada com você.</p>
          {notice && <p className="shop-notice" role="alert">{notice}</p>}
          <button className="button-primary shop-submit-button" type="submit" disabled={isProcessingReceipt}>{isProcessingReceipt ? "Preparando comprovante..." : `Enviar pedido · ${money(total)}`}</button><button className="shop-back-button" type="button" onClick={() => setCheckingOut(false)}>Voltar à sacola</button>
        </form> : <div className="shop-cart-content">
          {cartItems.length === 0 ? <div className="shop-cart-empty"><span>🛍️</span><strong>Sua sacola está vazia</strong><p>Escolha alguns produtos fresquinhos para continuar.</p><button className="button-secondary" onClick={() => setCartOpen(false)}>Ver produtos</button></div> : <>
            <div className="shop-cart-lines">{cartItems.map(({ product, quantity, unitPrice, offer }) => <div className="shop-cart-line" key={product.id}>
              {product.image ? <img src={product.image} alt="" /> : <span className={`shop-cart-emoji ${product.color}`}>{product.emoji}</span>}
              <div className="shop-cart-product"><strong>{product.name}</strong><small>{offer && <del>{money(product.price)}</del>} <span>{money(unitPrice)} / {product.unit}{offer ? " · oferta" : ""}</span></small><div className="shop-cart-line-actions"><div className="quantity-control"><button aria-label={`Diminuir ${product.name}`} onClick={() => changeQuantity(product, -1)}>−</button><span>{quantity.toLocaleString("pt-BR")} {product.unit}</span><button aria-label={`Aumentar ${product.name}`} onClick={() => changeQuantity(product, 1)}>+</button></div><button className="remove-cart-item" onClick={() => removeFromCart(product.id)} aria-label={`Remover ${product.name} da sacola`}><Icon name="trash" size={14} /><span>Remover</span></button></div></div>
              <strong className="shop-line-total">{money(unitPrice * quantity)}</strong>
            </div>)}</div>
            <fieldset className="shop-cart-fulfillment">
              <legend>Como prefere receber?</legend>
              <label className="shop-radio-card"><input type="radio" name="cart-fulfillment" checked={fulfillment === "Entrega"} onChange={() => setFulfillment("Entrega")} /><span><strong>Receber em casa</strong><small>{freeDelivery ? "Entrega grátis" : `Entrega: ${money(deliveryFee)}`}</small></span></label>
              <label className="shop-radio-card"><input type="radio" name="cart-fulfillment" checked={fulfillment === "Retirada"} onChange={() => setFulfillment("Retirada")} /><span><strong>Retirar no local</strong><small>Sem taxa de entrega</small></span></label>
            </fieldset>
            {notice && <p className="shop-notice" role="status">{notice}</p>}
            <div className="shop-cart-total"><div><span>Subtotal</span><strong>{money(subtotal)}</strong></div><div><span>{fulfillment === "Entrega" ? "Entrega" : "Retirada no local"}</span><strong>{deliveryCharge > 0 ? money(deliveryCharge) : "Grátis"}</strong></div><div className="grand-total"><span>Total</span><strong>{money(total)}</strong></div></div>
            <button className="button-primary shop-submit-button" onClick={() => { setCheckingOut(true); setNotice(""); }}>Continuar para os dados do pedido <Icon name="arrow" size={16} /></button><button className="shop-back-button" onClick={() => setCartOpen(false)}>Continuar comprando</button>
          </>}
        </div>}
      </aside>
    </div>}
  </main>;
}

function FinancePage({ orders, expenses, onAddExpense, onDeleteExpense, onToast }: {
  orders: Order[];
  expenses: Expense[];
  onAddExpense: (expense: Omit<Expense, "id">) => void;
  onDeleteExpense: (expenseId: string) => void;
  onToast: (message: string) => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => localDateValue());
  const [category, setCategory] = useState<ExpenseCategory>("Mercadorias");
  const revenue = orders.reduce((total, order) => total + order.total, 0);
  const expenseTotal = expenses.reduce((total, expense) => total + expense.amount, 0);
  const profit = revenue - expenseTotal;
  const sortedExpenses = [...expenses].sort((first, second) => second.date.localeCompare(first.date));
  const categories: ExpenseCategory[] = ["Mercadorias", "Embalagens", "Transporte", "Contas", "Outros"];

  const openForm = () => {
    setDescription("");
    setAmount("");
    setDate(localDateValue());
    setCategory("Mercadorias");
    setShowForm(true);
  };

  const submitExpense = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsedAmount = Number(amount.replace(",", "."));
    if (!description.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || !isExpenseCategory(category)) {
      onToast("Informe a descrição e um valor de despesa válido.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T12:00:00`).getTime())) {
      onToast("Informe uma data válida para a despesa.");
      return;
    }
    onAddExpense({ description: description.trim(), amount: parsedAmount, date, category });
    setShowForm(false);
  };

  const removeExpense = (expense: Expense) => {
    if (window.confirm(`Remover a despesa "${expense.description}"?`)) onDeleteExpense(expense.id);
  };

  return <>
    <section className="page-title-row">
      <div><span className="eyebrow">CONTROLE DA LOJA</span><h1>Financeiro</h1><p>Acompanhe o faturamento, as despesas e o lucro estimado.</p></div>
      <button className="button-primary" onClick={openForm}><Icon name="plus" size={18} /> Registrar despesa</button>
    </section>
    <section className="kpi-grid finance-kpi-grid">
      <article className="kpi-card"><div className="kpi-top"><span>Faturamento dos pedidos</span><span className="kpi-icon mint"><Icon name="chart" size={18} /></span></div><strong className="kpi-value">{money(revenue)}</strong><div className="kpi-foot"><span>{orders.length} pedido(s) registrado(s)</span></div></article>
      <article className="kpi-card"><div className="kpi-top"><span>Despesas registradas</span><span className="kpi-icon peach"><Icon name="box" size={18} /></span></div><strong className="kpi-value">{money(expenseTotal)}</strong><div className="kpi-foot"><span>{expenses.length} lançamento(s)</span></div></article>
      <article className="kpi-card"><div className="kpi-top"><span>Lucro estimado</span><span className={`kpi-icon ${profit < 0 ? "peach" : "mint"}`}><Icon name="chart" size={18} /></span></div><strong className={`kpi-value ${profit < 0 ? "finance-negative" : "finance-positive"}`}>{money(profit)}</strong><div className="kpi-foot"><span>Faturamento menos despesas</span></div></article>
    </section>
    <section className="panel expense-panel">
      <div className="panel-heading"><div><h2>Despesas da loja</h2><p>Registre compras e outros custos para acompanhar o resultado.</p></div></div>
      {sortedExpenses.length === 0
        ? <div className="report-empty">Nenhuma despesa registrada. Adicione a primeira para calcular o lucro estimado.</div>
        : <div className="expense-list">{sortedExpenses.map((expense) => <article className="expense-row" key={expense.id}>
          <span className="expense-icon"><Icon name="box" size={17} /></span>
          <div className="expense-details"><strong>{expense.description}</strong><small>{expense.category} · {new Intl.DateTimeFormat("pt-BR").format(new Date(`${expense.date}T12:00:00`))}</small></div>
          <strong className="expense-amount">− {money(expense.amount)}</strong>
          <button className="expense-remove" aria-label={`Remover despesa ${expense.description}`} onClick={() => removeExpense(expense)}><Icon name="trash" size={16} /></button>
        </article>)}</div>}
    </section>
    <p className="local-data-note"><span>ⓘ</span> O faturamento soma os pedidos registrados neste dispositivo. O lucro é uma estimativa: registre também compras de mercadorias e outros custos.</p>
    {showForm && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowForm(false); }}>
      <form className="product-modal expense-modal" onSubmit={submitExpense}>
        <div className="modal-heading"><div><span className="eyebrow">CONTROLE FINANCEIRO</span><h2>Registrar despesa</h2></div><button type="button" className="close-button" onClick={() => setShowForm(false)} aria-label="Fechar">×</button></div>
        <label>Descrição<input autoFocus required maxLength={100} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Ex.: Compra de frutas" /></label>
        <div className="form-grid">
          <label>Valor (R$)<input required inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0,00" /></label>
          <label>Categoria<select value={category} onChange={(event) => { if (isExpenseCategory(event.target.value)) setCategory(event.target.value); }}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label className="expense-date-field">Data<input required type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        </div>
        <p className="form-note">A despesa será salva apenas nesta loja e neste dispositivo.</p>
        <div className="modal-actions"><button type="button" className="button-secondary" onClick={() => setShowForm(false)}>Cancelar</button><button type="submit" className="button-primary">Salvar despesa</button></div>
      </form>
    </div>}
  </>;
}

function ReportsPage({ orders }: { orders: Order[] }) {
  const sales = orders.reduce((total, order) => total + order.total, 0);
  const itemCount = orders.reduce((total, order) => total + order.lines.reduce((items, line) => items + line.quantity, 0), 0);
  const averageTicket = orders.length ? sales / orders.length : 0;
  const rankedProducts = rankSoldProducts(orders);
  const statuses: Order["status"][] = ["Recebido", "Em preparo", "Saiu para entrega", "Pronto para retirada", "Concluído"];

  return <>
    <section className="page-title-row">
      <div><span className="eyebrow">RESULTADOS DA SUA LOJA</span><h1>Relatórios</h1><p>Resumo de todos os pedidos salvos neste dispositivo.</p></div>
    </section>
    <section className="kpi-grid report-kpi-grid">
      <article className="kpi-card"><div className="kpi-top"><span>Vendas registradas</span><span className="kpi-icon mint"><Icon name="chart" size={18} /></span></div><strong className="kpi-value">{money(sales)}</strong><div className="kpi-foot"><span>Todos os pedidos</span></div></article>
      <article className="kpi-card"><div className="kpi-top"><span>Pedidos</span><span className="kpi-icon lavender"><Icon name="bag" size={18} /></span></div><strong className="kpi-value">{orders.length}</strong><div className="kpi-foot"><span>Registrados no dispositivo</span></div></article>
      <article className="kpi-card"><div className="kpi-top"><span>Ticket médio</span><span className="kpi-icon peach"><Icon name="chart" size={18} /></span></div><strong className="kpi-value">{money(averageTicket)}</strong><div className="kpi-foot"><span>Vendas ÷ pedidos</span></div></article>
      <article className="kpi-card"><div className="kpi-top"><span>Itens vendidos</span><span className="kpi-icon blue"><Icon name="box" size={18} /></span></div><strong className="kpi-value">{itemCount.toLocaleString("pt-BR")}</strong><div className="kpi-foot"><span>Quantidade total</span></div></article>
    </section>
    <section className="report-grid">
      <article className="panel report-panel">
        <div className="panel-heading"><div><h2>Pedidos por status</h2><p>Distribuição dos pedidos registrados</p></div></div>
        {orders.length === 0 ? <div className="report-empty">Os status aparecerão aqui quando houver pedidos.</div> : <div className="report-status-list">{statuses.map((status) => {
          const count = orders.filter((order) => order.status === status).length;
          return <div className="report-status-row" key={status}><div><span>{status}</span><strong>{count}</strong></div><div className="report-bar"><span style={{ width: `${(count / orders.length) * 100}%` }} /></div></div>;
        })}</div>}
      </article>
      <article className="panel report-panel">
        <div className="panel-heading"><div><h2>Produtos mais vendidos</h2><p>Ordenados pela quantidade vendida</p></div></div>
        {rankedProducts.length === 0 ? <div className="report-empty">Os produtos vendidos aparecerão aqui quando os pedidos forem registrados.</div> : <div className="report-product-list">{rankedProducts.slice(0, 5).map((product, index) => <div className="report-product-row" key={`${product.name}-${product.unit}`}><span className="report-product-rank">{index + 1}</span><div><strong>{product.name}</strong><small>{product.quantity.toLocaleString("pt-BR")} {product.unit}</small></div><b>{money(product.revenue)}</b></div>)}</div>}
      </article>
    </section>
    <p className="local-data-note"><span>ⓘ</span> Relatório calculado a partir dos pedidos salvos localmente; não inclui dados de outros dispositivos.</p>
  </>;
}

function SettingsPage({ settings, onSave }: { settings: StoreSettings; onSave: (settings: StoreSettings) => void }) {
  const [form, setForm] = useState(settings);

  useEffect(() => setForm(settings), [settings]);

  const updateField = (field: keyof StoreSettings, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSave(form);
  };

  return <>
    <section className="page-title-row"><div><span className="eyebrow">PERFIL E ATENDIMENTO</span><h1>Configurações</h1><p>Atualize as informações que aparecem para seus clientes.</p></div></section>
    <form className="panel settings-form" onSubmit={submit}>
      <div className="settings-form-heading"><span className="more-option-icon"><Icon name="store" /></span><div><h2>Dados da loja</h2><p>Essas informações aparecem na vitrine pública.</p></div></div>
      <div className="settings-fields">
        <label>Nome da loja<input required maxLength={60} value={form.name} onChange={(event) => updateField("name", event.target.value)} placeholder="Nome da loja" /></label>
        <label className="settings-description-field">Descrição pública<textarea required maxLength={160} rows={3} value={form.description} onChange={(event) => updateField("description", event.target.value)} placeholder="Conte aos clientes sobre sua loja" /></label>
        <label>WhatsApp da loja<input type="tel" autoComplete="tel" value={form.whatsapp} onChange={(event) => updateField("whatsapp", event.target.value)} placeholder="(00) 00000-0000" /></label>
        <label>Chave Pix<input maxLength={120} value={form.pixKey} onChange={(event) => updateField("pixKey", event.target.value)} placeholder="CPF, e-mail, telefone ou chave aleatória" /><small>Será exibida aos clientes que escolherem Pix.</small></label>
        <label>Horário de atendimento<input maxLength={120} value={form.openingHours} onChange={(event) => updateField("openingHours", event.target.value)} placeholder="Ex.: Segunda a sábado, das 8h às 18h" /></label>
      </div>
      <p className="settings-local-note">As configurações são salvas neste dispositivo nesta versão inicial.</p>
      <div className="settings-actions"><button className="button-primary" type="submit">Salvar configurações</button></div>
    </form>
  </>;
}

function MorePage({ onNavigate, onToast }: { onNavigate: (page: Page) => void; onToast: (message: string) => void }) {
  const options = [
    { title: "Relatórios", description: "Acompanhe o desempenho da sua loja.", icon: "chart" },
    { title: "Financeiro", description: "Controle faturamento, despesas e lucro.", icon: "chart" },
    { title: "Estoque", description: "Confira quantidades e disponibilidade.", icon: "box" },
    { title: "Configurações", description: "Dados, horários e preferências.", icon: "settings" },
    { title: "Ajuda e suporte", description: "Conte com a gente quando precisar.", icon: "leaf" },
  ];
  const openOption = (title: string) => {
    if (title === "Estoque") onNavigate("Produtos");
    else if (title === "Relatórios") onNavigate("Relatórios");
    else if (title === "Financeiro") onNavigate("Financeiro");
    else if (title === "Configurações") onNavigate("Configurações");
    else onToast("A central de ajuda estará disponível nas próximas etapas.");
  };

  return <><section className="page-title-row"><div><span className="eyebrow">TUDO NO SEU TEMPO</span><h1>Mais opções</h1><p>Ferramentas e ajustes para o dia a dia da sua loja.</p></div></section><section className="more-options">{options.map((option) => <button className="panel more-option" key={option.title} onClick={() => openOption(option.title)}><span className="more-option-icon"><Icon name={option.icon} /></span><span><strong>{option.title}</strong><small>{option.description}</small></span><Icon name="arrow" size={18} /></button>)}</section><div className="more-version">Feira Delivery <span>·</span> Versão inicial</div></>;
}

export default App;
