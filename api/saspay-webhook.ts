import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createHmac, timingSafeEqual } from "node:crypto";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SASPAY_API_KEY = process.env.SASPAY_API_KEY;
const SASPAY_WEBHOOK_SECRET = process.env.SASPAY_WEBHOOK_SECRET;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(405).end();
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !SASPAY_API_KEY || !SASPAY_WEBHOOK_SECRET) return res.status(503).json({ error: "Webhook non configuré." });
  const raw = typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {});
  const timestamp = String(req.headers["x-webhook-timestamp"] || "");
  const signature = String(req.headers["x-webhook-signature"] || "");
  const ts = Number(timestamp);
  if (!/^\d+$/.test(timestamp) || !Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return res.status(400).json({ error: "Horodatage invalide." });
  const expected = createHmac("sha256", SASPAY_WEBHOOK_SECRET).update(`${timestamp}.${raw}`).digest();
  let received: Buffer;
  try { received = Buffer.from(signature, "hex"); } catch { return res.status(401).end(); }
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return res.status(401).json({ error: "Signature invalide." });
  try {
    const event = JSON.parse(raw);
    const data = event?.data;
    const orderId = data?.metadata?.order_id;
    const checkoutId = data?.id;
    if (!orderId || !checkoutId) return res.status(202).json({ received: true, linked: false });
    const orderRes = await fetch(`${SUPABASE_URL}/rest/v1/orders?id=eq.${encodeURIComponent(orderId)}&select=id,total_xof,payment_reference,payment_status`, {
      headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}` }
    });
    const rows = await orderRes.json();
    const order = Array.isArray(rows) ? rows[0] : null;
    if (!order || order.payment_reference !== String(checkoutId) || order.payment_status === "paid") return res.status(200).json({ received: true });
    const verifyRes = await fetch(`https://api.saspay.me/api/v1/checkout-sessions/${encodeURIComponent(String(checkoutId))}/`, {
      headers: { Authorization: `Bearer ${SASPAY_API_KEY}`, "Content-Type": "application/json" },
      cache: "no-store"
    });
    const verifyPayload = await verifyRes.json().catch(() => ({}));
    const verified = verifyPayload?.data;
    if (!verifyRes.ok || verified?.status !== "PAID" || verified?.transaction_status !== "SUCCESS") return res.status(202).json({ received: true, verified: false });
    const paidAmount = Number(verified.amount);
    if (!Number.isFinite(paidAmount) || Math.round(paidAmount) !== Number(order.total_xof)) return res.status(202).json({ received: true, amount_match: false });
    const patch = await fetch(`${SUPABASE_URL}/rest/v1/orders?id=eq.${encodeURIComponent(order.id)}&payment_status=eq.pending`, {
      method: "PATCH",
      headers: { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ payment_status: "paid", order_status: "paid_waiting_delivery" })
    });
    if (!patch.ok) return res.status(500).json({ error: "Mise à jour de la commande impossible." });
    return res.status(200).json({ received: true, paid: true });
  } catch {
    return res.status(400).json({ error: "Événement webhook invalide." });
  }
}
