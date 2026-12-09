import { useEffect, useMemo, useState } from "react";
import {
  currentProductPrice,
  money,
  orderDateTimeLabel,
  offerForProduct,
  isReceiptData,
  type Offer,
  type Order,
  type Product,
  type StoreSettings,
} from "./lib/storeData";

function resizeImage(file: File, maxDimension = 1000, quality = 0.82): Promise<string> {
  if (!file.type.startsWith("image/")) return Promise.reject(new Error("Selecione uma imagem ou arquivo PDF."));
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
    leaf: <><path d="M20 4c-9 0-15 4-15 11a5 5 0 0 0 5 5c7 0 11-6 10-16Z" /><path d="M4 21c3-5 6-8 12-11" /></>,
    bag: <><path d="M5 8h14l-1 13H6L5 8Z" /><path d="M9 8a3 3 0 0 1 6 0" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    trash: <><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /><path d="M10 11v5M14 11v5" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] ?? paths.leaf}</svg>;
}
type CartLine = { productId: number; quantity: number };
type SavedOrderAccess = { displayId: string; phone: string };

function customerOrderAccessStorageKey(storeSlug: string): string {
  return `feira-customer-orders-v1:${storeSlug}`;
}

function readSavedOrderAccess(storeSlug: string): SavedOrderAccess[] {
  try {
    const saved = localStorage.getItem(customerOrderAccessStorageKey(storeSlug));
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) throw new Error("Formato dos pedidos acompanhados inválido.");
    return parsed.filter((item): item is SavedOrderAccess =>
      typeof item === "object"
      && item !== null
      && "displayId" in item
      && typeof item.displayId === "string"
      && item.displayId.trim().length > 0
      && "phone" in item
      && typeof item.phone === "string"
      && item.phone.trim().length > 0,
    );
  } catch (error) {
    console.error("Não foi possível recuperar os pedidos acompanhados neste navegador.", error);
    return [];
  }
}

function orderSubmissionErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  const code = message.match(/"message"\s*:\s*"([A-Z_]+)"/)?.[1];
  switch (code) {
    case "INVALID_CUSTOMER":
      return "Informe seu nome (até 120 caracteres) para enviar o pedido.";
    case "INVALID_PHONE":
      return "Confira o telefone: informe um número com DDD e de 8 a 15 dígitos.";
    case "INVALID_FULFILLMENT":
      return "Escolha receber em casa ou retirar no local.";
    case "INVALID_PAYMENT":
      return "Escolha uma forma de pagamento disponível.";
    case "INVALID_ADDRESS":
      return "Confira o endereço: ele precisa ter entre 5 e 300 caracteres.";
    case "INVALID_ORDER_LINES":
    case "INVALID_ORDER_LINE":
    case "INVALID_ORDER_QUANTITY":
      return "Revise os itens e as quantidades do pedido.";
    case "PIX_NOT_CONFIGURED_OR_RECEIPT_MISSING":
      return "A loja precisa configurar a chave Pix e você deve anexar o comprovante.";
    case "INVALID_RECEIPT":
    case "INVALID_RECEIPT_NAME":
      return "Não foi possível validar o comprovante. Escolha uma imagem ou PDF menor e tente novamente.";
    case "PRODUCT_UNAVAILABLE":
      return "Um produto ficou sem estoque ou indisponível. Atualize a página e revise sua sacola.";
    case "STORE_UNAVAILABLE":
      return "A loja está temporariamente indisponível. Tente novamente mais tarde.";
    default:
      return "Não foi possível enviar o pedido. Confira seus dados e tente novamente.";
  }
}

export type CheckoutDetails = {
  customer: string;
  phone: string;
  fulfillment: "Entrega" | "Retirada";
  address: string;
  payment: string;
  receiptData?: string;
  receiptName?: string;
  lines: CartLine[];
};

export function CustomerStore({ products, offers, deliveryFee, freeDelivery, storeSettings, panelPath, storeSlug, canTrackOrders, onPlaceOrder, onFindOrder, onFindOrdersByCustomer, onCancelOrder }: { products: Product[]; offers: Offer[]; deliveryFee: number; freeDelivery: boolean; storeSettings: StoreSettings; panelPath: string; storeSlug: string; canTrackOrders: boolean; onPlaceOrder: (details: CheckoutDetails) => Promise<Order | null>; onFindOrder: (displayId: string, phone: string) => Promise<Order | null>; onFindOrdersByCustomer: (customerName: string, phone: string) => Promise<Order[]>; onCancelOrder: (displayId: string, phone: string) => Promise<boolean> }) {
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
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);
  const [orderLookupOpen, setOrderLookupOpen] = useState(false);
  const [lookupCustomer, setLookupCustomer] = useState("");
  const [lookupPhone, setLookupPhone] = useState("");
  const [trackedOrders, setTrackedOrders] = useState<Order[]>([]);
  const [savedOrderAccess, setSavedOrderAccess] = useState<SavedOrderAccess[]>(() => canTrackOrders ? readSavedOrderAccess(storeSlug) : []);
  const [savedOrders, setSavedOrders] = useState<Order[]>([]);
  const [savedOrdersNotice, setSavedOrdersNotice] = useState("");
  const [orderAccessStorageNotice, setOrderAccessStorageNotice] = useState("");
  const [isLookingUpOrder, setIsLookingUpOrder] = useState(false);
  const [isCancellingOrder, setIsCancellingOrder] = useState(false);
  const [orderLookupNotice, setOrderLookupNotice] = useState("");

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
      quantity: product.unit === "kg" ? Math.max(1, Math.ceil(line.quantity)) : line.quantity,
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
    if (!canTrackOrders) return;
    try {
      const key = customerOrderAccessStorageKey(storeSlug);
      if (savedOrderAccess.length === 0) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(savedOrderAccess));
      setOrderAccessStorageNotice("");
    } catch (error) {
      console.error("Não foi possível salvar o acesso aos pedidos neste navegador.", error);
      setOrderAccessStorageNotice("Este navegador não conseguiu salvar o acompanhamento dos pedidos.");
    }
  }, [canTrackOrders, savedOrderAccess, storeSlug]);

  useEffect(() => {
    if (!canTrackOrders || savedOrderAccess.length === 0) {
      setSavedOrders([]);
      return;
    }

    let active = true;
    const refreshSavedOrders = async () => {
      try {
        const results = await Promise.all(savedOrderAccess.map((access) => onFindOrder(access.displayId, access.phone)));
        if (!active) return;
        const retainedAccess: SavedOrderAccess[] = [];
        const currentOrders: Order[] = [];
        const completedIds = new Set<string>();
        results.forEach((order, index) => {
          if (!order) return;
          if (order.status === "Concluído") {
            completedIds.add(order.id);
            return;
          }
          retainedAccess.push(savedOrderAccess[index]);
          currentOrders.push(order);
        });
        setSavedOrders(currentOrders);
        setSavedOrderAccess((current) => JSON.stringify(current) === JSON.stringify(retainedAccess) ? current : retainedAccess);
        setTrackedOrders((current) => current.filter((order) => !completedIds.has(order.id)));
        setSavedOrdersNotice("");
      } catch (error) {
        console.error("Não foi possível atualizar os pedidos acompanhados.", error);
        if (active) setSavedOrdersNotice("Não foi possível atualizar seus pedidos agora; tentaremos novamente.");
      }
    };

    void refreshSavedOrders();
    const intervalId = window.setInterval(() => { void refreshSavedOrders(); }, 60_000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [canTrackOrders, onFindOrder, savedOrderAccess]);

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
      setNotice("O comprovante deve ter até 15 MB.");
      return;
    }

    setIsProcessingReceipt(true);
    try {
      let preparedReceipt: string;
      if (file.type === "application/pdf" || file.name.toLocaleLowerCase("pt-BR").endsWith(".pdf")) {
        const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
        if (new TextDecoder().decode(header) !== "%PDF-") {
          throw new Error("O arquivo selecionado não é um PDF válido.");
        }
        preparedReceipt = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error("Não foi possível ler o PDF selecionado."));
          reader.onload = () => {
            if (typeof reader.result !== "string" || !reader.result.startsWith("data:") || !reader.result.includes(";base64,")) {
              reject(new Error("Não foi possível preparar o PDF selecionado."));
              return;
            }
            resolve(`data:application/pdf;base64,${reader.result.slice(reader.result.indexOf(",") + 1)}`);
          };
          reader.readAsDataURL(file);
        });
      } else {
        preparedReceipt = await resizeImage(file, 1600, 0.84);
      }
      if (preparedReceipt.length > 1_000_000) {
        throw new Error("O comprovante ficou muito grande. Reduza o tamanho do arquivo e tente novamente.");
      }
      if (!isReceiptData(preparedReceipt)) {
        throw new Error("Selecione uma imagem ou arquivo PDF válido.");
      }
      setReceiptData(preparedReceipt);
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
    const step = 1;
    const currentLine = cart.find((line) => line.productId === product.id);
    const currentQuantity = product.unit === "kg"
      ? Math.max(1, Math.ceil(currentLine?.quantity ?? 0))
      : (currentLine?.quantity ?? 0);
    const nextQuantity = (currentLine ? currentQuantity : 0) + change * step;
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

  const rememberOrder = (order: Order, phone: string) => {
    if (order.status === "Concluído") return;
    const access = { displayId: order.id, phone };
    setSavedOrderAccess((current) => [access, ...current.filter((item) => item.displayId !== order.id)]);
    setSavedOrders((current) => [order, ...current.filter((item) => item.id !== order.id)]);
  };

  const findOrder = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isLookingUpOrder) return;
    setIsLookingUpOrder(true);
    setTrackedOrders([]);
    setOrderLookupNotice("");
    try {
      const orders = await onFindOrdersByCustomer(lookupCustomer.trim(), lookupPhone.trim());
      setTrackedOrders(orders);
      for (const order of orders) rememberOrder(order, lookupPhone.trim());
      if (orders.length === 0) setOrderLookupNotice("Não encontramos pedidos com esse nome e telefone. Confira os dados informados na compra.");
    } catch (error) {
      console.error("Não foi possível consultar o pedido.", error);
      setOrderLookupNotice("Não foi possível consultar o pedido agora. Tente novamente.");
    } finally {
      setIsLookingUpOrder(false);
    }
  };

  const cancelOrder = async (order: Order, phone: string) => {
    if (isCancellingOrder) return;
    const refundNote = order.payment === "Pix" ? " Se você já pagou, combine o reembolso com a loja." : "";
    if (!window.confirm(`Deseja cancelar este pedido?${refundNote}`)) return;
    setIsCancellingOrder(true);
    setOrderLookupNotice("");
    try {
      const cancelled = await onCancelOrder(order.id, phone);
      if (cancelled) {
        const cancelledOrder = { ...order, status: "Cancelado" as const };
        setTrackedOrders((current) => current.map((item) => item.id === order.id ? cancelledOrder : item));
        setSavedOrders((current) => current.map((item) => item.id === order.id ? cancelledOrder : item));
        setOrderLookupNotice(order.payment === "Pix"
          ? "Pedido cancelado. Se você já pagou via Pix, fale com a loja para combinar o reembolso."
          : "Pedido cancelado. O status do pedido foi atualizado.");
      } else {
        const latestOrder = await onFindOrder(order.id, phone);
        const refreshedOrder = latestOrder ? { ...latestOrder, customer: order.customer } : null;
        setTrackedOrders((current) => refreshedOrder
          ? current.map((item) => item.id === order.id ? refreshedOrder : item)
          : current.filter((item) => item.id !== order.id));
        setSavedOrders((current) => refreshedOrder && refreshedOrder.status !== "Concluído"
          ? current.map((item) => item.id === order.id ? refreshedOrder : item)
          : current.filter((item) => item.id !== order.id));
        if (!latestOrder || latestOrder.status === "Concluído") {
          setSavedOrderAccess((current) => current.filter((item) => item.displayId !== order.id));
        }
        setOrderLookupNotice(latestOrder && latestOrder.status !== "Recebido"
          ? latestOrder.status === "Concluído"
            ? "O administrador concluiu este pedido; ele foi removido do acompanhamento."
            : "Este pedido não pode mais ser cancelado pelo site porque já saiu de 'Recebido'."
          : "Não foi possível cancelar o pedido. Confira os dados e tente novamente.");
      }
    } catch (error) {
      console.error("Não foi possível cancelar o pedido.", error);
      setOrderLookupNotice("Não foi possível cancelar o pedido agora. Atualize a consulta e tente novamente.");
    } finally {
      setIsCancellingOrder(false);
    }
  };

  const submitOrder = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmittingOrder) return;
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
    const customer = String(formData.get("customer") ?? "");
    const phone = String(formData.get("phone") ?? "");
    const address = fulfillment === "Entrega" ? String(formData.get("address") ?? "") : "";
    if (customer.trim().length < 1 || customer.trim().length > 120) {
      setNotice("Informe seu nome (até 120 caracteres).");
      return;
    }
    const phoneDigits = phone.replace(/\D/g, "");
    if (phone.trim().length < 8 || phone.trim().length > 32 || phoneDigits.length < 8 || phoneDigits.length > 15) {
      setNotice("Confira o telefone: informe um número com DDD e de 8 a 15 dígitos.");
      return;
    }
    if (fulfillment === "Entrega" && (address.trim().length < 5 || address.trim().length > 300)) {
      setNotice("Confira o endereço: ele precisa ter entre 5 e 300 caracteres.");
      return;
    }
    setIsSubmittingOrder(true);
    try {
      const order = await onPlaceOrder({
        customer,
        phone,
        fulfillment,
        address,
        payment,
        ...(payment === "Pix" ? { receiptData, receiptName } : {}),
        lines: cart.map((line) => {
          const product = products.find((item) => item.id === line.productId);
          return product?.unit === "kg"
            ? { ...line, quantity: Math.max(1, Math.ceil(line.quantity)) }
            : line;
        }),
      });
      if (!order) {
        setNotice("Um produto não está mais disponível na quantidade escolhida. Revise seu carrinho.");
        return;
      }
      setLookupCustomer(order.customer);
      setLookupPhone(String(formData.get("phone") ?? ""));
      setTrackedOrders([order]);
      if (canTrackOrders) rememberOrder(order, String(formData.get("phone") ?? ""));
      setCompletedOrder(order);
      setCart([]);
      setCheckingOut(false);
      setCartOpen(false);
      setReceiptData("");
      setReceiptName("");
      setNotice("");
      window.scrollTo(0, 0);
    } catch (error) {
      console.error("O envio do pedido falhou.", error);
      setNotice(orderSubmissionErrorMessage(error));
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  if (completedOrder) {
    return <main className="shop-shell shop-success-page">
      <header className="shop-topbar"><div className="shop-brand"><span className="shop-brand-mark"><Icon name="leaf" size={22} /></span><span><strong>{storeSettings.name}</strong><small>{storeSettings.description}</small></span></div></header>
      <section className="shop-success-card"><span className="success-check">✓</span><span className="eyebrow">PEDIDO {completedOrder.id}</span><h1>Pedido enviado à loja!</h1><p>{storeSettings.name} recebeu seu pedido para {completedOrder.fulfillment.toLocaleLowerCase("pt-BR")}.</p><div className="success-total"><span>Total do pedido</span><strong>{money(completedOrder.total)}</strong></div>{completedOrder.payment === "Pix" && pixKey && <div className="shop-pix-details"><strong>Chave Pix da loja</strong><code>{pixKey}</code><button type="button" className="shop-pix-copy-button" onClick={() => { void copyPixKey(); }}>Copiar chave Pix</button>{pixCopyMessage && <small role="status">{pixCopyMessage}</small>}</div>}{completedOrder.receiptData && <p className="shop-receipt-confirmation">Comprovante Pix anexado ao pedido: {completedOrder.receiptName}</p>}<p className="payment-disclaimer">{completedOrder.payment === "Pix" ? "Faça o pagamento pelo seu banco e combine a confirmação com a loja. Nenhuma cobrança foi processada pelo site." : `Pagamento escolhido: ${completedOrder.payment}. Nenhuma cobrança foi feita online; a loja combinará a confirmação com você.`}</p>{canTrackOrders && <p className="order-access-hint">Para consultar ou cancelar depois, use o nome completo e o telefone informados na compra.</p>}{canTrackOrders && <button className="button-secondary order-track-button" onClick={() => { setCompletedOrder(null); setOrderLookupOpen(true); setOrderLookupNotice(""); }}>Acompanhar pedido</button>}</section>
    </main>;
  }

  return <main className="shop-shell">
    <header className="shop-topbar">
      <div className="shop-brand"><span className="shop-brand-mark"><Icon name="leaf" size={22} /></span><span><strong>{storeSettings.name}</strong><small>{storeSettings.description}</small></span></div>
      <div className="shop-top-actions">{canTrackOrders && <button className="shop-orders-button" onClick={() => { setOrderLookupOpen((open) => !open); setTrackedOrders([]); setOrderLookupNotice(""); }}>Meus pedidos</button>}<span className="shop-open-label"><i /> {storeSettings.openingHours || "Aberta hoje"}</span><button className="shop-cart-button" onClick={() => { setCartOpen(true); setCheckingOut(false); }}><Icon name="bag" size={18} /> Sacola <b>{cartCount}</b></button></div>
    </header>
    {orderLookupOpen && <section className="shop-order-access" aria-label="Consultar pedido">
      <div className="shop-order-access-heading"><div><span className="eyebrow">SEM PRECISAR ENTRAR NA CONTA</span><h2>Consulte seu pedido</h2><p>Informe o nome completo e o telefone usados na compra.</p></div><button type="button" className="close-button" onClick={() => { setOrderLookupOpen(false); setTrackedOrders([]); setOrderLookupNotice(""); }} aria-label="Fechar consulta">×</button></div>
      <small className="shop-order-access-privacy">A consulta mostra somente pedidos com o mesmo nome e telefone. Os pedidos encontrados ficam salvos neste navegador para acompanhamento; evite aparelhos compartilhados.</small>
      <form className="shop-order-lookup-form" onSubmit={findOrder}>
        <label>Nome completo<input required maxLength={120} disabled={isLookingUpOrder || isCancellingOrder} value={lookupCustomer} onChange={(event) => setLookupCustomer(event.target.value)} placeholder="Nome informado na compra" autoComplete="name" /></label>
        <label>Telefone / WhatsApp da compra<input required disabled={isLookingUpOrder || isCancellingOrder} type="tel" value={lookupPhone} onChange={(event) => setLookupPhone(event.target.value)} placeholder="(00) 00000-0000" autoComplete="tel" /></label>
        <button className="button-primary" type="submit" disabled={isLookingUpOrder || isCancellingOrder}>{isLookingUpOrder ? "Consultando..." : "Consultar pedido"}</button>
      </form>
      {orderLookupNotice && <p className="shop-order-lookup-notice" role="status">{orderLookupNotice}</p>}
      {trackedOrders.map((order) => <article className="shop-tracked-order" key={order.id}>
        <div><strong>{orderDateTimeLabel(order)}</strong><span className={`status-pill ${order.status.toLowerCase().replaceAll(" ", "-")}`}><i />{order.status}</span></div>
        <p>{order.customer} · {order.fulfillment} · Total {money(order.total)}</p>
        <ul>{order.lines.map((line, index) => <li key={`${line.name}-${index}`}>{line.quantity.toLocaleString("pt-BR")} {line.unit} · {line.name}</li>)}</ul>
        {order.status === "Recebido" && <button className="button-secondary order-cancel-button" type="button" onClick={() => { void cancelOrder(order, order.phone); }} disabled={isCancellingOrder}>{isCancellingOrder ? "Cancelando..." : "Cancelar pedido"}</button>}
        {order.status !== "Recebido" && order.status !== "Cancelado" && <small>O cancelamento pelo site fica disponível somente enquanto o pedido está como recebido.</small>}
      </article>)}
    </section>}
    <section className="shop-hero">
      <div className="shop-hero-copy"><span className="eyebrow">DA NOSSA FEIRA PARA SUA CASA</span><h1>Fresquinho de verdade.<br /><span>Com carinho, pertinho.</span></h1><p>Escolha seus favoritos e receba em casa ou retire na feira.</p><a href="#catalogo">Ver produtos <Icon name="arrow" size={16} /></a></div>
      <div className="shop-hero-art" aria-hidden="true"><span>🥬</span><span>🍊</span><span>🥑</span><i /></div>
      <div className="shop-delivery-note"><span>🚲</span><div><strong>Entrega e retirada</strong><small>Entrega {freeDelivery ? "grátis" : money(deliveryFee)} · Retirada grátis</small></div></div>
    </section>
    {savedOrders.length > 0 && <section className="shop-saved-orders" aria-label="Pedidos acompanhados">
      <div className="shop-saved-orders-heading"><div><span className="eyebrow">ACOMPANHAMENTO</span><h2>Seus pedidos</h2><p>O pedido fica aqui até o administrador marcá-lo como concluído.</p></div></div>
      <div className="shop-saved-orders-list">{savedOrders.map((order) => {
        const access = savedOrderAccess.find((item) => item.displayId === order.id);
        return <article className="shop-saved-order" key={order.id}>
          <div className="shop-saved-order-top"><strong>{order.id}</strong><span className={`status-pill ${order.status.toLowerCase().replaceAll(" ", "-")}`}><i />{order.status}</span></div>
          <p>{order.fulfillment} · Total {money(order.total)}</p>
          <ul>{order.lines.map((line, index) => <li key={`${line.name}-${index}`}>{line.quantity.toLocaleString("pt-BR")} {line.unit} · {line.name}</li>)}</ul>
          {order.status === "Recebido" && access && <button className="button-secondary order-cancel-button" type="button" onClick={() => { void cancelOrder(order, access.phone); }} disabled={isCancellingOrder}>{isCancellingOrder ? "Cancelando..." : "Cancelar pedido"}</button>}
        </article>;
      })}</div>
      {savedOrdersNotice && <p className="shop-order-lookup-notice" role="status">{savedOrdersNotice}</p>}
      {orderAccessStorageNotice && <p className="shop-order-lookup-notice" role="status">{orderAccessStorageNotice}</p>}
    </section>}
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
    <footer className="shop-footer"><span>{storeSettings.name} · Fresquinho, do nosso jeito.</span><div className="shop-footer-links">{whatsappNumber.length >= 10 && <a href={`https://wa.me/${whatsappNumber}`} target="_blank" rel="noreferrer">Fale conosco no WhatsApp</a>}<a href={panelPath}>Sou lojista? Acessar painel</a></div></footer>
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
          {payment === "Pix" && <div className="shop-receipt-upload"><label>Comprovante do pagamento<input type="file" accept="image/*,application/pdf,.pdf" onChange={(event) => { void chooseReceipt(event.target.files?.[0]); event.target.value = ""; }} /></label><small>Envie uma foto, captura de tela ou arquivo PDF após pagar. O comprovante será anexado ao pedido.</small>{receiptData && <div className="shop-receipt-preview">{receiptData.startsWith("data:application/pdf;base64,") ? <span className="shop-receipt-pdf">PDF</span> : <img src={receiptData} alt="Prévia do comprovante selecionado" />}<span>{receiptName}</span><button type="button" onClick={() => { setReceiptData(""); setReceiptName(""); }}>Remover</button></div>}</div>}
          <div className="shop-checkout-total"><span>Produtos</span><strong>{money(subtotal)}</strong></div><div className="shop-checkout-total"><span>{fulfillment === "Entrega" ? "Entrega" : "Retirada no local"}</span><strong>{deliveryCharge > 0 ? money(deliveryCharge) : "Grátis"}</strong></div><div className="shop-checkout-total grand-total"><span>Total</span><strong>{money(total)}</strong></div>
          <p className="payment-disclaimer">O pedido será enviado à loja. Este site não processa pagamentos online; a confirmação será combinada com você.</p>
          {notice && <p className="shop-notice" role="alert">{notice}</p>}
          <button className="button-primary shop-submit-button" type="submit" disabled={isProcessingReceipt || isSubmittingOrder}>{isProcessingReceipt ? "Preparando comprovante..." : isSubmittingOrder ? "Enviando pedido..." : `Enviar pedido · ${money(total)}`}</button><button className="shop-back-button" type="button" disabled={isSubmittingOrder} onClick={() => setCheckingOut(false)}>Voltar à sacola</button>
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
