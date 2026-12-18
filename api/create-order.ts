import type { VercelRequest, VercelResponse } from "@vercel/node";

const PRICES: Record<string, number> = { garba: 1000, ndole: 3000, koki: 3000, taro: 3000 };
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SASPAY_API_KEY = process.env.SASPAY_API_KEY;
const APP_URL = "https://nlfood.vercel.app";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(405).json({ error: "Méthode non autorisée." });
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !SASPAY_API_KEY) {
    return res.status(503).json({ error: "Configuration serveur incomplète : les clés SasPay et Supabase doivent être configurées dans Vercel." });
  }
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
    const name = String(body?.customer_name || "").trim();
    const phone = String(body?.customer_phone || "").trim();
    const address = String(body?.delivery_address || "").trim();
    const note = String(body?.customer_note || "").trim().slice(0, 1000);
    const items = Array.isArray(body?.items) ? body.items : [];
    if (!name || !phone || !address || !items.length || items.length > 12) return res.status(400).json({ error: "Informations de commande invalides." });
    const normalized = items.map((item: any) => {
      const id = String(item?.id || "");
      const quantity = Number(item?.quantity);
      if (!(id in PRICES) || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) throw new Error("Un article ou une quantité est invalide.");
      return { id, quantity, unit_price_xof: PRICES[id], line_total_xof: PRICES[id] * quantity };
    });
    const subtotal = normalized.reduce((sum: number, item: any) => sum + item.line_total_xof, 0);
    if (subtotal < 200 || subtotal > 9999999) return res.status(400).json({ error: "Montant de commande hors limites." });
    const area = address.toLowerCase();
    const freeArea = ["zone industrielle", "site ado", "cité ado", "site bell air", "bell air"].some((zone) => area.includes(zone));
    const deliveryFree = freeArea || subtotal >= 1500;
    const orderRes = await fetch(`${SUPABASE_URL}/rest/v1/orders`, {
      method: "POST",
      headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify({ customer_name: name, customer_phone: phone, delivery_address: address, customer_note: note || null, order_items: normalized, subtotal_xof: subtotal, delivery_fee_xof: 0, total_xof: subtotal, payment_amount_xof: subtotal, payment_status: "pending", order_status: "pending_confirmation" })
    });
    const orderRows = await orderRes.json().catch(() => []);
    if (!orderRes.ok || !Array.isArray(orderRows) || !orderRows[0]?.id) return res.status(502).json({ error: "Impossible d'enregistrer la commande." });
    const order = orderRows[0];
    const waText = encodeURIComponent(`Bonjour NL Food, je viens d'effectuer le paiement de la commande #${order.order_number}. Merci de vérifier la transaction et de confirmer la livraison.`);
    const checkoutRes = await fetch("https://api.saspay.me/api/v1/checkout-sessions/", {
      method: "POST",
      headers: { Authorization: `Bearer ${SASPAY_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ amount: subtotal.toFixed(2), currency: "XOF", description: `Commande NL Food #${order.order_number}`, customer_name: name, return_url: `https://wa.me/2250554315148?text=${waText}`, metadata: { order_id: order.id, order_number: order.order_number, source: "nl_food" } }),
      cache: "no-store"
    });
    const checkoutPayload = await checkoutRes.json().catch(() => ({}));
    const checkout = checkoutPayload?.data;
    if (!checkoutRes.ok || !checkout?.id || !checkout?.checkout_url) {
      await fetch(`${SUPABASE_URL}/rest/v1/orders?id=eq.${order.id}`, { method: "PATCH", headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ payment_status: "failed" }) });
      return res.status(502).json({ error: "SasPay n'a pas pu créer la session de paiement." });
    }
    await fetch(`${SUPABASE_URL}/rest/v1/orders?id=eq.${order.id}`, {
      method: "PATCH",
      headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ payment_reference: String(checkout.id) })
    });
    return res.status(200).json({ checkout_url: checkout.checkout_url, order_number: order.order_number });
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : "Requête invalide." });
  }
}
