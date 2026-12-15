import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";
import { cancelPublicOrder as cancelCustomerOrder, createPublicOrder, fetchPublicOrder, fetchPublicOrdersByCustomer, fetchPublicStorefront } from "./lib/publicStore";
import { CustomerStore } from "./CustomerStore";
import {
  createId,
  currentProductPrice,
  DELIVERY_FEE_STORAGE_KEY,
  EXPENSES_STORAGE_KEY,
  FINANCIAL_TRANSACTION_CLEARS_STORAGE_KEY,
  FINANCIAL_TRANSACTIONS_STORAGE_KEY,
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
  DEFAULT_TENANT_SLUG,
  readDeliveryFee,
  readClearedFinancialTransactionIds,
  readExpenses,
  readFinancialTransactions,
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
  type FinanceSettings,
  type FinancialTransaction,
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

function loadAdminStore() {
  return import("./lib/adminStore");
}

function readCurrentRoute() {
  const baseUrl = import.meta.env.BASE_URL;
  const pathname = window.location.pathname;
  const appPath = baseUrl !== "/" && pathname.startsWith(baseUrl)
    ? `/${pathname.slice(baseUrl.length)}`
    : pathname;
  return readAppRoute(import.meta.env.MODE === "pages-supabase" && appPath === "/"
    ? "/feira-da-familia"
    : appPath);
}

function publicStorePath(storeSlug: string): string {
  if (import.meta.env.MODE !== "pages-supabase") return storefrontPath(storeSlug);
  if (storeSlug === DEFAULT_TENANT_SLUG) return import.meta.env.BASE_URL;
  return `${import.meta.env.BASE_URL}${storeSlug}/`;
}

function adminPanelPath(storeSlug: string): string {
  const path = `painel/${storeSlug}/`;
  return import.meta.env.MODE === "pages-supabase" ? `${import.meta.env.BASE_URL}${path}` : `/${path}`;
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
  const route = readCurrentRoute();
  const tenantSlug = route.tenantSlug;
  const isPublicStoreBuild = import.meta.env.MODE === "pages-supabase"
    || import.meta.env.VITE_PUBLIC_STOREFRONT_ONLY === "true";
  const isCustomerStore = import.meta.env.MODE === "pages-supabase"
    ? route.isCustomerStore
    : isPublicStoreBuild || route.isCustomerStore;
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [adminStoreId, setAdminStoreId] = useState<string | null>(null);
  const [adminStoreSlug, setAdminStoreSlug] = useState<string | null>(null);
  const [adminDataStatus, setAdminDataStatus] = useState<"idle" | "loading" | "ready" | "missing" | "error">(supabase ? "loading" : "ready");
  const [adminDataError, setAdminDataError] = useState("");
  const [adminDataWarning, setAdminDataWarning] = useState("");
  const [storeCreationError, setStoreCreationError] = useState("");
  const [adminDataReloadKey, setAdminDataReloadKey] = useState(0);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isCreatingStore, setIsCreatingStore] = useState(false);
  const [page, setPage] = useState<Page>("Início");
  const [products, setProducts] = useState<Product[]>(() => readProducts(tenantSlug));
  const [orders, setOrders] = useState<Order[]>(() => readOrders(tenantSlug));
  const [expenses, setExpenses] = useState<Expense[]>(() => readExpenses(tenantSlug));
  const [financialTransactions, setFinancialTransactions] = useState<FinancialTransaction[]>(() => supabase ? [] : readFinancialTransactions(tenantSlug));
  const [clearedFinancialTransactionIds, setClearedFinancialTransactionIds] = useState<string[]>(() => supabase ? [] : readClearedFinancialTransactionIds(tenantSlug));
  const [financeSettings, setFinanceSettings] = useState<FinanceSettings>({ pixFeePercent: 0, cashFeePercent: 0, cardFeePercent: 0, deliveryCost: 0 });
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
  const [productCostPrice, setProductCostPrice] = useState("");
  const [productUnit, setProductUnit] = useState("kg");
  const [productCategory, setProductCategory] = useState("Frutas");
  const [productStock, setProductStock] = useState("0");
  const [productImage, setProductImage] = useState("");
  const [toast, setToast] = useState("");
  const [storefrontStatus, setStorefrontStatus] = useState<"loading" | "ready" | "error">(isPublicStoreBuild ? "loading" : "ready");
  const [storefrontError, setStorefrontError] = useState("");
  const activeStoreSlug = supabase && adminStoreSlug ? adminStoreSlug : tenantSlug;
  const customerStorePath = publicStorePath(activeStoreSlug);

  useEffect(() => {
    if (!isCustomerStore || !supabase) {
      if (isPublicStoreBuild) {
        setStorefrontStatus("error");
        setStorefrontError("A vitrine ainda não está configurada para acessar o catálogo.");
      }
      return;
    }

    let active = true;
    setStorefrontStatus("loading");
    setStorefrontError("");
    void fetchPublicStorefront(tenantSlug).then((storefront) => {
      if (!active) return;
      setProducts(storefront.products);
      setOffers(storefront.offers);
      setStoreSettings(storefront.settings);
      setDeliveryFee(storefront.deliveryFee);
      setFreeDelivery(storefront.freeDelivery);
      setStorefrontStatus("ready");
    }).catch((error: unknown) => {
      if (!active) return;
      console.error("Não foi possível carregar a vitrine pública.", error);
      setStorefrontError("Não foi possível carregar a loja agora. Tente novamente mais tarde.");
      setStorefrontStatus("error");
    });

    return () => {
      active = false;
    };
  }, [isCustomerStore, isPublicStoreBuild, tenantSlug]);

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

  useEffect(() => {
    if (isCustomerStore || !supabase || !session) {
      setAdminStoreId(null);
      setAdminStoreSlug(null);
      setAdminDataStatus("idle");
      return;
    }

    let active = true;
    setAdminDataStatus("loading");
    setAdminDataError("");
    setAdminDataWarning("");
    void loadAdminStore().then(({ fetchAdminStoreData }) => fetchAdminStoreData()).then((data) => {
      if (!active) return;
      if (!data) {
        setAdminStoreId(null);
        setAdminStoreSlug(null);
        setAdminDataStatus("missing");
        return;
      }
      setAdminStoreId(data.storeId);
      setAdminStoreSlug(data.storeSlug);
      setProducts(data.products);
      setOffers(data.offers);
      setOrders(data.orders);
      if (data.invalidOrders.length > 0) {
        const invalidOrderDetails = data.invalidOrders.slice(0, 5).map(({ reason }) => reason).join(" ");
        const remainingCount = data.invalidOrders.length - 5;
        const remainingNote = remainingCount > 0 ? ` E mais ${remainingCount} pedido(s).` : "";
        setAdminDataWarning(`Atenção: ${data.invalidOrders.length} pedido(s) não foram carregados. ${invalidOrderDetails}${remainingNote} Os registros continuam no banco e precisam ser corrigidos no Supabase.`);
      } else {
        setAdminDataWarning("");
      }
      setExpenses(data.expenses);
      setFinancialTransactions(data.transactions);
      setClearedFinancialTransactionIds(data.clearedTransactionIds);
      setFinanceSettings(data.financeSettings);
      setStoreSettings(data.settings);
      setDeliveryFee(data.deliveryFee);
      setFreeDelivery(data.freeDelivery);
      setAdminDataStatus("ready");
    }).catch((error: unknown) => {
      if (!active) return;
      console.error("Não foi possível carregar os dados da loja no Supabase.", error);
      setAdminDataError(error instanceof Error ? error.message : "Não foi possível carregar os dados da loja.");
      setAdminDataStatus("error");
    });

    return () => {
      active = false;
    };
  }, [adminDataReloadKey, isCustomerStore, session]);

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase) return;

    setIsSigningIn(true);
    setAuthError("");
    setAuthNotice("");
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

  const signUp = async (email: string, password: string, confirmation: string): Promise<boolean> => {
    if (!supabase) return false;
    setAuthError("");
    setAuthNotice("");
    if (password !== confirmation) {
      setAuthError("As senhas não coincidem.");
      return false;
    }

    setIsSigningIn(true);
    try {
      const emailRedirectTo = new URL(
        `${import.meta.env.BASE_URL}painel/${DEFAULT_TENANT_SLUG}/`,
        window.location.origin,
      ).toString();
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo },
      });
      if (error) throw error;
      if (!data.user) throw new Error("O Supabase não confirmou a criação da conta.");
      if (data.session) setSession(data.session);
      else setAuthNotice("Conta criada. Confirme seu e-mail pelo link enviado antes de entrar.");
      return true;
    } catch (error) {
      console.error("Não foi possível criar a conta do lojista.", error);
      setAuthError(error instanceof Error ? error.message : "Não foi possível criar a conta.");
      return false;
    } finally {
      setIsSigningIn(false);
    }
  };

  const createStore = async (name: string, slug: string) => {
    if (!session) return;
    setIsCreatingStore(true);
    setStoreCreationError("");
    try {
      const { createAdminStore } = await loadAdminStore();
      await createAdminStore(session.user.id, name, slug);
      setAdminDataStatus("loading");
      setAdminDataReloadKey((current) => current + 1);
    } catch (error) {
      console.error("Não foi possível criar a loja do lojista.", error);
      setStoreCreationError(error instanceof Error ? error.message : "Não foi possível criar a loja.");
    } finally {
      setIsCreatingStore(false);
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
    if (supabase) return;
    try {
      localStorage.setItem(tenantStorageKey(PRODUCTS_STORAGE_KEY, tenantSlug), JSON.stringify(products));
    } catch (error) {
      console.error("Não foi possível salvar o catálogo local.", error);
      setToast("Não foi possível salvar. Remova a foto ou escolha uma imagem menor.");
    }
  }, [isCustomerStore, products, tenantSlug]);

  useEffect(() => {
    if (supabase) return;
    try {
      localStorage.setItem(tenantStorageKey(ORDERS_STORAGE_KEY, tenantSlug), JSON.stringify(orders));
    } catch (error) {
      console.error("Não foi possível salvar os pedidos locais.", error);
      setToast("Não foi possível salvar o pedido neste dispositivo.");
    }
  }, [isCustomerStore, orders, tenantSlug]);

  useEffect(() => {
    if (supabase) return;
    try {
      localStorage.setItem(tenantStorageKey(EXPENSES_STORAGE_KEY, tenantSlug), JSON.stringify(expenses));
    } catch (error) {
      console.error("Não foi possível salvar as despesas locais.", error);
      setToast("Não foi possível salvar as despesas neste dispositivo.");
    }
  }, [expenses, isCustomerStore, tenantSlug]);

  useEffect(() => {
    if (supabase) return;
    try {
      localStorage.setItem(tenantStorageKey(FINANCIAL_TRANSACTIONS_STORAGE_KEY, tenantSlug), JSON.stringify(financialTransactions));
    } catch (error) {
      console.error("Não foi possível salvar as movimentações financeiras locais.", error);
      setToast("Não foi possível salvar as movimentações financeiras neste dispositivo.");
    }
  }, [financialTransactions, isCustomerStore, tenantSlug]);

  useEffect(() => {
    if (supabase) return;
    try {
      localStorage.setItem(tenantStorageKey(FINANCIAL_TRANSACTION_CLEARS_STORAGE_KEY, tenantSlug), JSON.stringify(clearedFinancialTransactionIds));
    } catch (error) {
      console.error("Não foi possível salvar o histórico local do caixa.", error);
      setToast("Não foi possível salvar o histórico do caixa neste dispositivo.");
    }
  }, [clearedFinancialTransactionIds, isCustomerStore, tenantSlug]);

  useEffect(() => {
    if (supabase) return;
    try {
      localStorage.setItem(tenantStorageKey(OFFERS_STORAGE_KEY, tenantSlug), JSON.stringify(offers));
    } catch (error) {
      console.error("Não foi possível salvar as ofertas locais.", error);
      setToast("Não foi possível salvar as ofertas neste dispositivo.");
    }
  }, [isCustomerStore, offers, tenantSlug]);

  useEffect(() => {
    if (supabase) return;
    try {
      localStorage.setItem(tenantStorageKey(DELIVERY_FEE_STORAGE_KEY, tenantSlug), String(deliveryFee));
    } catch (error) {
      console.error("Não foi possível salvar a taxa de entrega local.", error);
      setToast("Não foi possível salvar a taxa de entrega.");
    }
  }, [deliveryFee, isCustomerStore, tenantSlug]);

  useEffect(() => {
    if (supabase) return;
    try {
      localStorage.setItem(tenantStorageKey(FREE_DELIVERY_STORAGE_KEY, tenantSlug), String(freeDelivery));
    } catch (error) {
      console.error("Não foi possível salvar a opção de entrega grátis.", error);
      setToast("Não foi possível salvar a opção de entrega.");
    }
  }, [freeDelivery, isCustomerStore, tenantSlug]);

  useEffect(() => {
    if (supabase) return;
    try {
      localStorage.setItem(tenantStorageKey(STORE_SETTINGS_STORAGE_KEY, tenantSlug), JSON.stringify(storeSettings));
    } catch (error) {
      console.error("Não foi possível salvar as configurações locais da loja.", error);
      setToast("Não foi possível salvar as configurações.");
    }
  }, [isCustomerStore, storeSettings, tenantSlug]);

  useEffect(() => {
    if (!supabase || adminDataStatus !== "ready" || !adminStoreId) return;
    const timer = window.setTimeout(() => {
      void loadAdminStore().then(({ saveDeliverySettings }) => saveDeliverySettings(adminStoreId, { deliveryFee, freeDelivery })).catch((error: unknown) => {
        console.error("Não foi possível salvar as configurações de entrega.", error);
        setToast("Não foi possível salvar as configurações de entrega.");
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [adminDataStatus, adminStoreId, deliveryFee, freeDelivery]);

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
    const normalizedSettings = {
      name: nextSettings.name.trim(),
      description: nextSettings.description.trim(),
      whatsapp: nextSettings.whatsapp.trim(),
      pixKey: nextSettings.pixKey.trim(),
      openingHours: nextSettings.openingHours.trim(),
    };
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      void loadAdminStore().then(({ saveStoreSettings }) => saveStoreSettings(adminStoreId, normalizedSettings)).then(() => {
        setStoreSettings(normalizedSettings);
        setToast("Configurações salvas.");
      }).catch((error: unknown) => {
        console.error("Não foi possível salvar as configurações da loja.", error);
        setToast("Não foi possível salvar as configurações.");
      });
      return;
    }
    setStoreSettings(normalizedSettings);
    setToast("Configurações salvas neste dispositivo.");
  };

  const toggleProduct = async (id: number) => {
    const target = products.find((product) => product.id === id);
    if (!target || target.stock === 0) return;
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { saveProduct } = await loadAdminStore();
        const saved = await saveProduct(adminStoreId, { ...target, available: !target.available }, target.id);
        setProducts((current) => current.map((product) => product.id === saved.id ? saved : product));
      } catch (error) {
        console.error("Não foi possível atualizar a disponibilidade do produto.", error);
        setToast("Não foi possível atualizar o produto.");
      }
      return;
    }
    setProducts((current) => current.map((product) => product.id === id ? { ...product, available: !product.available } : product));
  };

  const openNewProduct = () => {
    setEditingProduct(null);
    setProductName("");
    setProductPrice("");
    setProductCostPrice("");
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
    setProductCostPrice(product.costPrice === null || product.costPrice === undefined ? "" : String(product.costPrice).replace(".", ","));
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

  const persistProduct = async (details: Omit<Product, "id">, productId?: number): Promise<Product> => {
    if (supabase) {
      if (!adminStoreId) throw new Error("A loja ainda não foi carregada.");
      const { saveProduct } = await loadAdminStore();
      return saveProduct(adminStoreId, details, productId);
    }
    return { ...details, id: productId ?? Date.now() };
  };

  const addProduct = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const price = Number(productPrice.replace(",", "."));
    const costPrice = productCostPrice.trim() ? Number(productCostPrice.replace(",", ".")) : null;
    const stock = Number(productStock);
    const validStock = stock >= 0 && (productUnit === "kg" ? Number.isInteger(stock * 2) : Number.isInteger(stock));
    if (!productName.trim() || !Number.isFinite(price) || price <= 0 || !validStock
      || (costPrice !== null && (!Number.isFinite(costPrice) || costPrice < 0))) {
      setToast(productUnit === "kg" && !validStock
        ? "O estoque em kg deve estar em incrementos de 0,5."
        : "Informe nome, preço, custo e estoque válidos.");
      return;
    }
    const details = {
      name: productName.trim(),
      category: productCategory,
      price,
      costPrice,
      unit: productUnit,
      stock,
      available: stock > 0 && (editingProduct?.available ?? true),
      emoji: editingProduct?.emoji ?? "🥕",
      color: editingProduct?.color ?? "orange",
      image: productImage || undefined,
    };
    if (editingProduct) {
      try {
        const updated = await persistProduct(details, editingProduct.id);
        setProducts((current) => current.map((product) => product.id === updated.id ? updated : product));
      } catch (error) {
        console.error("Não foi possível atualizar o produto.", error);
        setToast("Não foi possível atualizar o produto.");
        return;
      }
      setShowProductForm(false);
      setEditingProduct(null);
      setToast(supabase ? "Produto atualizado." : "Produto atualizado neste dispositivo.");
      return;
    }
    let product: Product;
    try {
      product = await persistProduct(details);
    } catch (error) {
      console.error("Não foi possível cadastrar o produto.", error);
      setToast("Não foi possível cadastrar o produto.");
      return;
    }
    setProducts((current) => [product, ...current]);
    setProductName("");
    setProductPrice("");
    setProductCostPrice("");
    setProductStock("0");
    setProductImage("");
    setShowProductForm(false);
    setToast(supabase ? "Produto adicionado." : "Produto adicionado neste dispositivo.");
  };

  const duplicateProduct = async (product: Product) => {
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { saveProduct } = await loadAdminStore();
        const copy = await saveProduct(adminStoreId, {
          name: `${product.name} (cópia)`,
          category: product.category,
          price: product.price,
          costPrice: product.costPrice ?? null,
          unit: product.unit,
          stock: 0,
          available: false,
          emoji: product.emoji,
          color: product.color,
          image: product.image,
        });
        setProducts((current) => [copy, ...current]);
        setToast("Cópia criada sem estoque; atualize antes de disponibilizar.");
      } catch (error) {
        console.error("Não foi possível duplicar o produto.", error);
        setToast("Não foi possível duplicar o produto.");
      }
      return;
    }
    setProducts((current) => [{
      ...product,
      id: Date.now(),
      name: `${product.name} (cópia)`,
      stock: 0,
      available: false,
    }, ...current]);
    setToast("Cópia criada sem estoque; atualize antes de disponibilizar.");
  };

  const deleteProduct = async (product: Product) => {
    if (!window.confirm(`Excluir "${product.name}" deste dispositivo?`)) return;
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { deleteProduct } = await loadAdminStore();
        await deleteProduct(adminStoreId, product.id);
      } catch (error) {
        console.error("Não foi possível excluir o produto.", error);
        setToast("Não foi possível excluir o produto.");
        return;
      }
    }
    setProducts((current) => current.filter((item) => item.id !== product.id));
    setOffers((current) => current.filter((offer) => offer.productId !== product.id));
    setToast("Produto excluído deste dispositivo.");
  };

  const saveOffer = async (offer: Offer) => {
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { saveOffer } = await loadAdminStore();
        offer = await saveOffer(adminStoreId, offer);
      } catch (error) {
        console.error("Não foi possível salvar a oferta.", error);
        setToast("Não foi possível salvar a oferta.");
        return;
      }
    }
    setOffers((current) => {
      const exists = current.some((item) => item.id === offer.id);
      return exists
        ? current.map((item) => item.id === offer.id ? offer : item)
        : [offer, ...current];
    });
    setToast(supabase ? "Oferta salva." : "Oferta salva neste dispositivo.");
  };

  const toggleOffer = async (offerId: string) => {
    const currentOffer = offers.find((offer) => offer.id === offerId);
    if (!currentOffer) return;
    const nextOffer = { ...currentOffer, active: !currentOffer.active };
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { saveOffer } = await loadAdminStore();
        await saveOffer(adminStoreId, nextOffer);
      } catch (error) {
        console.error("Não foi possível atualizar a oferta.", error);
        setToast("Não foi possível atualizar a oferta.");
        return;
      }
    }
    setOffers((current) => current.map((offer) => offer.id === offerId ? nextOffer : offer));
  };

  const deleteOffer = async (offerId: string) => {
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { deleteOffer } = await loadAdminStore();
        await deleteOffer(adminStoreId, offerId);
      } catch (error) {
        console.error("Não foi possível excluir a oferta.", error);
        setToast("Não foi possível excluir a oferta.");
        return;
      }
    }
    setOffers((current) => current.filter((offer) => offer.id !== offerId));
    setToast("Oferta removida.");
  };

  const addExpense = async (details: Omit<Expense, "id">) => {
    let expense: Expense;
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { createExpense } = await loadAdminStore();
        expense = await createExpense(adminStoreId, details);
      } catch (error) {
        console.error("Não foi possível registrar a despesa.", error);
        setToast("Não foi possível registrar a despesa.");
        return;
      }
    } else {
      expense = { ...details, id: createId() };
    }
    setExpenses((current) => [expense, ...current]);
    if (supabase) setAdminDataReloadKey((current) => current + 1);
    if (!supabase && expense.status === "paid") {
      setFinancialTransactions((current) => [{
        id: createId(),
        kind: "expense",
        source: "expense",
        description: expense.description,
        amount: -expense.amount,
        occurredOn: expense.date,
        paymentMethod: null,
      }, ...current]);
    }
    setToast("Despesa registrada.");
  };

  const deleteExpense = async (expenseId: string) => {
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { removeExpense } = await loadAdminStore();
        await removeExpense(adminStoreId, expenseId);
      } catch (error) {
        console.error("Não foi possível excluir a despesa.", error);
        setToast("Não foi possível excluir a despesa.");
        return;
      }
    }
    if (!supabase) {
      const deleted = expenses.find((expense) => expense.id === expenseId);
      if (deleted?.status === "paid") {
        setFinancialTransactions((current) => [{
          id: createId(),
          kind: "adjustment",
          source: "expense",
          description: `Estorno: ${deleted.description}`,
          amount: deleted.amount,
          occurredOn: localDateValue(),
          paymentMethod: null,
        }, ...current]);
      }
    }
    setExpenses((current) => current.filter((expense) => expense.id !== expenseId));
    if (supabase) setAdminDataReloadKey((current) => current + 1);
    setToast("Despesa removida.");
  };

  const updateExpenseRecord = async (expense: Expense) => {
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { updateExpense } = await loadAdminStore();
        const updated = await updateExpense(adminStoreId, expense);
        setExpenses((current) => current.map((item) => item.id === updated.id ? updated : item));
        setAdminDataReloadKey((current) => current + 1);
        setToast("Despesa atualizada.");
      } catch (error) {
        console.error("Não foi possível atualizar a despesa.", error);
        setToast("Não foi possível atualizar a despesa.");
      }
      return;
    }
    const previous = expenses.find((item) => item.id === expense.id);
    if (previous && (
      previous.amount !== expense.amount
      || previous.date !== expense.date
      || previous.category !== expense.category
      || previous.description !== expense.description
      || previous.status !== expense.status
    )) {
      const newTransactions: FinancialTransaction[] = [];
      if (previous.status === "paid") {
        newTransactions.push({
          id: createId(),
          kind: "adjustment",
          source: "expense",
          description: `Estorno: ${previous.description}`,
          amount: previous.amount,
          occurredOn: localDateValue(),
          paymentMethod: null,
        });
      }
      if (expense.status === "paid") {
        newTransactions.push({
          id: createId(),
          kind: "expense",
          source: "expense",
          description: expense.description,
          amount: -expense.amount,
          occurredOn: localDateValue(),
          paymentMethod: null,
        });
      }
      if (newTransactions.length > 0) {
        setFinancialTransactions((current) => [...newTransactions, ...current]);
      }
    }
    setExpenses((current) => current.map((item) => item.id === expense.id ? expense : item));
    setToast("Despesa atualizada neste dispositivo.");
  };

  const confirmPayment = async (databaseOrderId: string) => {
    const order = orders.find((item) => item.databaseId === databaseOrderId || item.id === databaseOrderId);
    if (!order) return;
    if (supabase) {
      if (!order.databaseId) {
        setToast("Não foi possível identificar o pedido no banco de dados.");
        return;
      }
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { confirmOrderPayment } = await loadAdminStore();
        const confirmed = await confirmOrderPayment(adminStoreId, order.databaseId);
        if (!confirmed) {
          setToast("O pedido já foi pago ou foi cancelado.");
          return;
        }
        setToast("Pagamento confirmado.");
        setAdminDataReloadKey((current) => current + 1);
      } catch (error) {
        console.error("Não foi possível confirmar o pagamento do pedido.", error);
        setToast(error instanceof Error ? error.message : "Não foi possível confirmar o pagamento.");
      }
      return;
    }
    const paidAt = new Date().toISOString();
    setOrders((current) => current.map((item) => item.id === order.id ? { ...item, paidAt } : item));
    setFinancialTransactions((current) => [{
      id: createId(),
      kind: "income",
      source: "order",
      description: `Recebimento do pedido ${order.id}`,
      amount: order.total,
      occurredOn: localDateValue(),
      paymentMethod: order.payment,
    }, ...current]);
  };

  const addManualMovement = async (movement: { kind: "income" | "expense"; description: string; amount: number; occurredOn: string; paymentMethod: string }) => {
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { createFinancialMovement } = await loadAdminStore();
        const transaction = await createFinancialMovement(adminStoreId, movement);
        setFinancialTransactions((current) => [transaction, ...current]);
        setToast("Movimentação registrada.");
      } catch (error) {
        console.error("Não foi possível registrar a movimentação financeira.", error);
        setToast(error instanceof Error ? error.message : "Não foi possível registrar a movimentação.");
      }
      return;
    }
    setFinancialTransactions((current) => [{
      id: createId(),
      kind: movement.kind,
      source: "manual",
      description: movement.description,
      amount: movement.kind === "income" ? movement.amount : -movement.amount,
      occurredOn: movement.occurredOn,
      paymentMethod: movement.paymentMethod,
    }, ...current]);
    setToast("Movimentação registrada neste dispositivo.");
  };

  const clearCashflow = async () => {
    const clearedIds = new Set(clearedFinancialTransactionIds);
    const visibleTransactions = financialTransactions.filter((transaction) => !clearedIds.has(transaction.id));
    const transactionCount = visibleTransactions.length;
    if (transactionCount === 0) {
      setToast("Não há movimentações no fluxo de caixa para apagar.");
      return;
    }
    if (!window.confirm(`Apagar ${transactionCount} movimentação(ões) do fluxo de caixa? Os pedidos, despesas e o histórico auditável serão preservados.`)) return;

    let clearedCount = transactionCount;
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { clearFinancialTransactions } = await loadAdminStore();
        clearedCount = await clearFinancialTransactions(adminStoreId);
      } catch (error) {
        console.error("Não foi possível apagar as movimentações do fluxo de caixa.", error);
        setToast(error instanceof Error ? error.message : "Não foi possível apagar as movimentações.");
        return;
      }
    }
    setClearedFinancialTransactionIds((current) => [...new Set([...current, ...financialTransactions.map((transaction) => transaction.id)])]);
    if (supabase) setAdminDataReloadKey((current) => current + 1);
    setToast(clearedCount === 0
      ? "As movimentações já haviam sido apagadas."
      : `${clearedCount} movimentação(ões) removida(s) do fluxo. O histórico foi preservado.`);
  };

  const clearExpenses = async () => {
    if (expenses.length === 0) {
      setToast("Não há despesas para apagar.");
      return;
    }
    if (!window.confirm("Apagar todas as despesas registradas? Os pedidos e o histórico do caixa serão preservados.")) return;
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { clearStoreExpenses } = await loadAdminStore();
        await clearStoreExpenses(adminStoreId);
      } catch (error) {
        console.error("Não foi possível apagar as despesas.", error);
        setToast(error instanceof Error ? error.message : "Não foi possível apagar as despesas.");
        return;
      }
      setAdminDataReloadKey((current) => current + 1);
    } else {
      setExpenses([]);
    }
    setToast("Todas as despesas foram apagadas.");
  };

  const clearReceipts = async () => {
    const confirmedCount = orders.filter((order) => order.paidAt).length;
    if (confirmedCount === 0) {
      setToast("Não há recebimentos confirmados para apagar.");
      return;
    }
    if (!window.confirm("Apagar os recebimentos confirmados? Os pedidos serão mantidos e voltam a aguardar confirmação.")) return;
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { clearStoreReceipts } = await loadAdminStore();
        await clearStoreReceipts(adminStoreId);
      } catch (error) {
        console.error("Não foi possível apagar os recebimentos.", error);
        setToast(error instanceof Error ? error.message : "Não foi possível apagar os recebimentos.");
        return;
      }
      setAdminDataReloadKey((current) => current + 1);
    } else {
      setOrders((current) => current.map((order) => ({ ...order, paidAt: undefined })));
      setFinancialTransactions((current) => current.filter((transaction) => transaction.source !== "order"));
    }
    setToast("Todos os recebimentos confirmados foram apagados.");
  };

  const clearFinancialResult = async () => {
    if (expenses.length === 0 && !orders.some((order) => order.paidAt)) {
      setToast("Não há resultado financeiro para apagar.");
      return;
    }
    if (!window.confirm("Apagar o resultado financeiro? Despesas e confirmações de recebimento serão removidas; os pedidos serão preservados.")) return;
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { clearStoreFinancialResult } = await loadAdminStore();
        await clearStoreFinancialResult(adminStoreId);
      } catch (error) {
        console.error("Não foi possível apagar o resultado financeiro.", error);
        setToast(error instanceof Error ? error.message : "Não foi possível apagar o resultado.");
        return;
      }
      setAdminDataReloadKey((current) => current + 1);
    } else {
      setExpenses([]);
      setOrders((current) => current.map((order) => ({ ...order, paidAt: undefined })));
      setFinancialTransactions((current) => current.filter((transaction) => transaction.source !== "order" && transaction.source !== "expense"));
    }
    setToast("O resultado financeiro foi apagado.");
  };

  const clearAllFinances = async () => {
    if (expenses.length === 0
      && !orders.some((order) => order.paidAt)
      && financialTransactions.length === 0) {
      setToast("Não há dados financeiros para apagar.");
      return;
    }
    if (!window.confirm("Apagar caixa, despesas, recebimentos e resultado financeiro? Os pedidos e produtos serão preservados.")) return;
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { clearAllStoreFinances } = await loadAdminStore();
        await clearAllStoreFinances(adminStoreId);
      } catch (error) {
        console.error("Não foi possível apagar todos os dados financeiros.", error);
        setToast(error instanceof Error ? error.message : "Não foi possível apagar os dados financeiros.");
        return;
      }
      setClearedFinancialTransactionIds((current) => [...new Set([...current, ...financialTransactions.map((transaction) => transaction.id)])]);
      setAdminDataReloadKey((current) => current + 1);
    } else {
      setExpenses([]);
      setOrders((current) => current.map((order) => ({ ...order, paidAt: undefined })));
      setFinancialTransactions([]);
      setClearedFinancialTransactionIds([]);
    }
    setToast("Caixa, despesas, recebimentos e resultado foram apagados.");
  };

  const saveFinanceSettingsHandler = async (settings: FinanceSettings) => {
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { saveFinanceSettings } = await loadAdminStore();
        await saveFinanceSettings(adminStoreId, settings);
      } catch (error) {
        console.error("Não foi possível salvar as configurações financeiras.", error);
        setToast(error instanceof Error ? error.message : "Não foi possível salvar as configurações financeiras.");
        return;
      }
    }
    setFinanceSettings(settings);
    setToast("Configurações financeiras salvas.");
  };

  const advanceOrder = async (orderId: string) => {
    const currentOrder = orders.find((order) => order.id === orderId);
    if (!currentOrder || currentOrder.status === "Concluído" || currentOrder.status === "Cancelado") return;
    const next: Order["status"] = currentOrder.status === "Recebido"
      ? "Em preparo"
      : currentOrder.status === "Em preparo"
        ? currentOrder.fulfillment === "Retirada" ? "Pronto para retirada" : "Saiu para entrega"
        : "Concluído";
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { updateOrderStatus } = await loadAdminStore();
        await updateOrderStatus(adminStoreId, orderId, next);
      } catch (error) {
        console.error("Não foi possível atualizar o status do pedido.", error);
        setToast("Não foi possível atualizar o status do pedido.");
        return;
      }
    }
    setOrders((current) => current.map((order) => order.id === orderId ? { ...order, status: next } : order));
    setToast("Status do pedido atualizado.");
  };

  const removeOrdersByStatus = async (status: "Concluído" | "Cancelado") => {
    const orderCount = orders.filter((order) => order.status === status).length;
    if (orderCount === 0) return;
    const statusLabel = status === "Concluído" ? "finalizado" : "cancelado";
    const orderLabel = `${orderCount} pedido${orderCount === 1 ? "" : "s"} ${statusLabel}${orderCount === 1 ? "" : "s"}`;
    const customerVisibilityNote = status === "Cancelado" ? " e não poderão mais ser consultados pelos clientes" : "";
    if (!window.confirm(`Apagar ${orderLabel}? Os pedidos e os itens associados serão removidos permanentemente e deixarão de aparecer nos relatórios${customerVisibilityNote}.`)) return;

    let deletedCount = orderCount;
    if (supabase) {
      if (!adminStoreId) {
        setToast("A loja ainda não foi carregada.");
        return;
      }
      try {
        const { deleteOrdersByStatus } = await loadAdminStore();
        deletedCount = await deleteOrdersByStatus(adminStoreId, status);
      } catch (error) {
        console.error(`Não foi possível excluir os pedidos ${statusLabel}s.`, error);
        setToast(`Não foi possível excluir os pedidos ${statusLabel}s.`);
        return;
      }
    }

    setOrders((current) => current.filter((order) => order.status !== status));
    const deletedLabel = `${deletedCount} pedido${deletedCount === 1 ? "" : "s"} ${statusLabel}${deletedCount === 1 ? "" : "s"}`;
    setToast(deletedCount === 0
      ? `Nenhum pedido ${statusLabel} foi encontrado.`
      : `${deletedLabel} excluído${deletedCount === 1 ? "" : "s"}.`);
  };

  const openCustomerStore = () => {
    window.open(customerStorePath, "_blank", "noopener,noreferrer");
  };

  const findCustomerOrder = useCallback(async (displayId: string, phone: string): Promise<Order | null> => {
    if (!supabase) return null;
    return fetchPublicOrder(tenantSlug, displayId, phone);
  }, [tenantSlug]);

  const findCustomerOrders = useCallback(async (customerName: string, phone: string): Promise<Order[]> => {
    if (!supabase) return [];
    return fetchPublicOrdersByCustomer(tenantSlug, customerName, phone);
  }, [tenantSlug]);

  const cancelCustomerOrderByBuyer = useCallback(async (displayId: string, phone: string): Promise<boolean> => {
    if (!supabase) return false;
    const cancelled = await cancelCustomerOrder(tenantSlug, displayId, phone);
    if (cancelled) {
      try {
        const storefront = await fetchPublicStorefront(tenantSlug);
        setProducts(storefront.products);
        setOffers(storefront.offers);
      } catch (error) {
        console.error("O pedido foi cancelado, mas não foi possível atualizar o catálogo.", error);
      }
    }
    return cancelled;
  }, [tenantSlug]);

  const placeOrder = async (details: {
    customer: string;
    phone: string;
    fulfillment: "Entrega" | "Retirada";
    address: string;
    payment: string;
    receiptData?: string;
    receiptName?: string;
    lines: { productId: number; quantity: number }[];
  }): Promise<Order | null> => {
    if (isCustomerStore && supabase) {
      try {
        const order = await createPublicOrder(tenantSlug, details);
        setProducts((current) => current.map((product) => {
          const orderedLine = details.lines.find((line) => line.productId === product.id);
          if (!orderedLine) return product;
          const remainingStock = Math.max(0, product.stock - orderedLine.quantity);
          return { ...product, stock: remainingStock, available: remainingStock > 0 && product.available };
        }));
        void fetchPublicStorefront(tenantSlug).then((storefront) => {
          setProducts(storefront.products);
          setOffers(storefront.offers);
        }).catch((error: unknown) => {
          console.error("Não foi possível atualizar o catálogo após o pedido.", error);
        });
        return order;
      } catch (error) {
        console.error("Não foi possível enviar o pedido à loja.", error);
        throw error;
      }
    }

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
      id: `#${createId().slice(0, 8).toUpperCase()}`,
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

  if (import.meta.env.MODE === "pages-supabase" && !supabase && !isCustomerStore) {
    return <main className="auth-page"><section className="auth-card">
      <span className="auth-brand-mark"><Icon name="leaf" size={22} /></span>
      <span className="eyebrow">PAINEL INDISPONÍVEL</span>
      <h1>Login não configurado</h1>
      <p>Configure as credenciais do Supabase para habilitar o acesso seguro ao painel.</p>
    </section></main>;
  }

  if (isCustomerStore) {
    if (storefrontStatus === "loading") {
      return <main className="shop-shell"><section className="shop-empty" role="status"><h2>Carregando a feira...</h2></section></main>;
    }
    if (storefrontStatus === "error") {
      return <main className="shop-shell"><section className="shop-empty" role="alert"><h2>Vitrine indisponível</h2><p>{storefrontError}</p></section></main>;
    }
    return <CustomerStore products={products} offers={offers} deliveryFee={deliveryFee} freeDelivery={freeDelivery} storeSettings={storeSettings} panelPath={adminPanelPath(tenantSlug)} storeSlug={tenantSlug} canTrackOrders={Boolean(supabase)} onPlaceOrder={placeOrder} onFindOrder={findCustomerOrder} onFindOrdersByCustomer={findCustomerOrders} onCancelOrder={cancelCustomerOrderByBuyer} />;
  }

  if (supabase && !authReady) {
    return <div className="auth-page"><div className="auth-card auth-loading" role="status"><span className="auth-brand-mark"><Icon name="leaf" size={22} /></span><strong>Verificando acesso...</strong></div></div>;
  }

  if (supabase && !session) {
    return <AdminLogin email={loginEmail} password={loginPassword} error={authError} notice={authNotice} isSubmitting={isSigningIn} storePath={customerStorePath} onEmailChange={setLoginEmail} onPasswordChange={setLoginPassword} onSubmit={signIn} onSignUp={signUp} />;
  }

  if (supabase && session && adminDataStatus === "loading") {
    return <div className="auth-page"><div className="auth-card auth-loading" role="status"><span className="auth-brand-mark"><Icon name="leaf" size={22} /></span><strong>Carregando os dados da loja...</strong></div></div>;
  }

  if (supabase && session && adminDataStatus === "error") {
    return <main className="auth-page"><section className="auth-card">
      <span className="auth-brand-mark"><Icon name="leaf" size={22} /></span>
      <span className="eyebrow">CONFIGURAÇÃO DA LOJA</span>
      <h1>Não foi possível abrir o painel</h1>
      <p>Confira se as migrations foram aplicadas e se esta conta possui uma loja vinculada.</p>
      <p className="auth-error" role="alert">{adminDataError}</p>
      <button className="button-primary auth-submit" onClick={() => setAdminDataReloadKey((current) => current + 1)}>Tentar novamente</button>
      <button className="button-secondary auth-submit" onClick={() => { void signOut(); }}>Sair</button>
    </section></main>;
  }

  if (supabase && session && adminDataStatus === "missing") {
    return <CreateStorePage error={storeCreationError} isSubmitting={isCreatingStore} onSubmit={createStore} onSignOut={() => { void signOut(); }} />;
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
          <span className="brand-copy"><strong>feira<span>familia</span></strong><small>Painel do lojista</small></span>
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
          {adminDataWarning && <div className="admin-data-warning" role="alert">{adminDataWarning}</div>}
          {page === "Início" && <Dashboard products={products} orders={orders} onNavigate={navigate} onAdvance={advanceOrder} />}
          {page === "Produtos" && <ProductsPage products={filteredProducts} allProducts={products} category={category} query={query} setCategory={setCategory} setQuery={setQuery} onToggle={toggleProduct} onAdd={openNewProduct} onEdit={openEditProduct} onDuplicate={duplicateProduct} onDelete={deleteProduct} isRemote={!!supabase} />}
          {page === "Pedidos" && <OrdersPage orders={orders} onAdvance={advanceOrder} onDeleteOrders={(status) => { void removeOrdersByStatus(status); }} isRemote={!!supabase} />}
          {page === "Ofertas" && <OffersPage products={products} offers={offers} onSave={saveOffer} onToggle={toggleOffer} onDelete={deleteOffer} onNavigate={navigate} onToast={setToast} />}
          {page === "Minha loja" && <StorePage deliveryFee={deliveryFee} freeDelivery={freeDelivery} settings={storeSettings} tenantSlug={activeStoreSlug} onDeliveryFeeChange={setDeliveryFee} onFreeDeliveryChange={setFreeDelivery} onOpenStore={openCustomerStore} onSaveSettings={saveStoreSettings} onToast={setToast} />}
          {page === "Mais" && <MorePage onNavigate={navigate} onToast={setToast} />}
          {page === "Relatórios" && <ReportsPage orders={orders} isRemote={!!supabase} />}
          {page === "Financeiro" && <FinancePage
            orders={orders}
            expenses={expenses}
            transactions={financialTransactions}
            clearedTransactionIds={clearedFinancialTransactionIds}
            financeSettings={financeSettings}
            products={products}
            onAddExpense={addExpense}
            onUpdateExpense={updateExpenseRecord}
            onDeleteExpense={deleteExpense}
            onConfirmPayment={confirmPayment}
            onAddMovement={addManualMovement}
            onClearCashflow={clearCashflow}
            onClearExpenses={clearExpenses}
            onClearReceipts={clearReceipts}
            onClearFinancialResult={clearFinancialResult}
            onClearAllFinances={clearAllFinances}
            onSaveFinanceSettings={saveFinanceSettingsHandler}
            onToast={setToast}
            isRemote={!!supabase}
          />}
          {page === "Configurações" && <SettingsPage settings={storeSettings} onSave={saveStoreSettings} isRemote={!!supabase} />}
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
          <div className="form-grid"><label>Preço<input inputMode="decimal" value={productPrice} onChange={(event) => setProductPrice(event.target.value)} placeholder="0,00" /></label><label>Custo unitário (R$)<input inputMode="decimal" value={productCostPrice} onChange={(event) => setProductCostPrice(event.target.value)} placeholder="Opcional" /></label><label>Unidade<select value={productUnit} onChange={(event) => setProductUnit(event.target.value)}><option>kg</option><option>gramas</option><option>un.</option><option>dúzia</option><option>bandeja</option><option>pacote</option><option>litro</option><option>caixa</option></select></label><label>Categoria<select value={productCategory} onChange={(event) => setProductCategory(event.target.value)}><option>Frutas</option><option>Verduras</option><option>Legumes</option><option>Mercearia</option></select></label>          <label>Estoque<input type="number" min="0" step={productUnit === "kg" ? "0.5" : "1"} value={productStock} onChange={(event) => setProductStock(event.target.value)} /></label></div>
          <p className="form-note">{supabase ? "O produto será salvo no banco de dados da loja." : "O produto será salvo apenas neste dispositivo nesta versão inicial."}</p>
          <div className="modal-actions"><button type="button" className="button-secondary" onClick={() => setShowProductForm(false)}>Cancelar</button><button type="submit" className="button-primary">{editingProduct ? "Salvar alterações" : "Adicionar produto"}</button></div>
        </form>
      </div>}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function CreateStorePage({ error, isSubmitting, onSubmit, onSignOut }: {
  error: string;
  isSubmitting: boolean;
  onSubmit: (name: string, slug: string) => Promise<void>;
  onSignOut: () => void;
}) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [validationError, setValidationError] = useState("");

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedSlug = slug.trim().toLowerCase();
    if (!name.trim()) {
      setValidationError("Informe o nome da loja.");
      return;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalizedSlug)
      || ["painel", "loja", "feira-delivery"].includes(normalizedSlug)) {
      setValidationError("Escolha um endereço sem espaços, usando letras minúsculas, números e hífens.");
      return;
    }
    setValidationError("");
    void onSubmit(name.trim(), normalizedSlug);
  };

  return <main className="auth-page"><section className="auth-card">
    <span className="auth-brand-mark"><Icon name="store" size={22} /></span>
    <span className="eyebrow">SUA LOJA</span>
    <h1>Crie sua loja</h1>
    <p>Escolha o nome e o endereço público da sua vitrine.</p>
    <form className="auth-form" onSubmit={submit}>
      <label>Nome da loja<input required maxLength={60} value={name} onChange={(event) => {
        const nextName = event.target.value;
        setName(nextName);
        if (!slugEdited) {
          setSlug(nextName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60).replace(/-$/g, ""));
        }
      }} placeholder="Ex.: Feira do João" /></label>
      <label>Endereço da loja<input required maxLength={60} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={slug} onChange={(event) => {
        setSlugEdited(true);
        setSlug(event.target.value);
      }} placeholder="feira-do-joao" /></label>
      {(validationError || error) && <p className="auth-error" role="alert">{validationError || error}</p>}
      <button className="button-primary auth-submit" type="submit" disabled={isSubmitting}>{isSubmitting ? "Criando loja..." : "Criar minha loja"}</button>
    </form>
    <button className="auth-public-link" type="button" onClick={onSignOut}>Sair da conta</button>
  </section></main>;
}

function AdminLogin({ email, password, error, notice, isSubmitting, storePath, onEmailChange, onPasswordChange, onSubmit, onSignUp }: {
  email: string;
  password: string;
  error: string;
  notice: string;
  isSubmitting: boolean;
  storePath: string;
  onEmailChange: (email: string) => void;
  onPasswordChange: (password: string) => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onSignUp: (email: string, password: string, confirmation: string) => Promise<boolean>;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [confirmation, setConfirmation] = useState("");

  const submitSignUp = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (await onSignUp(email, password, confirmation)) {
      setMode("login");
      setConfirmation("");
    }
  };

  return <main className="auth-page">
    <section className="auth-card">
      <span className="auth-brand-mark"><Icon name="leaf" size={22} /></span>
      <span className="eyebrow">{mode === "login" ? "ÁREA DO LOJISTA" : "NOVA CONTA"}</span>
      <h1>{mode === "login" ? "Entrar no painel" : "Criar conta"}</h1>
      <p>{mode === "login" ? "Entre para administrar sua loja ou crie uma conta para começar." : "Use seu e-mail para criar uma conta de lojista."}</p>
      {mode === "login" ? <form className="auth-form" onSubmit={onSubmit}>
        <label>E-mail<input type="email" autoComplete="username" required value={email} onChange={(event) => onEmailChange(event.target.value)} placeholder="voce@email.com" /></label>
        <label>Senha<input type="password" autoComplete="current-password" required value={password} onChange={(event) => onPasswordChange(event.target.value)} placeholder="Sua senha" /></label>
        {error && <p className="auth-error" role="alert">{error}</p>}
        {notice && <p className="auth-notice" role="status">{notice}</p>}
        <button className="button-primary auth-submit" type="submit" disabled={isSubmitting}>{isSubmitting ? "Entrando..." : "Entrar"}</button>
      </form> : <form className="auth-form" onSubmit={(event) => { void submitSignUp(event); }}>
        <label>E-mail<input type="email" autoComplete="email" required value={email} onChange={(event) => onEmailChange(event.target.value)} placeholder="voce@email.com" /></label>
        <label>Senha<input type="password" autoComplete="new-password" minLength={6} required value={password} onChange={(event) => onPasswordChange(event.target.value)} placeholder="Mínimo de 6 caracteres" /></label>
        <label>Confirmar senha<input type="password" autoComplete="new-password" minLength={6} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} placeholder="Digite a senha novamente" /></label>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="button-primary auth-submit" type="submit" disabled={isSubmitting}>{isSubmitting ? "Criando conta..." : "Criar minha conta"}</button>
      </form>}
      <button className="auth-public-link" type="button" onClick={() => setMode(mode === "login" ? "signup" : "login")}>
        {mode === "login" ? "Ainda não tem conta? Criar conta" : "Já tem conta? Entrar"}
      </button>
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
  const periodOrders = orders.filter((order) => order.status !== "Cancelado" && orderMatchesDashboardPeriod(order, period, now));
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
    <section className="welcome-row"><div><span className="eyebrow">{today.toLocaleUpperCase("pt-BR")}</span><h1>{greeting} <span>{hour < 18 ? "☀️" : "🌙"}</span></h1><p>Resumo da sua loja: {periodLabel.toLocaleLowerCase("pt-BR")}.</p></div><button className="button-primary" onClick={() => onNavigate("Produtos")}><Icon name="plus" size={18} /> Adicionar produto</button></section>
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
  const nextLabel: Record<Order["status"], string> = { Recebido: "Aceitar", "Em preparo": order.fulfillment === "Retirada" ? "Pronto p/ retirada" : "Pronto", "Saiu para entrega": "Concluir", "Pronto para retirada": "Concluir retirada", Concluído: "Concluído", Cancelado: "Cancelado" };
  return <>
    <div className="order-row">
      <div className="order-number"><strong>{order.id}</strong><small>{orderDateTimeLabel(order)}</small></div>
      <div className="order-customer">
        <span className="customer-avatar">{order.customer.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span>
        <span><strong>{order.customer}</strong><small>{order.items} {order.items === 1 ? "item" : "itens"} · {order.fulfillment}{order.receiptData && <> · <button type="button" className="order-receipt-dashboard" onClick={() => setShowReceipt(true)}>Ver comprovante Pix</button></>}</small></span>
      </div>
      <strong className="order-total">{money(order.total)}</strong>
      <span className={`status-pill ${statusClass}`}><i />{order.status}</span>
      <button className="order-action" disabled={order.status === "Concluído" || order.status === "Cancelado"} onClick={() => onAdvance(order.id)}>{nextLabel[order.status]}</button>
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
  const isPdf = order.receiptData.startsWith("data:application/pdf;base64,");
  return <div className="receipt-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="receipt-modal" role="dialog" aria-modal="true" aria-label={`Comprovante Pix do pedido ${order.id}`}>
      <div className="receipt-modal-heading"><div><strong>Comprovante Pix</strong><small>{order.id} · {order.receiptName || "Comprovante enviado pelo cliente"}</small></div><button type="button" className="close-button" onClick={onClose} aria-label="Fechar comprovante">×</button></div>
      {isPdf
        ? <iframe className="receipt-modal-document" src={order.receiptData} title={`Comprovante Pix em PDF do pedido ${order.id}`} />
        : <img className="receipt-modal-image" src={order.receiptData} alt={`Comprovante Pix enviado para o pedido ${order.id}`} />}
    </section>
  </div>;
}

function ProductsPage({ products, allProducts, category, query, setCategory, setQuery, onToggle, onAdd, onEdit, onDuplicate, onDelete, isRemote }: { products: Product[]; allProducts: Product[]; category: string; query: string; setCategory: (value: string) => void; setQuery: (value: string) => void; onToggle: (id: number) => void; onAdd: () => void; onEdit: (product: Product) => void; onDuplicate: (product: Product) => void; onDelete: (product: Product) => void; isRemote: boolean }) {
  const categories = ["Todos", ...new Set(allProducts.map((product) => product.category))];
  return <>
    <section className="page-title-row">
      <div><span className="eyebrow">SEU CATÁLOGO</span><h1>Produtos <span className="title-count">{allProducts.length}</span></h1><p>Organize sua vitrine e mantenha tudo fresquinho.</p></div>
      <button className="button-primary" onClick={onAdd}><Icon name="plus" size={18} /> Novo produto</button>
    </section>
    {allProducts.length > 0 && <div className="product-toolbar">
      <label className="search-field"><Icon name="search" size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar produto..." /></label>
      <div className="filter-chips">{categories.map((item) => <button key={item} className={category === item ? "selected" : ""} onClick={() => setCategory(item)}>{item}</button>)}</div>
    </div>}
    <section className="panel product-table">
      {allProducts.length > 0 && <div className="product-table-head"><span>PRODUTO</span><span>CATEGORIA</span><span>PREÇO</span><span>ESTOQUE</span><span>DISPONÍVEL</span><span /></div>}
      {products.length === 0 && <div className="empty-state">
        <span>{allProducts.length === 0 ? "🧺" : "🔎"}</span>
        <strong>{allProducts.length === 0 ? "Sua vitrine começa por aqui" : "Nenhum produto encontrado"}</strong>
        <p>{allProducts.length === 0 ? "Adicione seu primeiro produto e escolha uma foto da galeria." : "Tente mudar a busca ou o filtro da categoria."}</p>
        {allProducts.length === 0 && <button className="button-primary" onClick={onAdd}><Icon name="plus" size={16} /> Adicionar primeiro produto</button>}
      </div>}
      {products.map((product) => <div className="product-row" key={product.id}>
        <div className="product-name-cell">{product.image ? <img className="product-thumb product-photo" src={product.image} alt="" /> : <span className={`product-thumb ${product.color}`}>{product.emoji}</span>}<strong>{product.name}</strong></div>
        <span className="product-category">{product.category}</span>
        <strong className="product-price">{money(product.price)} <small>/ {product.unit}</small></strong>
        <span className={`stock-value ${product.stock <= 3 ? "low" : ""}`}>{product.stock === 0 ? "Sem estoque" : `${product.stock} ${product.unit}`}{product.stock > 0 && product.stock <= 3 && <small>Estoque baixo</small>}</span>
        <button className={`toggle ${product.available ? "on" : ""}`} disabled={product.stock === 0} onClick={() => onToggle(product.id)} aria-label={`${product.available ? "Desativar" : product.stock === 0 ? "Sem estoque" : "Ativar"} ${product.name}`} aria-pressed={product.available}><i /></button>
        <details className="product-actions" onClick={(event) => { if (event.target instanceof HTMLButtonElement) event.currentTarget.open = false; }}>
          <summary aria-label={`Opções de ${product.name}`}>···</summary>
          <div className="product-menu"><button onClick={() => onEdit(product)}>Editar</button><button onClick={() => onDuplicate(product)}>Duplicar</button><button className="danger-action" onClick={() => onDelete(product)}>Excluir</button></div>
        </details>
      </div>)}
    </section>
    {allProducts.length > 0 && <p className="local-data-note"><span>ⓘ</span> {isRemote ? "Alterações sincronizadas com o Supabase." : "Alterações do catálogo ficam salvas localmente neste dispositivo."}</p>}
  </>;
}

function OrdersPage({ orders, onAdvance, onDeleteOrders, isRemote }: { orders: Order[]; onAdvance: (id: string) => void; onDeleteOrders: (status: "Concluído" | "Cancelado") => void; isRemote: boolean }) {
  const [filter, setFilter] = useState("Todos");
  const filters = ["Todos", "Recebido", "Em preparo", "Saiu para entrega", "Pronto para retirada", "Concluído", "Cancelado"];
  const completedCount = orders.filter((order) => order.status === "Concluído").length;
  const cancelledCount = orders.filter((order) => order.status === "Cancelado").length;
  const completedLabel = `${completedCount} pedido${completedCount === 1 ? "" : "s"} finalizado${completedCount === 1 ? "" : "s"}`;
  const cancelledLabel = `${cancelledCount} pedido${cancelledCount === 1 ? "" : "s"} cancelado${cancelledCount === 1 ? "" : "s"}`;
  const visible = filter === "Todos" ? orders : orders.filter((order) => order.status === filter);
  return <>
    <section className="page-title-row">
      <div><span className="eyebrow">ACOMPANHE CADA ETAPA</span><h1>Pedidos <span className="title-count">{orders.filter((order) => order.status !== "Concluído" && order.status !== "Cancelado").length}</span></h1><p>Acompanhe e atualize cada pedido da sua loja.</p></div>
      <div className="orders-page-actions">
        {completedCount > 0 && <button type="button" className="button-secondary delete-completed-orders-button" onClick={() => onDeleteOrders("Concluído")} aria-label={`Apagar ${completedLabel}`}>
          <Icon name="trash" size={15} /> Apagar finalizados ({completedCount})
        </button>}
        {cancelledCount > 0 && <button type="button" className="button-secondary delete-cancelled-orders-button" onClick={() => onDeleteOrders("Cancelado")} aria-label={`Apagar ${cancelledLabel}`}>
          <Icon name="trash" size={15} /> Apagar cancelados ({cancelledCount})
        </button>}
        {orders.length > 0 && <span className="live-indicator"><i /> {isRemote ? "Supabase" : "Atualização local"}</span>}
      </div>
    </section>
    {orders.length > 0 && <div className="filter-chips order-filters">{filters.map((item) => <button key={item} className={filter === item ? "selected" : ""} onClick={() => setFilter(item)}>{item}</button>)}</div>}
    <section className="orders-page-list">
      {visible.length === 0 && <div className="panel empty-state"><span>🛍️</span><strong>Nenhum pedido por aqui</strong><p>Quando seus clientes fizerem pedidos, eles aparecerão aqui.</p></div>}
      {visible.map((order) => <article className="panel order-card" key={order.id}>
        <div className="order-card-top"><div><strong>{order.id}</strong><span>{orderDateTimeLabel(order)}</span></div><span className={`status-pill ${order.status.toLowerCase().replaceAll(" ", "-")}`}><i />{order.status}</span></div>
        <div className="order-card-customer"><span className="customer-avatar">{order.customer.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span><div><strong>{order.customer}</strong><small>{order.phone} · {order.fulfillment}</small></div><strong className="order-total">{money(order.total)}</strong></div>
        <div className="order-details"><strong>Itens do pedido</strong>{order.lines.map((line, index) => <span key={`${line.name}-${index}`}>{line.quantity.toLocaleString("pt-BR")} {line.unit} · {line.name} <b>{money(line.quantity * line.unitPrice)}</b></span>)}<span>Subtotal <b>{money(order.subtotal)}</b></span>{order.fulfillment === "Entrega" && <span>Entrega <b>{money(order.deliveryFee)}</b></span>}{order.fulfillment === "Entrega" && <p><strong>Endereço:</strong> {order.address}</p>}<p><strong>Pagamento:</strong> {order.payment}</p>{order.receiptData && <p className="order-receipt"><strong>Comprovante Pix:</strong> <ReceiptViewer order={order} className="receipt-view-button" /></p>}</div>
        <button className="order-card-action" disabled={order.status === "Concluído" || order.status === "Cancelado"} onClick={() => onAdvance(order.id)}>{order.status === "Recebido" ? "Aceitar pedido" : order.status === "Em preparo" ? order.fulfillment === "Retirada" ? "Pronto para retirada" : "Marcar como pronto" : order.status === "Saiu para entrega" || order.status === "Pronto para retirada" ? order.fulfillment === "Retirada" ? "Concluir retirada" : "Concluir pedido" : order.status === "Cancelado" ? "Pedido cancelado" : "Pedido concluído"}{order.status !== "Concluído" && order.status !== "Cancelado" && <Icon name="arrow" size={16} />}</button>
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
      id: editingOffer?.id ?? createId(),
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
        <div className="preview-info"><div className="preview-logo">{storeInitial(settings.name)}</div><div><h2>{settings.name}</h2><p>{settings.description}</p><span className="store-url">feirafamilia.com.br/{tenantSlug}</span></div></div>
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

function FinancePage({ orders, expenses, transactions, clearedTransactionIds, financeSettings, products, onAddExpense, onUpdateExpense, onDeleteExpense, onConfirmPayment, onAddMovement, onClearCashflow, onClearExpenses, onClearReceipts, onClearFinancialResult, onClearAllFinances, onSaveFinanceSettings, onToast, isRemote }: {
  orders: Order[];
  expenses: Expense[];
  transactions: FinancialTransaction[];
  clearedTransactionIds: string[];
  financeSettings: FinanceSettings;
  products: Product[];
  onAddExpense: (expense: Omit<Expense, "id">) => void;
  onUpdateExpense: (expense: Expense) => void;
  onDeleteExpense: (expenseId: string) => void;
  onConfirmPayment: (databaseOrderId: string) => void;
  onAddMovement: (movement: { kind: "income" | "expense"; description: string; amount: number; occurredOn: string; paymentMethod: string }) => void;
  onClearCashflow: () => void;
  onClearExpenses: () => void;
  onClearReceipts: () => void;
  onClearFinancialResult: () => void;
  onClearAllFinances: () => void;
  onSaveFinanceSettings: (settings: FinanceSettings) => void;
  onToast: (message: string) => void;
  isRemote: boolean;
}) {
  const today = localDateValue();
  const [fromDate, setFromDate] = useState(() => `${today.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(today);
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [expenseDescription, setExpenseDescription] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState(today);
  const [expenseDueDate, setExpenseDueDate] = useState(today);
  const [expenseCategory, setExpenseCategory] = useState("Mercadorias");
  const [expenseStatus, setExpenseStatus] = useState<Expense["status"]>("pending");
  const [showMovementForm, setShowMovementForm] = useState(false);
  const [movementKind, setMovementKind] = useState<"income" | "expense">("income");
  const [movementDescription, setMovementDescription] = useState("");
  const [movementAmount, setMovementAmount] = useState("");
  const [movementDate, setMovementDate] = useState(today);
  const [movementMethod, setMovementMethod] = useState("Dinheiro");
  const [settingsDraft, setSettingsDraft] = useState(financeSettings);

  useEffect(() => setSettingsDraft(financeSettings), [financeSettings]);

  const validRange = fromDate <= toDate;
  const isInRange = (date: string) => validRange && date >= fromDate && date <= toDate;
  const clearedTransactionIdSet = new Set(clearedTransactionIds);
  const visibleTransactions = transactions.filter((transaction) => !clearedTransactionIdSet.has(transaction.id));
  const paidOrders = orders.filter((order) => order.paidAt && order.status !== "Cancelado");
  const rangeOrders = paidOrders.filter((order) => isInRange(order.paidAt!.slice(0, 10)));
  const rangeExpenses = expenses.filter((expense) => isInRange(expense.date));
  const rangeTransactions = transactions.filter((transaction) => isInRange(transaction.occurredOn));
  const visibleRangeTransactions = rangeTransactions.filter((transaction) => !clearedTransactionIdSet.has(transaction.id));
  const rangeOrderTransactions = rangeTransactions.filter((transaction) => transaction.source === "order");
  const transactionById = new Map(transactions.map((transaction) => [transaction.id, transaction]));
  const orderProfitContribution = rangeOrderTransactions.reduce((sum, transaction) => sum + transaction.amount, 0);
  const expenseTotal = rangeExpenses.reduce((sum, expense) => sum + expense.amount, 0);
  const revenueEffect = (transaction: FinancialTransaction) => {
    if (transaction.kind === "income") return transaction.amount;
    if (transaction.kind !== "adjustment" || !transaction.reversesId) return 0;
    return transactionById.get(transaction.reversesId)?.kind === "income" ? transaction.amount : 0;
  };
  const revenue = rangeOrderTransactions.reduce((sum, transaction) => sum + revenueEffect(transaction), 0);
  const profit = orderProfitContribution - expenseTotal;
  const cashBalance = transactions.reduce((sum, transaction) => sum + transaction.amount, 0);
  const rangeCashBalance = visibleRangeTransactions.reduce((sum, transaction) => sum + transaction.amount, 0);
  const margin = orderProfitContribution !== 0 ? (profit / revenue) * 100 : 0;
  const unpaidOrders = orders.filter((order) => !order.paidAt && order.status !== "Cancelado");
  const overdueExpenses = expenses.filter((expense) => expense.status === "pending" && expense.dueDate < today);
  const overdueOrders = unpaidOrders.filter((order) => Boolean(order.paymentDueDate && order.paymentDueDate < today));
  const sortedExpenses = [...expenses].sort((a, b) => b.date.localeCompare(a.date));
  const customCategories = [...new Set(expenses.map((expense) => expense.category))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const start = new Date(`${fromDate}T12:00:00`);
  const end = new Date(`${toDate}T12:00:00`);
  const rangeDays = validRange ? Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1) : 1;
  const previousEnd = new Date(start);
  previousEnd.setDate(previousEnd.getDate() - 1);
  const previousStart = new Date(previousEnd);
  previousStart.setDate(previousStart.getDate() - rangeDays + 1);
  const previousFrom = localDateValue(previousStart);
  const previousTo = localDateValue(previousEnd);
  const previousExpenses = expenses.filter((expense) => expense.date >= previousFrom && expense.date <= previousTo);
  const previousOrderTransactions = transactions.filter((transaction) => transaction.source === "order" && transaction.occurredOn >= previousFrom && transaction.occurredOn <= previousTo);
  const previousRevenue = previousOrderTransactions.reduce((sum, transaction) => sum + revenueEffect(transaction), 0);
  const previousOrderProfit = previousOrderTransactions.reduce((sum, transaction) => sum + transaction.amount, 0);
  const previousProfit = previousOrderProfit - previousExpenses.reduce((sum, expense) => sum + expense.amount, 0);
  const changePercent = (current: number, previous: number) => previous === 0
    ? current > 0 ? "+100%" : "—"
    : `${current >= previous ? "+" : ""}${(((current - previous) / Math.abs(previous)) * 100).toFixed(1).replace(".", ",")}%`;

  const paidToday = transactions.filter((transaction) => transaction.source === "order" && transaction.occurredOn === today).reduce((sum, transaction) => sum + revenueEffect(transaction), 0);
  const weekStartDate = new Date(`${today}T12:00:00`);
  weekStartDate.setDate(weekStartDate.getDate() - ((weekStartDate.getDay() + 6) % 7));
  const weekStart = localDateValue(weekStartDate);
  const paidThisWeek = transactions.filter((transaction) => transaction.source === "order" && transaction.occurredOn >= weekStart && transaction.occurredOn <= today).reduce((sum, transaction) => sum + revenueEffect(transaction), 0);
  const paidThisMonth = transactions.filter((transaction) => transaction.source === "order" && transaction.occurredOn.slice(0, 7) === today.slice(0, 7)).reduce((sum, transaction) => sum + revenueEffect(transaction), 0);

  const chartDays = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(`${toDate}T12:00:00`);
    date.setDate(date.getDate() - (6 - index));
    return localDateValue(date);
  });
  const chartValues = chartDays.map((date) => {
    const dayTransactions = visibleRangeTransactions.filter((transaction) => transaction.occurredOn === date);
    return {
      date,
      income: dayTransactions.filter((transaction) => transaction.amount > 0).reduce((sum, transaction) => sum + transaction.amount, 0),
      expense: Math.abs(dayTransactions.filter((transaction) => transaction.amount < 0).reduce((sum, transaction) => sum + transaction.amount, 0)),
    };
  });
  const chartMax = Math.max(1, ...chartValues.flatMap((item) => [item.income, item.expense]));

  const profitability = new Map<string, { name: string; unit: string; quantity: number; revenue: number; cost: number; known: boolean }>();
  for (const order of rangeOrders) {
    for (const line of order.lines) {
      const key = `${line.name}|${line.unit}`;
      const current = profitability.get(key) ?? { name: line.name, unit: line.unit, quantity: 0, revenue: 0, cost: 0, known: true };
      current.quantity += line.quantity;
      current.revenue += line.quantity * line.unitPrice;
      if (line.unitCost === null || line.unitCost === undefined) current.known = false;
      else current.cost += line.quantity * line.unitCost;
      profitability.set(key, current);
    }
  }
  const mostProfitable = [...profitability.values()]
    .sort((a, b) => (b.known ? b.revenue - b.cost : -Infinity) - (a.known ? a.revenue - a.cost : -Infinity))
    .slice(0, 5);
  const paymentMethods = [...new Set(rangeOrders.map((order) => order.payment))].map((method) => ({
    method,
    count: rangeOrders.filter((order) => order.payment === method).length,
    total: rangeOrders.filter((order) => order.payment === method).reduce((sum, order) => sum + order.total, 0),
  })).sort((a, b) => b.total - a.total);

  const openExpenseForm = (expense?: Expense) => {
    setEditingExpense(expense ?? null);
    setExpenseDescription(expense?.description ?? "");
    setExpenseAmount(expense ? String(expense.amount).replace(".", ",") : "");
    setExpenseDate(expense?.date ?? today);
    setExpenseDueDate(expense?.dueDate ?? today);
    setExpenseCategory(expense?.category ?? "Mercadorias");
    setExpenseStatus(expense?.status ?? "pending");
    setShowExpenseForm(true);
  };

  const submitExpense = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsedAmount = Number(expenseAmount.replace(",", "."));
    if (!expenseDescription.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0
      || !isExpenseCategory(expenseCategory) || !expenseDate || !expenseDueDate) {
      onToast("Informe descrição, valor, categoria e datas válidas para a despesa.");
      return;
    }
    const expense = {
      ...(editingExpense ? { id: editingExpense.id } : {}),
      description: expenseDescription.trim(),
      amount: parsedAmount,
      date: expenseDate,
      dueDate: expenseDueDate,
      category: expenseCategory.trim(),
      status: expenseStatus,
    };
    if (editingExpense) onUpdateExpense({ ...expense, id: editingExpense.id });
    else onAddExpense(expense);
    setShowExpenseForm(false);
  };

  const removeExpense = (expense: Expense) => {
    if (window.confirm(`Excluir a despesa "${expense.description}"? O histórico financeiro será preservado.`)) onDeleteExpense(expense.id);
  };

  const submitMovement = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsedAmount = Number(movementAmount.replace(",", "."));
    if (!movementDescription.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || !movementDate || !movementMethod.trim()) {
      onToast("Informe descrição, valor, data e forma de pagamento válidos.");
      return;
    }
    onAddMovement({
      kind: movementKind,
      description: movementDescription.trim(),
      amount: parsedAmount,
      occurredOn: movementDate,
      paymentMethod: movementMethod.trim(),
    });
    setShowMovementForm(false);
    setMovementDescription("");
    setMovementAmount("");
  };

  const exportCsv = () => {
    const rows = [
      ["Data", "Tipo", "Descrição", "Categoria/Origem", "Forma de pagamento", "Valor (R$)"],
      ...visibleRangeTransactions.map((transaction) => [
        transaction.occurredOn,
        transaction.amount >= 0 ? "Entrada" : "Saída",
        transaction.description,
        transaction.source,
        transaction.paymentMethod ?? "",
        transaction.amount.toFixed(2).replace(".", ","),
      ]),
      ...rangeExpenses.filter((expense) => expense.status === "pending").map((expense) => [
        expense.date,
        "Despesa pendente",
        expense.description,
        expense.category,
        "",
        `-${expense.amount.toFixed(2).replace(".", ",")}`,
      ]),
    ];
    const csv = `\uFEFF${rows.map((row) => row.map((field) => `"${String(field).replaceAll('"', '""')}"`).join(";")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `relatorio-financeiro-${fromDate}-${toDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const orderIsInRange = (order: Order) => Boolean(order.paidAt && isInRange(order.paidAt.slice(0, 10)));
  const marginLabel = Number.isFinite(margin) ? `${margin.toFixed(1).replace(".", ",")}%` : "0,0%";
  const rangeLabel = validRange ? `${fromDate} a ${toDate}` : "Período inválido";

  return <>
    <section className="page-title-row finance-title-row">
      <div><span className="eyebrow">GESTÃO DA SUA LOJA</span><h1>Financeiro</h1><p>Caixa, despesas, recebimentos e resultado em um só lugar.</p></div>
      <div className="finance-actions">
        <button className="button-secondary" onClick={() => window.print()}><Icon name="chart" size={16} /> Exportar PDF</button>
        <button className="button-secondary" onClick={exportCsv}><Icon name="box" size={16} /> Exportar Excel</button>
        <button className="button-secondary finance-clear-all-button" onClick={onClearAllFinances}><Icon name="trash" size={16} /> Apagar tudo</button>
        <button className="button-primary" onClick={() => setShowMovementForm(true)}><Icon name="plus" size={17} /> Movimentação</button>
      </div>
    </section>
    <section className="finance-filter panel">
      <strong>Período do relatório</strong>
      <label>De<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label>
      <label>Até<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></label>
      <button className="button-secondary" onClick={() => { setFromDate(`${today.slice(0, 7)}-01`); setToDate(today); }}>Este mês</button>
      <button className="button-secondary" onClick={() => { const date = new Date(`${today}T12:00:00`); date.setDate(date.getDate() - 6); setFromDate(localDateValue(date)); setToDate(today); }}>7 dias</button>
    </section>
    {!validRange && <p className="finance-warning" role="alert">A data inicial precisa ser anterior ou igual à data final.</p>}
    <section className="kpi-grid finance-kpi-grid finance-kpi-grid-wide">
      <article className="kpi-card"><div className="kpi-top"><span>Faturamento confirmado</span><span className="kpi-icon mint"><Icon name="chart" size={18} /></span></div><strong className="kpi-value">{money(revenue)}</strong><div className="kpi-foot"><span>{rangeOrders.length} pedido(s) pago(s)</span><b className="trend-neutral">{changePercent(revenue, previousRevenue)} vs. período anterior</b></div></article>
      <article className="kpi-card"><div className="kpi-top"><span>Despesas e custos</span><span className="kpi-icon peach"><Icon name="box" size={18} /></span></div><strong className="kpi-value">{money(expenseTotal + Math.max(0, revenue - orderProfitContribution))}</strong><div className="kpi-foot"><span>{rangeExpenses.length} despesa(s) registradas</span></div></article>
      <article className="kpi-card"><div className="kpi-top"><span>Lucro líquido estimado</span><span className={`kpi-icon ${profit < 0 ? "peach" : "mint"}`}><Icon name="chart" size={18} /></span></div><strong className={`kpi-value ${profit < 0 ? "finance-negative" : "finance-positive"}`}>{money(profit)}</strong><div className="kpi-foot"><span>{changePercent(profit, previousProfit)} vs. período anterior</span></div></article>
      <article className="kpi-card"><div className="kpi-top"><span>Margem de lucro</span><span className="kpi-icon lavender"><Icon name="chart" size={18} /></span></div><strong className="kpi-value">{marginLabel}</strong><div className="kpi-foot"><span>Lucro ÷ faturamento</span></div></article>
    </section>
    <section className="finance-period-grid">
      <article className="kpi-card"><div className="kpi-top"><span>Hoje</span><span className="kpi-icon mint"><Icon name="chart" size={16} /></span></div><strong className="kpi-value">{money(paidToday)}</strong></article>
      <article className="kpi-card"><div className="kpi-top"><span>Esta semana</span><span className="kpi-icon blue"><Icon name="chart" size={16} /></span></div><strong className="kpi-value">{money(paidThisWeek)}</strong></article>
      <article className="kpi-card"><div className="kpi-top"><span>Este mês</span><span className="kpi-icon peach"><Icon name="chart" size={16} /></span></div><strong className="kpi-value">{money(paidThisMonth)}</strong></article>
      <article className="kpi-card"><div className="kpi-top"><span>Saldo disponível</span><span className="kpi-icon lavender"><Icon name="chart" size={16} /></span></div><strong className={`kpi-value ${cashBalance < 0 ? "finance-negative" : "finance-positive"}`}>{money(cashBalance)}</strong><div className="kpi-foot"><span>Saldo histórico do caixa</span></div></article>
    </section>
    {isRemote && orders.some((order) => orderIsInRange(order) && order.lines.some((line) => line.unitCost === null || line.unitCost === undefined)) && <p className="finance-warning">Há vendas sem custo unitário histórico cadastrado. Atualize o custo dos produtos; vendas anteriores não podem ser estimadas com segurança.</p>}
    <section className="finance-main-grid">
      <article className="panel finance-chart-panel">
        <div className="panel-heading"><div><h2>Fluxo de caixa</h2><p>Entradas e saídas · {rangeLabel}</p></div><div className="finance-flow-summary"><strong className={rangeCashBalance < 0 ? "finance-negative" : "finance-positive"}>{money(rangeCashBalance)}</strong><button className="button-secondary finance-clear-button" disabled={visibleTransactions.length === 0} onClick={onClearCashflow}><Icon name="trash" size={14} /> Apagar caixa</button></div></div>
        <div className="finance-chart" role="img" aria-label="Gráfico de entradas e saídas dos últimos sete dias do período">
          {chartValues.map((item) => <div className="finance-chart-day" key={item.date}>
            <div className="finance-chart-bars">
              <span className="finance-chart-income" style={{ height: `${Math.max(item.income ? 4 : 0, item.income / chartMax * 100)}%` }} title={`Entradas ${money(item.income)}`} />
              <span className="finance-chart-expense" style={{ height: `${Math.max(item.expense ? 4 : 0, item.expense / chartMax * 100)}%` }} title={`Saídas ${money(item.expense)}`} />
            </div>
            <small>{new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(new Date(`${item.date}T12:00:00`))}</small>
          </div>)}
        </div>
        <div className="finance-chart-legend"><span><i className="finance-chart-income" /> Entradas</span><span><i className="finance-chart-expense" /> Saídas</span></div>
      </article>
      <article className="panel finance-payment-panel">
        <div className="panel-heading"><div><h2>Formas de pagamento</h2><p>Pedidos com pagamento confirmado</p></div></div>
        {paymentMethods.length === 0 ? <div className="report-empty">Ainda não há recebimentos neste período.</div> : <div className="finance-payment-list">{paymentMethods.map((item) => <div className="finance-payment-row" key={item.method}><span><strong>{item.method}</strong><small>{item.count} pedido(s)</small></span><b>{money(item.total)}</b></div>)}</div>}
      </article>
    </section>
    <section className="finance-main-grid finance-lower-grid">
      <article className="panel expense-panel">
        <div className="panel-heading"><div><h2>Despesas da loja</h2><p>Contas pagas e pendentes, com histórico preservado.</p></div><div className="finance-section-actions"><button className="button-secondary finance-clear-button" disabled={expenses.length === 0} onClick={onClearExpenses}><Icon name="trash" size={14} /> Apagar despesas</button><button className="button-secondary" onClick={() => openExpenseForm()}><Icon name="plus" size={15} /> Nova despesa</button></div></div>
        {sortedExpenses.length === 0 ? <div className="report-empty">Nenhuma despesa registrada. Adicione uma para apurar o resultado.</div> : <div className="expense-list">{sortedExpenses.map((expense) => <article className="expense-row finance-expense-row" key={expense.id}>
          <span className="expense-icon"><Icon name="box" size={17} /></span>
          <div className="expense-details"><strong>{expense.description}</strong><small>{expense.category} · {expense.date} · vence {expense.dueDate}</small></div>
          <span className={`finance-status ${expense.status}`}>{expense.status === "paid" ? "Pago" : "Pendente"}</span>
          <strong className="expense-amount">− {money(expense.amount)}</strong>
          <div className="finance-row-actions"><button aria-label={`Editar despesa ${expense.description}`} onClick={() => openExpenseForm(expense)}>Editar</button><button className="danger-action" aria-label={`Excluir despesa ${expense.description}`} onClick={() => removeExpense(expense)}><Icon name="trash" size={15} /></button></div>
        </article>)}</div>}
      </article>
      <article className="panel finance-obligations-panel">
        <div className="panel-heading"><div><h2>Contas a pagar</h2><p>{overdueExpenses.length} vencida(s)</p></div></div>
        {expenses.filter((expense) => expense.status === "pending").length === 0 ? <div className="report-empty">Nenhuma conta pendente.</div> : <div className="finance-obligation-list">{expenses.filter((expense) => expense.status === "pending").sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((expense) => <div className="finance-obligation-row" key={expense.id}><span><strong>{expense.description}</strong><small>Vencimento {expense.dueDate}</small></span><b className={expense.dueDate < today ? "finance-negative" : ""}>{money(expense.amount)}</b><button onClick={() => openExpenseForm(expense)}>Editar</button></div>)}</div>}
      </article>
    </section>
    <section className="finance-main-grid finance-lower-grid">
      <article className="panel finance-obligations-panel">
        <div className="panel-heading"><div><h2>Contas a receber</h2><p>{unpaidOrders.length} pedido(s) aguardando confirmação · {overdueOrders.length} vencido(s)</p></div><button className="button-secondary finance-clear-button" disabled={!orders.some((order) => order.paidAt)} onClick={onClearReceipts}><Icon name="trash" size={14} /> Apagar recebimentos</button></div>
        {unpaidOrders.length === 0 ? <div className="report-empty">Nenhum pedido aguardando recebimento.</div> : <div className="finance-obligation-list">{unpaidOrders.slice(0, 10).map((order) => <div className="finance-obligation-row" key={order.databaseId ?? order.id}><span><strong>{order.id} · {order.customer}</strong><small>Vencimento {order.paymentDueDate ?? "—"} · {order.payment}</small></span><b className={order.paymentDueDate && order.paymentDueDate < today ? "finance-negative" : ""}>{money(order.total)}</b><button onClick={() => onConfirmPayment(order.databaseId ?? order.id)}>Confirmar recebimento</button></div>)}</div>}
      </article>
      <article className="panel finance-settings-panel">
        <div className="panel-heading"><div><h2>Custos e taxas</h2><p>Usados nos pedidos confirmados daqui em diante.</p></div></div>
        <div className="finance-settings-grid">
          <label>Taxa Pix (%)<input type="number" min="0" max="100" step="0.01" value={settingsDraft.pixFeePercent} onChange={(event) => setSettingsDraft({ ...settingsDraft, pixFeePercent: Number(event.target.value) })} /></label>
          <label>Taxa dinheiro (%)<input type="number" min="0" max="100" step="0.01" value={settingsDraft.cashFeePercent} onChange={(event) => setSettingsDraft({ ...settingsDraft, cashFeePercent: Number(event.target.value) })} /></label>
          <label>Taxa cartão (%)<input type="number" min="0" max="100" step="0.01" value={settingsDraft.cardFeePercent} onChange={(event) => setSettingsDraft({ ...settingsDraft, cardFeePercent: Number(event.target.value) })} /></label>
          <label>Custo de entrega (R$)<input type="number" min="0" step="0.01" value={settingsDraft.deliveryCost} onChange={(event) => setSettingsDraft({ ...settingsDraft, deliveryCost: Number(event.target.value) })} /></label>
        </div>
        <button className="button-secondary" onClick={() => onSaveFinanceSettings(settingsDraft)}>Salvar custos e taxas</button>
        <small>Cadastre o custo unitário de cada produto em Produtos. O custo é salvo no pedido para preservar o histórico.</small>
      </article>
    </section>
    <section className="finance-main-grid finance-lower-grid">
      <article className="panel expense-panel">
        <div className="panel-heading"><div><h2>Produtos mais rentáveis</h2><p>Resultado por custo unitário capturado no pedido.</p></div><button className="button-secondary finance-clear-button" disabled={expenses.length === 0 && !orders.some((order) => order.paidAt)} onClick={onClearFinancialResult}><Icon name="trash" size={14} /> Apagar resultado</button></div>
        {mostProfitable.length === 0 ? <div className="report-empty">Sem vendas pagas no período selecionado.</div> : <div className="finance-payment-list">{mostProfitable.map((item) => <div className="finance-payment-row" key={`${item.name}-${item.unit}`}><span><strong>{item.name}</strong><small>{item.quantity.toLocaleString("pt-BR")} {item.unit} · venda {money(item.revenue)}</small></span><b>{item.known ? money(item.revenue - item.cost) : "Custo não cadastrado"}</b></div>)}</div>}
        {products.some((product) => product.costPrice === null || product.costPrice === undefined) && <small className="finance-muted-note">Alguns produtos ainda não têm custo cadastrado.</small>}
      </article>
      <article className="panel finance-settings-panel">
        <div className="panel-heading"><div><h2>Movimentações recentes</h2><p>Histórico imutável do caixa da loja.</p></div></div>
        {visibleTransactions.length === 0 ? <div className="report-empty">As entradas e saídas aparecerão aqui.</div> : <div className="finance-obligation-list">{visibleTransactions.slice(0, 8).map((transaction) => <div className="finance-obligation-row" key={transaction.id}><span><strong>{transaction.description}</strong><small>{transaction.occurredOn} · {transaction.paymentMethod ?? transaction.source}</small></span><b className={transaction.amount < 0 ? "finance-negative" : "finance-positive"}>{transaction.amount < 0 ? "− " : "+ "}{money(Math.abs(transaction.amount))}</b></div>)}</div>}
      </article>
    </section>
    <p className="local-data-note"><span>ⓘ</span> {isRemote
      ? "Faturamento inclui somente pagamentos confirmados. Custos de produtos/taxas são estimativas configuráveis e os lançamentos ficam vinculados à loja no Supabase."
      : "Modo de prévia local: faturamento é considerado após confirmação no financeiro. Configure o Supabase para sincronizar e isolar dados por loja."}</p>
    {showExpenseForm && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowExpenseForm(false); }}>
      <form className="product-modal expense-modal" onSubmit={submitExpense}>
        <div className="modal-heading"><div><span className="eyebrow">CONTROLE FINANCEIRO</span><h2>{editingExpense ? "Editar despesa" : "Registrar despesa"}</h2></div><button type="button" className="close-button" onClick={() => setShowExpenseForm(false)} aria-label="Fechar">×</button></div>
        <label>Descrição<input autoFocus required maxLength={200} value={expenseDescription} onChange={(event) => setExpenseDescription(event.target.value)} placeholder="Ex.: Compra de frutas" /></label>
        <div className="form-grid">
          <label>Valor (R$)<input required inputMode="decimal" value={expenseAmount} onChange={(event) => setExpenseAmount(event.target.value)} placeholder="0,00" /></label>
          <label>Categoria<input required maxLength={60} list="expense-category-options" value={expenseCategory} onChange={(event) => setExpenseCategory(event.target.value)} placeholder="Ex.: Mercadorias" /><datalist id="expense-category-options">{customCategories.map((item) => <option key={item} value={item} />)}</datalist></label>
          <label>Data da despesa<input required type="date" value={expenseDate} onChange={(event) => setExpenseDate(event.target.value)} /></label>
          <label>Vencimento<input required type="date" value={expenseDueDate} onChange={(event) => setExpenseDueDate(event.target.value)} /></label>
          <label>Situação<select value={expenseStatus} onChange={(event) => setExpenseStatus(event.target.value as Expense["status"])}><option value="pending">Pendente</option><option value="paid">Pago</option></select></label>
        </div>
        <p className="form-note">{isRemote ? "A alteração será validada no Supabase e registrada no histórico financeiro." : "A despesa será salva apenas neste dispositivo."}</p>
        <div className="modal-actions"><button type="button" className="button-secondary" onClick={() => setShowExpenseForm(false)}>Cancelar</button><button type="submit" className="button-primary">Salvar despesa</button></div>
      </form>
    </div>}
    {showMovementForm && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowMovementForm(false); }}>
      <form className="product-modal expense-modal" onSubmit={submitMovement}>
        <div className="modal-heading"><div><span className="eyebrow">FLUXO DE CAIXA</span><h2>Nova movimentação</h2></div><button type="button" className="close-button" onClick={() => setShowMovementForm(false)} aria-label="Fechar">×</button></div>
        <label>Tipo<select value={movementKind} onChange={(event) => setMovementKind(event.target.value as "income" | "expense")}><option value="income">Entrada</option><option value="expense">Saída</option></select></label>
        <label>Descrição<input autoFocus required maxLength={200} value={movementDescription} onChange={(event) => setMovementDescription(event.target.value)} placeholder="Ex.: Reforço de caixa" /></label>
        <div className="form-grid"><label>Valor (R$)<input required inputMode="decimal" value={movementAmount} onChange={(event) => setMovementAmount(event.target.value)} placeholder="0,00" /></label><label>Data<input required type="date" value={movementDate} onChange={(event) => setMovementDate(event.target.value)} /></label><label>Forma de pagamento<input required maxLength={60} value={movementMethod} onChange={(event) => setMovementMethod(event.target.value)} /></label></div>
        <p className="form-note">Movimentações manuais são validadas no servidor e não podem ser apagadas do histórico.</p>
        <div className="modal-actions"><button type="button" className="button-secondary" onClick={() => setShowMovementForm(false)}>Cancelar</button><button type="submit" className="button-primary">Registrar</button></div>
      </form>
    </div>}
  </>;
}

function ReportsPage({ orders, isRemote }: { orders: Order[]; isRemote: boolean }) {
  const salesOrders = orders.filter((order) => order.paidAt && order.status !== "Cancelado");
  const sales = salesOrders.reduce((total, order) => total + order.total, 0);
  const itemCount = salesOrders.reduce((total, order) => total + order.lines.reduce((items, line) => items + line.quantity, 0), 0);
  const averageTicket = salesOrders.length ? sales / salesOrders.length : 0;
  const rankedProducts = rankSoldProducts(salesOrders);
  const statuses: Order["status"][] = ["Recebido", "Em preparo", "Saiu para entrega", "Pronto para retirada", "Concluído", "Cancelado"];

  return <>
    <section className="page-title-row">
      <div><span className="eyebrow">RESULTADOS DA SUA LOJA</span><h1>Relatórios</h1><p>{isRemote ? "Resumo dos pedidos da sua loja." : "Resumo de todos os pedidos salvos neste dispositivo."}</p></div>
    </section>
    <section className="kpi-grid report-kpi-grid">
      <article className="kpi-card"><div className="kpi-top"><span>Vendas confirmadas</span><span className="kpi-icon mint"><Icon name="chart" size={18} /></span></div><strong className="kpi-value">{money(sales)}</strong><div className="kpi-foot"><span>Somente pedidos pagos</span></div></article>
      <article className="kpi-card"><div className="kpi-top"><span>Pedidos pagos</span><span className="kpi-icon lavender"><Icon name="bag" size={18} /></span></div><strong className="kpi-value">{salesOrders.length}</strong><div className="kpi-foot"><span>{isRemote ? "Confirmação financeira registrada" : "Confirmados neste dispositivo"}</span></div></article>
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
    <p className="local-data-note"><span>ⓘ</span> {isRemote ? "Relatório atualizado a partir dos pedidos no Supabase." : "Relatório calculado a partir dos pedidos salvos localmente; não inclui dados de outros dispositivos."}</p>
  </>;
}

function SettingsPage({ settings, onSave, isRemote }: { settings: StoreSettings; onSave: (settings: StoreSettings) => void; isRemote: boolean }) {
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
      <p className="settings-local-note">{isRemote ? "As configurações são sincronizadas com o Supabase." : "As configurações são salvas neste dispositivo nesta versão inicial."}</p>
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

  return <><section className="page-title-row"><div><span className="eyebrow">TUDO NO SEU TEMPO</span><h1>Mais opções</h1><p>Ferramentas e ajustes para o dia a dia da sua loja.</p></div></section><section className="more-options">{options.map((option) => <button className="panel more-option" key={option.title} onClick={() => openOption(option.title)}><span className="more-option-icon"><Icon name={option.icon} /></span><span><strong>{option.title}</strong><small>{option.description}</small></span><Icon name="arrow" size={18} /></button>)}</section><div className="more-version">feirafamilia <span>·</span> Versão inicial</div></>;
}

export default App;
