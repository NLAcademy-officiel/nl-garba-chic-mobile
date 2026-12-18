import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Linking, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  ADMIN_EMAIL,
  ORDER_LABELS,
  PAYMENT_LABELS,
  adminLogin,
  adminOrders,
  adminProducts,
  adminUpdateOrder,
  adminUpdateProduct,
  type OrderRow,
  type Product
} from "../lib/api";

const fcfa = (n: number) => `${n.toLocaleString("fr-FR")} FCFA`;

type Draft = { price: string; label: string };

export default function AdminScreen() {
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [tab, setTab] = useState<"orders" | "menu">("orders");
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [cancelAsk, setCancelAsk] = useState<number | null>(null);

  const fail = useCallback((error: unknown) => {
    if (error instanceof Error && error.message === "SESSION") {
      setToken(null);
      setMessage("Session expirée. Reconnectez-vous.");
    } else {
      setMessage(error instanceof Error ? error.message : "Une erreur est survenue.");
    }
  }, []);

  const load = useCallback(async (t: string) => {
    setBusy(true);
    try {
      const [o, p] = await Promise.all([adminOrders(t), adminProducts(t)]);
      setOrders(o);
      setProducts(p);
      setDrafts(Object.fromEntries(p.map((x) => [x.id, { price: String(x.price_xof), label: x.price_label }])));
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  }, [fail]);

  const login = async () => {
    if (!password) { setMessage("Entrez votre mot de passe."); return; }
    setBusy(true);
    setMessage("");
    try {
      const t = await adminLogin(password);
      setToken(t);
      setPassword("");
      await load(t);
    } catch (error) {
      fail(error);
      setBusy(false);
    }
  };

  const update = async (order: OrderRow, patch: Partial<Pick<OrderRow, "payment_status" | "order_status">>) => {
    if (!token || busy) return;
    setBusy(true);
    setMessage("");
    try {
      await adminUpdateOrder(token, order.order_number, patch);
      setCancelAsk(null);
      setOrders(await adminOrders(token));
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  const saveProduct = async (product: Product, patch: Partial<Pick<Product, "price_xof" | "price_label" | "available">>) => {
    if (!token || busy) return;
    setBusy(true);
    setMessage("");
    try {
      await adminUpdateProduct(token, product.id, patch);
      setProducts(await adminProducts(token));
      setMessage(`${product.name} mis à jour.`);
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  const stats = useMemo(() => {
    const live = orders.filter((o) => o.order_status !== "cancelled");
    const counts: Record<string, number> = {};
    for (const o of live) for (const i of o.order_items ?? []) counts[i.name] = (counts[i.name] ?? 0) + i.quantity;
    return {
      total: orders.length,
      waiting: orders.filter((o) => o.order_status === "pending_confirmation").length,
      paid: orders.filter((o) => o.payment_status === "paid").length,
      preparing: orders.filter((o) => o.order_status === "preparing").length,
      delivered: orders.filter((o) => o.order_status === "delivered").length,
      revenue: orders.filter((o) => o.payment_status === "paid" && o.order_status !== "cancelled").reduce((s, o) => s + (o.payment_amount_xof ?? 0), 0),
      top: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3)
    };
  }, [orders]);

  if (!token) {
    return (
      <SafeAreaView style={s.safe}>
        <StatusBar barStyle="light-content" backgroundColor="#101010" />
        <View style={s.loginWrap}>
          <Text style={s.brand}>NL FOOD</Text>
          <Text style={s.loginTitle}>Espace administrateur</Text>
          <Text style={s.fixedEmail}>{ADMIN_EMAIL}</Text>
          <TextInput value={password} onChangeText={setPassword} placeholder="Mot de passe" placeholderTextColor="#8C877D" secureTextEntry style={s.input} onSubmitEditing={login} />
          <TouchableOpacity style={[s.gold, { opacity: busy ? 0.6 : 1 }]} disabled={busy} onPress={login}>
            {busy ? <ActivityIndicator color="#101010" /> : <Text style={s.goldText}>SE CONNECTER</Text>}
          </TouchableOpacity>
          {message ? <Text style={s.error}>{message}</Text> : null}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#101010" />
      <View style={s.header}>
        <Text style={s.brand}>NL FOOD · ADMIN</Text>
        <View style={s.headerActions}>
          <TouchableOpacity onPress={() => load(token)}><Text style={s.headerLink}>ACTUALISER</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => { setToken(null); setOrders([]); }}><Text style={s.headerLink}>QUITTER</Text></TouchableOpacity>
        </View>
      </View>
      <ScrollView contentContainerStyle={s.content}>
        {busy && <ActivityIndicator color="#C68A12" style={{ marginBottom: 10 }} />}
        {message ? <Text style={s.notice}>{message}</Text> : null}

        <View style={s.statGrid}>
          {([["Commandes", stats.total], ["À confirmer", stats.waiting], ["Payées", stats.paid], ["En préparation", stats.preparing], ["Livrées", stats.delivered]] as const).map(([label, value]) => (
            <View key={label} style={s.stat}><Text style={s.statValue}>{value}</Text><Text style={s.statLabel}>{label}</Text></View>
          ))}
          <View style={[s.stat, s.statWide]}><Text style={s.statValue}>{fcfa(stats.revenue)}</Text><Text style={s.statLabel}>Encaissé en ligne (paiements vérifiés)</Text></View>
        </View>
        {stats.top.length > 0 && <Text style={s.top}>Plus commandés : {stats.top.map(([n, q]) => `${n} (${q})`).join(" · ")}</Text>}

        <View style={s.tabs}>
          <TouchableOpacity style={[s.tab, tab === "orders" && s.tabOn]} onPress={() => setTab("orders")}><Text style={[s.tabText, tab === "orders" && s.tabTextOn]}>COMMANDES</Text></TouchableOpacity>
          <TouchableOpacity style={[s.tab, tab === "menu" && s.tabOn]} onPress={() => setTab("menu")}><Text style={[s.tabText, tab === "menu" && s.tabTextOn]}>MENU ET PRIX</Text></TouchableOpacity>
        </View>

        {tab === "orders" && (orders.length === 0 ? <Text style={s.empty}>Aucune commande pour le moment.</Text> : orders.map((o) => {
          const closed = o.order_status === "cancelled" || o.order_status === "delivered";
          return (
            <View key={o.id} style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.orderNo}>n°{o.order_number}</Text>
                <Text style={s.date}>{new Date(o.created_at).toLocaleString("fr-FR")}</Text>
              </View>
              <Text style={s.line}>{o.customer_name}</Text>
              <View style={s.rowWrap}>
                <TouchableOpacity onPress={() => Linking.openURL(`tel:${o.customer_phone}`)}><Text style={s.link}>{o.customer_phone}</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => Linking.openURL(`https://wa.me/${o.customer_phone.replace(/\D/g, "")}`)}><Text style={s.link}>WhatsApp</Text></TouchableOpacity>
              </View>
              <Text style={s.line}>{o.delivery_address}</Text>
              {(o.order_items ?? []).map((i) => <Text key={i.id} style={s.item}>• {i.name} x{i.quantity} — {fcfa(i.line_total_xof)}</Text>)}
              {o.customer_note ? <Text style={s.note}>Note : {o.customer_note}</Text> : null}
              <Text style={s.item}>Sous-total : {fcfa(o.subtotal_xof)} · Livraison : {o.delivery_fee_xof === 0 ? "offerte" : fcfa(o.delivery_fee_xof)}</Text>
              <Text style={s.total}>Total : {fcfa(o.total_xof)}</Text>
              {o.payment_amount_xof ? <Text style={s.item}>Paiement en ligne attendu (SasPay) : {fcfa(o.payment_amount_xof)}</Text> : <Text style={s.item}>Montant des plats à confirmer avec le client</Text>}
              {o.customer_declared_paid_at && o.payment_status === "pending" ? <Text style={s.declared}>CLIENT DÉCLARE AVOIR PAYÉ · vérifiez dans SasPay</Text> : null}
              <Text style={s.badge}>{ORDER_LABELS[o.order_status] ?? o.order_status} · {PAYMENT_LABELS[o.payment_status] ?? o.payment_status}</Text>
              {!closed && (
                <View style={s.rowWrap}>
                  {o.payment_status === "pending" && (
                    <TouchableOpacity style={s.gold} disabled={busy} onPress={() => update(o, { payment_status: "paid", order_status: o.order_status === "pending_confirmation" ? "paid_waiting_delivery" : o.order_status })}>
                      <Text style={s.goldText}>PAIEMENT VÉRIFIÉ : COMMANDE EFFECTUÉE AVEC SUCCÈS</Text>
                    </TouchableOpacity>
                  )}
                  {o.order_status !== "preparing" && <TouchableOpacity style={s.dark} disabled={busy} onPress={() => update(o, { order_status: "preparing" })}><Text style={s.darkText}>EN PRÉPARATION</Text></TouchableOpacity>}
                  {o.order_status !== "out_for_delivery" && <TouchableOpacity style={s.dark} disabled={busy} onPress={() => update(o, { order_status: "out_for_delivery" })}><Text style={s.darkText}>EN LIVRAISON</Text></TouchableOpacity>}
                  <TouchableOpacity style={s.dark} disabled={busy} onPress={() => update(o, { order_status: "delivered" })}><Text style={s.darkText}>LIVRÉE</Text></TouchableOpacity>
                  <TouchableOpacity style={s.danger} disabled={busy} onPress={() => (cancelAsk === o.order_number ? update(o, { order_status: "cancelled" }) : setCancelAsk(o.order_number))}>
                    <Text style={s.dangerText}>{cancelAsk === o.order_number ? "CONFIRMER L'ANNULATION" : "ANNULER"}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          );
        }))}

        {tab === "menu" && products.map((p) => {
          const d = drafts[p.id] ?? { price: String(p.price_xof), label: p.price_label };
          const price = Number(d.price);
          const valid = Number.isInteger(price) && price >= 0;
          return (
            <View key={p.id} style={s.card}>
              <Text style={s.orderNo}>{p.name}</Text>
              <Text style={s.date}>Prix de base (FCFA) utilisé pour le calcul</Text>
              <TextInput value={d.price} onChangeText={(v) => setDrafts((c) => ({ ...c, [p.id]: { ...d, price: v.replace(/\D/g, "") } }))} keyboardType="number-pad" style={s.input} />
              <Text style={s.date}>Texte de prix affiché aux clients</Text>
              <TextInput value={d.label} onChangeText={(v) => setDrafts((c) => ({ ...c, [p.id]: { ...d, label: v } }))} style={s.input} />
              <View style={s.rowWrap}>
                <TouchableOpacity style={[s.gold, { opacity: valid ? 1 : 0.5 }]} disabled={busy || !valid} onPress={() => saveProduct(p, { price_xof: price, price_label: d.label.trim() || fcfa(price) })}>
                  <Text style={s.goldText}>ENREGISTRER</Text>
                </TouchableOpacity>
                <TouchableOpacity style={p.available ? s.dark : s.danger} disabled={busy} onPress={() => saveProduct(p, { available: !p.available })}>
                  <Text style={p.available ? s.darkText : s.dangerText}>{p.available ? "RENDRE INDISPONIBLE" : "REMETTRE EN VENTE"}</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F7F5F0" },
  loginWrap: { flex: 1, padding: 24, justifyContent: "center", backgroundColor: "#101010" },
  brand: { color: "#F4B51B", fontSize: 16, fontWeight: "900", letterSpacing: 1.5 },
  loginTitle: { color: "#FFFFFF", fontSize: 22, fontWeight: "900", marginTop: 8, marginBottom: 14 },
  header: { backgroundColor: "#101010", paddingHorizontal: 18, paddingVertical: 14, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  headerActions: { flexDirection: "row", gap: 16 },
  headerLink: { color: "#C9C4BA", fontSize: 10, fontWeight: "800", letterSpacing: 0.8 },
  content: { padding: 16, paddingBottom: 40 },
  notice: { color: "#514B40", backgroundColor: "#F5F0E5", padding: 10, borderRadius: 6, fontSize: 12, marginBottom: 10 },
  error: { color: "#FF9C8F", fontSize: 12, marginTop: 12, lineHeight: 18 },
  statGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  stat: { backgroundColor: "#171717", borderRadius: 8, padding: 12, minWidth: "30%", flexGrow: 1 },
  statWide: { minWidth: "100%" },
  statValue: { color: "#F4B51B", fontSize: 18, fontWeight: "900" },
  statLabel: { color: "#C9C4BA", fontSize: 10, marginTop: 3 },
  top: { color: "#514B40", fontSize: 11, marginTop: 10 },
  tabs: { flexDirection: "row", gap: 8, marginTop: 16, marginBottom: 12 },
  tab: { flex: 1, borderWidth: 1, borderColor: "#DED9CE", borderRadius: 6, padding: 11, alignItems: "center" },
  tabOn: { backgroundColor: "#171717", borderColor: "#171717" },
  tabText: { color: "#615D55", fontSize: 10, fontWeight: "900" },
  tabTextOn: { color: "#F4B51B" },
  empty: { color: "#77736B", fontSize: 12, marginTop: 8 },
  card: { backgroundColor: "#FFFFFF", borderRadius: 9, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: "#E7E0D3" },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  rowWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8, alignItems: "center" },
  orderNo: { color: "#171717", fontSize: 16, fontWeight: "900" },
  date: { color: "#77736B", fontSize: 10, marginTop: 6 },
  line: { color: "#191919", fontSize: 12, marginTop: 5 },
  item: { color: "#514B40", fontSize: 12, marginTop: 3 },
  note: { color: "#8A6B32", fontSize: 11, marginTop: 6 },
  fixedEmail: { color: "#F4B51B", fontSize: 14, fontWeight: "800", marginBottom: 6 },
  declared: { color: "#101010", backgroundColor: "#F4B51B", fontSize: 10, fontWeight: "900", paddingHorizontal: 10, paddingVertical: 7, borderRadius: 4, marginTop: 8, alignSelf: "flex-start" },
  link: { color: "#A87810", fontSize: 12, fontWeight: "800", textDecorationLine: "underline" },
  total: { color: "#171717", fontSize: 14, fontWeight: "900", marginTop: 8 },
  badge: { color: "#514B40", fontSize: 11, marginTop: 4 },
  input: { borderWidth: 1, borderColor: "#DED9CE", borderRadius: 6, backgroundColor: "#FAF9F6", paddingHorizontal: 12, paddingVertical: 11, color: "#191919", fontSize: 13, marginTop: 8 },
  gold: { backgroundColor: "#F4B51B", borderRadius: 5, paddingHorizontal: 13, paddingVertical: 12, alignItems: "center", marginTop: 8 },
  goldText: { color: "#101010", fontSize: 10, fontWeight: "900", letterSpacing: 0.4 },
  dark: { backgroundColor: "#171717", borderRadius: 5, paddingHorizontal: 12, paddingVertical: 12, alignItems: "center" },
  darkText: { color: "#F4B51B", fontSize: 10, fontWeight: "900" },
  danger: { borderWidth: 1, borderColor: "#9B2C1F", borderRadius: 5, paddingHorizontal: 12, paddingVertical: 11, alignItems: "center" },
  dangerText: { color: "#9B2C1F", fontSize: 10, fontWeight: "900" }
});
