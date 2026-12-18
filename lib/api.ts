// Accès au backend NL Food (Supabase). Aucune clé secrète ici : seule la clé publique est utilisée.
// Les prix, la création de commande et le lien de paiement sont gérés côté serveur (fonctions Edge).

export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || "https://tnyzmlregnveevotwmho.supabase.co";
export const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_TpuJAldXvipHWkxWB0g_Bw_XeNElpsz";
const FUNCTIONS_URL = `${SUPABASE_URL}/functions/v1`;

export const WHATSAPP_NUMBER = "2250554315148";
export const CUSTOMER_SERVICE_PHONE = "+2250554315148";

export type Product = {
  id: string;
  name: string;
  detail: string;
  category: string;
  category_label: string;
  price_xof: number;
  price_label: string;
  available: boolean;
  sort_order: number;
  payment_link?: string | null;
};

// Un seul compte administrateur est autorisé (la sécurité est aussi appliquée côté base de données).
export const ADMIN_EMAIL = "melchiorfogue@gmail.com";

export type OrderRow = {
  id: string;
  order_number: number;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  order_items: { id: string; name: string; quantity: number; unit_price_xof: number; line_total_xof: number }[];
  subtotal_xof: number;
  delivery_fee_xof: number;
  total_xof: number;
  payment_amount_xof: number | null;
  delivery_zone: string | null;
  customer_declared_paid_at: string | null;
  payment_status: "pending" | "paid" | "failed" | "refunded";
  order_status: "pending_confirmation" | "paid_waiting_delivery" | "preparing" | "out_for_delivery" | "delivered" | "cancelled";
  customer_note: string | null;
  created_at: string;
};

export const PAYMENT_LABELS: Record<string, string> = {
  pending: "Paiement en attente de vérification",
  paid: "Paiement vérifié",
  failed: "Paiement échoué",
  refunded: "Remboursé"
};
export const ORDER_LABELS: Record<string, string> = {
  pending_confirmation: "En attente de confirmation",
  paid_waiting_delivery: "Commande effectuée avec succès, en attente de livraison",
  preparing: "En préparation",
  out_for_delivery: "En livraison",
  delivered: "Livrée",
  cancelled: "Annulée"
};

const NETWORK_ERROR = "Connexion impossible. Vérifiez votre réseau puis réessayez.";

async function request(url: string, init: RequestInit, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    throw new Error(NETWORK_ERROR);
  } finally {
    clearTimeout(timer);
  }
}

const publicHeaders = { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" };

export async function fetchProducts(): Promise<Product[]> {
  const res = await request(`${SUPABASE_URL}/rest/v1/products?select=*&available=eq.true&order=sort_order.asc`, { headers: publicHeaders });
  if (!res.ok) throw new Error("Menu indisponible.");
  const rows = await res.json();
  if (!Array.isArray(rows)) throw new Error("Menu indisponible.");
  return rows as Product[];
}

export type CreateOrderInput = {
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  delivery_zone: string;
  customer_note: string;
  items: { id: string; quantity: number }[];
};
export type OrderLine = { id: string; name: string; quantity: number; unit_price_xof: number; line_total_xof: number };
export type PaymentLink = { amount: number; url: string; label: string };
export type CreateOrderResult = {
  order_number: number;
  created_at: string;
  lines: OrderLine[];
  subtotal_xof: number;
  delivery_fee_xof: number;
  delivery_free: boolean;
  delivery_zone_label: string;
  total_xof: number;
  payable_online_xof: number;
  payment_links: PaymentLink[];
  delivery_eta: string;
};

export async function createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
  const res = await request(`${FUNCTIONS_URL}/create-order`, { method: "POST", headers: publicHeaders, body: JSON.stringify(input) }, 20000);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || "La commande n'a pas pu être enregistrée.");
  return data as CreateOrderResult;
}

export async function declarePayment(order_number: number, customer_phone: string): Promise<void> {
  // Signale à NL Food que le client dit avoir payé. Ne confirme jamais le paiement.
  await request(`${FUNCTIONS_URL}/declare-payment`, { method: "POST", headers: publicHeaders, body: JSON.stringify({ order_number, customer_phone }) });
}

export type TrackResult = { order_number: number; total_xof: number; payment_status: string; order_status: string; created_at: string };

export async function trackOrder(order_number: number, customer_phone: string): Promise<TrackResult> {
  const res = await request(`${FUNCTIONS_URL}/track-order`, { method: "POST", headers: publicHeaders, body: JSON.stringify({ order_number, customer_phone }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || "Commande introuvable.");
  return data as TrackResult;
}

// ----- Administration (compte Supabase Auth autorisé dans la table admin_emails) -----

export async function adminLogin(password: string): Promise<string> {
  const res = await request(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { method: "POST", headers: publicHeaders, body: JSON.stringify({ email: ADMIN_EMAIL, password }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.access_token) throw new Error("Mot de passe incorrect.");
  return data.access_token as string;
}

const authHeaders = (token: string) => ({ apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" });

export async function adminOrders(token: string): Promise<OrderRow[]> {
  const res = await request(`${SUPABASE_URL}/rest/v1/orders?select=*&order=created_at.desc&limit=200`, { headers: authHeaders(token) });
  if (res.status === 401) throw new Error("SESSION");
  if (!res.ok) throw new Error("Impossible de charger les commandes.");
  const rows = await res.json();
  return Array.isArray(rows) ? (rows as OrderRow[]) : [];
}

export async function adminUpdateOrder(token: string, orderNumber: number, patch: Partial<Pick<OrderRow, "payment_status" | "order_status">>): Promise<void> {
  const res = await request(`${SUPABASE_URL}/rest/v1/orders?order_number=eq.${orderNumber}`, { method: "PATCH", headers: { ...authHeaders(token), Prefer: "return=representation" }, body: JSON.stringify(patch) });
  if (res.status === 401) throw new Error("SESSION");
  const rows = await res.json().catch(() => []);
  // Si le compte n'est pas administrateur, la sécurité ne modifie aucune ligne.
  if (!res.ok || !Array.isArray(rows) || rows.length === 0) throw new Error("Modification refusée : ce compte n'est pas autorisé.");
}

export async function adminProducts(token: string): Promise<Product[]> {
  const res = await request(`${SUPABASE_URL}/rest/v1/products?select=*&order=sort_order.asc`, { headers: authHeaders(token) });
  if (res.status === 401) throw new Error("SESSION");
  if (!res.ok) throw new Error("Impossible de charger le menu.");
  const rows = await res.json();
  return Array.isArray(rows) ? (rows as Product[]) : [];
}

export async function adminUpdateProduct(token: string, id: string, patch: Partial<Pick<Product, "price_xof" | "price_label" | "available">>): Promise<void> {
  const res = await request(`${SUPABASE_URL}/rest/v1/products?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", headers: { ...authHeaders(token), Prefer: "return=representation" }, body: JSON.stringify(patch) });
  if (res.status === 401) throw new Error("SESSION");
  const rows = await res.json().catch(() => []);
  if (!res.ok || !Array.isArray(rows) || rows.length === 0) throw new Error("Modification refusée : ce compte n'est pas autorisé.");
}
