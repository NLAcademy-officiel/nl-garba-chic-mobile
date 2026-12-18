import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, Linking, ScrollView, StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import garbaImageBase64 from "../assets/images/dishes/garba-image";
import {
  CUSTOMER_SERVICE_PHONE,
  ORDER_LABELS,
  PAYMENT_LABELS,
  WHATSAPP_NUMBER,
  createOrder,
  fetchProducts,
  trackOrder,
  type Product,
  type TrackResult
} from "../lib/api";

const categories = ["Tout", "Garba", "Cuisine camerounaise"] as const;
const WHATSAPP_URL = `https://wa.me/${WHATSAPP_NUMBER}`;

// Menu de secours si le serveur est injoignable (lecture seule : le serveur recalcule toujours les prix à la commande).
const FALLBACK_PRODUCTS: Product[] = [
  { id: "garba", name: "Garba traditionnel", detail: "Attiéké, thon, alloco, piment et crudités fraîches.", category: "Garba", category_label: "SPÉCIALITÉ IVOIRIENNE", price_xof: 1000, price_label: "À partir de 1 000 FCFA", available: true, sort_order: 1 },
  { id: "ndole", name: "Ndolé", detail: "Feuilles de ndolé, crevettes et accompagnement", category: "Cuisine camerounaise", category_label: "CUISINE CAMEROUNAISE", price_xof: 3000, price_label: "3 000 à 4 500 FCFA", available: true, sort_order: 2 },
  { id: "koki", name: "Koki", detail: "Gâteau de haricots traditionnel, servi avec plantain", category: "Cuisine camerounaise", category_label: "CUISINE CAMEROUNAISE", price_xof: 3000, price_label: "3 000 à 4 500 FCFA", available: true, sort_order: 3 },
  { id: "taro", name: "Taro sauce jaune", detail: "Taro accompagné de sa sauce jaune traditionnelle", category: "Cuisine camerounaise", category_label: "CUISINE CAMEROUNAISE", price_xof: 3000, price_label: "3 000 à 4 500 FCFA", available: true, sort_order: 4 }
];

const DISH_IMAGES: Record<string, any> = {
  garba: { uri: `data:image/jpeg;base64,${garbaImageBase64}` },
  ndole: require("../assets/images/dishes/ndole.jpg"),
  koki: require("../assets/images/dishes/koki.jpg"),
  taro: require("../assets/images/dishes/taro-sauce-jaune.jpg")
};

type Feedback = { title: string; message: string; links?: { label: string; url: string; primary?: boolean }[] };

const fcfa = (n: number) => `${n.toLocaleString("fr-FR")} FCFA`;

export default function HomeScreen() {
  const [products, setProducts] = useState<Product[]>(FALLBACK_PRODUCTS);
  const [menuError, setMenuError] = useState(false);
  const [activeCategory, setActiveCategory] = useState<(typeof categories)[number]>("Tout");
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [orderNote, setOrderNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [trackNumber, setTrackNumber] = useState("");
  const [trackPhone, setTrackPhone] = useState("");
  const [tracking, setTracking] = useState(false);
  const [trackResult, setTrackResult] = useState<TrackResult | null>(null);
  const [trackError, setTrackError] = useState("");

  useEffect(() => {
    let alive = true;
    fetchProducts()
      .then((rows) => { if (alive && rows.length > 0) { setProducts(rows); setMenuError(false); } })
      .catch(() => { if (alive) setMenuError(true); });
    return () => { alive = false; };
  }, []);

  const visibleDishes = useMemo(
    () => activeCategory === "Tout" ? products : products.filter((dish) => dish.category === activeCategory),
    [activeCategory, products]
  );

  const cartItems = products.filter((dish) => (cart[dish.id] ?? 0) > 0);
  const cartCount = Object.values(cart).reduce((total, quantity) => total + quantity, 0);
  const cartMinimum = cartItems.reduce((total, dish) => total + dish.price_xof * (cart[dish.id] ?? 0), 0);

  const addToCart = (id: string) => {
    setCart((current) => ({ ...current, [id]: Math.min((current[id] ?? 0) + 1, 20) }));
  };

  const removeFromCart = (id: string) => {
    setCart((current) => {
      const next = { ...current };
      if ((next[id] ?? 0) <= 1) delete next[id];
      else next[id] -= 1;
      return next;
    });
  };

  const submitOrder = async () => {
    if (submitting) return;
    if (cartItems.length === 0) {
      setFeedback({ title: "Panier vide", message: "Ajoutez au moins un plat avant de commander." });
      return;
    }
    if (!customerName.trim() || !customerPhone.trim() || !deliveryAddress.trim()) {
      setFeedback({ title: "Informations manquantes", message: "Renseignez votre nom, votre téléphone et votre adresse de livraison." });
      return;
    }
    setSubmitting(true);
    try {
      const result = await createOrder({
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim(),
        delivery_address: deliveryAddress.trim(),
        customer_note: orderNote.trim(),
        items: cartItems.map((dish) => ({ id: dish.id, quantity: cart[dish.id] }))
      });
      const wa = `${WHATSAPP_URL}?text=${encodeURIComponent(`Bonjour NL Food, ma commande n°${result.order_number} (${fcfa(result.total_xof)}) est enregistrée. Merci de la confirmer.`)}`;
      const links: Feedback["links"] = [];
      if (result.payment_link) links.push({ label: `PAYER ${fcfa(result.total_xof)} (SASPAY)`, url: result.payment_link, primary: true });
      links.push({ label: "ENVOYER MA COMMANDE SUR WHATSAPP", url: wa, primary: !result.payment_link });
      const lines = [
        `Total : ${fcfa(result.total_xof)}`,
        result.payment_link
          ? "Vous pouvez payer maintenant avec le lien sécurisé SasPay. Votre commande sera confirmée après vérification du paiement par l'équipe NL Food."
          : "Le montant exact de votre commande vous sera confirmé par NL Food (portions variables) avant le paiement. Écrivez-nous sur WhatsApp avec votre numéro de commande.",
        result.delivery_free ? "Livraison offerte." : "Livraison : frais à régler au livreur à la réception.",
        "Délai indicatif : 10 à 90 minutes selon la localisation.",
        `Notez votre numéro n°${result.order_number} pour suivre la commande.`
      ];
      setTrackNumber(String(result.order_number));
      setTrackPhone(customerPhone.trim());
      setCart({});
      setOrderNote("");
      setCartOpen(false);
      setFeedback({ title: `Commande n°${result.order_number} enregistrée`, message: lines.join("\n\n"), links });
    } catch (error) {
      setFeedback({ title: "Commande non envoyée", message: error instanceof Error ? error.message : "Réessayez dans un instant ou contactez-nous sur WhatsApp." });
    } finally {
      setSubmitting(false);
    }
  };

  const submitTracking = async () => {
    const number = Number(trackNumber.trim().replace("#", ""));
    if (!Number.isInteger(number) || number < 1 || trackPhone.trim().length < 8) {
      setTrackError("Entrez votre numéro de commande et votre téléphone.");
      setTrackResult(null);
      return;
    }
    setTracking(true);
    setTrackError("");
    try {
      setTrackResult(await trackOrder(number, trackPhone.trim()));
    } catch (error) {
      setTrackResult(null);
      setTrackError(error instanceof Error ? error.message : "Commande introuvable.");
    } finally {
      setTracking(false);
    }
  };

  const openLink = (url: string) => {
    Linking.openURL(url).catch(() => setFeedback({ title: "Lien indisponible", message: `Impossible d'ouvrir le lien. Contactez NL Food au ${CUSTOMER_SERVICE_PHONE}.` }));
  };

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#101010" />
      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.logoWrap} accessibilityLabel="NL Food">
            <Text style={styles.logoText}>NL FOOD</Text>
            <Text style={styles.logoSub}>SAVEURS & CONVIVIALITÉ</Text>
          </View>
          <TouchableOpacity accessibilityLabel="Ouvrir le panier" style={styles.cartButton} onPress={() => setCartOpen((open) => !open)}>
            <Text style={styles.cartIcon}>PANIER</Text>
            <View style={styles.cartCount}><Text style={styles.cartCountText}>{cartCount}</Text></View>
          </TouchableOpacity>
        </View>

        <View style={styles.hero}>
          <Text style={styles.eyebrow}>LES SAVEURS QUI RASSEMBLENT</Text>
          <Text style={styles.heroTitle}>Le goût du vrai.{"\n"}Le plaisir chez vous.</Text>
          <Text style={styles.heroText}>Retrouvez vos spécialités préférées et commandez simplement depuis Abidjan.</Text>
          <TouchableOpacity style={styles.primaryButton} onPress={() => { setActiveCategory("Tout"); setCartOpen(false); }}>
            <Text style={styles.primaryButtonText}>DÉCOUVRIR LE MENU  →</Text>
          </TouchableOpacity>
          <View style={styles.heroDecor}><Text style={styles.heroDecorText}>NL</Text></View>
        </View>

        <View style={styles.section}>
          <View style={styles.benefits}>
            <Text style={styles.benefitTitle}>VOS AVANTAGES NL FOOD</Text>
            <Text style={styles.benefitText}>Dès 1 000 F : 1 bouteille d’eau fraîche scellée offerte.</Text>
            <Text style={styles.benefitText}>Dès 1 500 F : 1 bouteille d’eau fraîche + 1 jus frais offerts.</Text>
          </View>
          <View style={styles.sectionHeading}>
            <View>
              <Text style={styles.kicker}>À LA CARTE</Text>
              <Text style={styles.sectionTitle}>Nos spécialités</Text>
            </View>
            <Text style={styles.seeAll}> {visibleDishes.length} PLATS </Text>
          </View>
          {menuError && <Text style={more.menuWarning}>Menu en mode hors ligne : les prix définitifs sont confirmés à la commande.</Text>}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryList}>
            {categories.map((category) => {
              const selected = activeCategory === category;
              return (
                <TouchableOpacity key={category} onPress={() => setActiveCategory(category)} style={[styles.category, selected && styles.categoryActive]}>
                  <Text style={[styles.categoryText, selected && styles.categoryTextActive]}>{category}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {visibleDishes.map((dish) => (
            <View key={dish.id} style={styles.dishCard}>
              {DISH_IMAGES[dish.id] ? (
                <Image source={DISH_IMAGES[dish.id]} style={styles.dishPhoto} resizeMode="cover" accessibilityLabel={dish.name} />
              ) : (
                <View style={styles.dishArtwork}><Text style={styles.dishArtworkText}>NL</Text></View>
              )}
              <View style={styles.dishInfo}>
                <Text style={styles.dishCategory}>{dish.category_label}</Text>
                <Text style={styles.dishName}>{dish.name}</Text>
                <Text style={styles.dishDetail}>{dish.detail}</Text>
                <Text style={styles.dishPrice}>{dish.price_label}</Text>
                <TouchableOpacity onPress={() => addToCart(dish.id)} style={styles.addButton}>
                  <Text style={styles.addButtonText}>AJOUTER AU PANIER  +</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>

        {cartOpen && (
          <View style={styles.cartPanel}>
            <View style={styles.cartHeading}>
              <Text style={styles.cartTitle}>Votre panier</Text>
              <TouchableOpacity onPress={() => setCartOpen(false)}><Text style={styles.closeCart}>FERMER ✕</Text></TouchableOpacity>
            </View>
            {cartItems.length === 0 ? (
              <Text style={styles.emptyCart}>Votre panier est vide. Ajoutez un plat pour commencer.</Text>
            ) : (
              <>
                {cartItems.map((dish) => (
                  <View key={dish.id} style={styles.cartLine}>
                    <View style={styles.cartLineInfo}>
                      <Text style={styles.cartDishName}>{dish.name}</Text>
                      <Text style={styles.cartDishPrice}>{dish.price_label}</Text>
                    </View>
                    <View style={styles.quantityControls}>
                      <TouchableOpacity style={styles.quantityButton} onPress={() => removeFromCart(dish.id)}><Text style={styles.quantityText}>−</Text></TouchableOpacity>
                      <Text style={styles.quantityValue}>{cart[dish.id]}</Text>
                      <TouchableOpacity style={styles.quantityButton} onPress={() => addToCart(dish.id)}><Text style={styles.quantityText}>+</Text></TouchableOpacity>
                    </View>
                  </View>
                ))}
                <Text style={styles.cartEstimate}>Estimation minimale : {fcfa(cartMinimum)}</Text>
                <Text style={styles.cartNotice}>Le total définitif dépend de la portion choisie. NL Food vous le confirme avant tout paiement lorsque le prix est variable.</Text>
                <View style={styles.deliveryRules}>
                  <Text style={styles.deliveryRulesTitle}>LIVRAISON NL FOOD</Text>
                  <Text style={styles.deliveryRulesText}>Gratuite dans la zone industrielle de Yopougon, à Site ADO et à Site Bell Air.</Text>
                  <Text style={styles.deliveryRulesText}>Dès 1 500 F d’achat : livraison gratuite partout à Abidjan.</Text>
                  <Text style={styles.deliveryRulesText}>En dessous de 1 500 F hors zones gratuites : frais à payer au livreur à la réception.</Text>
                  <Text style={styles.deliveryRulesText}>Délai estimé : 10 à 90 minutes selon votre localisation.</Text>
                </View>
                <Text style={styles.orderFormTitle}>Vos coordonnées de livraison</Text>
                <TextInput value={customerName} onChangeText={setCustomerName} placeholder="Votre nom complet" placeholderTextColor="#8C877D" style={styles.orderInput} />
                <TextInput value={customerPhone} onChangeText={setCustomerPhone} placeholder="Votre numéro de téléphone" placeholderTextColor="#8C877D" keyboardType="phone-pad" style={styles.orderInput} />
                <TextInput value={deliveryAddress} onChangeText={setDeliveryAddress} placeholder="Commune, quartier et adresse précise" placeholderTextColor="#8C877D" style={styles.orderInput} />
                <TextInput value={orderNote} onChangeText={setOrderNote} placeholder="Précisions (facultatif)" placeholderTextColor="#8C877D" multiline style={[styles.orderInput, styles.orderNoteInput]} />
                <TouchableOpacity style={[styles.orderButton, { opacity: submitting ? 0.6 : 1 }]} disabled={submitting} onPress={submitOrder}>
                  {submitting ? <ActivityIndicator color="#101010" /> : <Text style={styles.orderButtonText}>VALIDER MA COMMANDE</Text>}
                </TouchableOpacity>
                <Text style={styles.cartNotice}>Votre commande est enregistrée immédiatement. Une commande n'est confirmée qu'après vérification du paiement par l'équipe NL Food.</Text>
              </>
            )}
          </View>
        )}

        <View style={more.trackBox}>
          <Text style={styles.deliveryKicker}>SUIVI DE COMMANDE</Text>
          <Text style={more.trackTitle}>Où en est ma commande ?</Text>
          <TextInput value={trackNumber} onChangeText={setTrackNumber} placeholder="Numéro de commande" placeholderTextColor="#8C877D" keyboardType="number-pad" style={styles.orderInput} />
          <TextInput value={trackPhone} onChangeText={setTrackPhone} placeholder="Téléphone utilisé pour la commande" placeholderTextColor="#8C877D" keyboardType="phone-pad" style={styles.orderInput} />
          <TouchableOpacity style={[more.trackButton, { opacity: tracking ? 0.6 : 1 }]} disabled={tracking} onPress={submitTracking}>
            {tracking ? <ActivityIndicator color="#F4B51B" /> : <Text style={more.trackButtonText}>VOIR L'ÉTAT</Text>}
          </TouchableOpacity>
          {trackError ? <Text style={more.trackError}>{trackError}</Text> : null}
          {trackResult && (
            <View style={more.trackResult}>
              <Text style={more.trackResultTitle}>Commande n°{trackResult.order_number} · {fcfa(trackResult.total_xof)}</Text>
              <Text style={more.trackResultLine}>{ORDER_LABELS[trackResult.order_status] ?? trackResult.order_status}</Text>
              <Text style={more.trackResultLine}>{PAYMENT_LABELS[trackResult.payment_status] ?? trackResult.payment_status}</Text>
            </View>
          )}
        </View>

        <View style={styles.delivery}>
          <Text style={styles.deliveryKicker}>NL FOOD À ABIDJAN</Text>
          <Text style={styles.deliveryTitle}>Vos envies, notre cuisine.</Text>
          <Text style={styles.deliveryText}>Commandes et service client : {CUSTOMER_SERVICE_PHONE}. Contactez-nous pour confirmer votre commande, les portions et la livraison.</Text>
          <TouchableOpacity style={styles.primaryButton} onPress={() => openLink(WHATSAPP_URL)}><Text style={styles.primaryButtonText}>COMMANDER SUR WHATSAPP  →</Text></TouchableOpacity>
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerBrand}>NL FOOD</Text>
          <Text style={styles.footerText}>La gourmandise, tout simplement.</Text>
        </View>
      </ScrollView>
      {feedback && (
        <View style={styles.feedbackOverlay}>
          <View style={styles.feedbackCard}>
            <Text style={styles.feedbackTitle}>{feedback.title}</Text>
            <ScrollView>
              <Text selectable style={styles.feedbackMessage}>{feedback.message}</Text>
            </ScrollView>
            {feedback.links?.map((link) => (
              <TouchableOpacity key={link.url} style={link.primary ? styles.feedbackPrimary : styles.feedbackClose} onPress={() => openLink(link.url)}>
                <Text style={link.primary ? styles.feedbackPrimaryText : styles.feedbackCloseText}>{link.label}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.feedbackClose} onPress={() => setFeedback(null)}>
              <Text style={styles.feedbackCloseText}>FERMER</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F7F5F0" },
  header: { backgroundColor: "#101010", paddingHorizontal: 18, paddingTop: 4, paddingBottom: 4, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  logoWrap: { width: 174, height: 76, marginLeft: -10, justifyContent: "center" },
  logoText: { color: "#F4B51B", fontSize: 19, fontWeight: "900", letterSpacing: 1.2 },
  logoSub: { color: "#C9C4BA", fontSize: 7, fontWeight: "800", letterSpacing: 1.5, marginTop: 5 },
  cartButton: { borderWidth: 1, borderColor: "#51432B", borderRadius: 20, paddingHorizontal: 13, paddingVertical: 9, flexDirection: "row", alignItems: "center", gap: 8 },
  cartIcon: { color: "#FFFFFF", fontSize: 9, fontWeight: "800", letterSpacing: 1 },
  cartCount: { backgroundColor: "#F4B51B", borderRadius: 10, width: 19, height: 19, alignItems: "center", justifyContent: "center" },
  cartCountText: { color: "#101010", fontSize: 10, fontWeight: "900" },
  hero: { backgroundColor: "#171717", paddingHorizontal: 24, paddingTop: 42, paddingBottom: 38, overflow: "hidden" },
  eyebrow: { color: "#F4B51B", fontSize: 10, fontWeight: "800", letterSpacing: 2 },
  heroTitle: { color: "#FFFFFF", fontSize: 35, lineHeight: 42, fontWeight: "900", marginTop: 17, maxWidth: 300 },
  heroText: { color: "#C9C4BA", fontSize: 13, lineHeight: 21, marginTop: 13, maxWidth: 300 },
  primaryButton: { backgroundColor: "#F4B51B", alignSelf: "flex-start", paddingHorizontal: 17, paddingVertical: 14, borderRadius: 4, marginTop: 23 },
  primaryButtonText: { color: "#171717", fontSize: 10, fontWeight: "900", letterSpacing: 0.8 },
  heroDecor: { position: "absolute", right: -23, bottom: -44, borderWidth: 1, borderColor: "#3B3325", borderRadius: 100, width: 190, height: 190, alignItems: "center", justifyContent: "center" },
  heroDecorText: { color: "#29251E", fontSize: 78, fontWeight: "900" },
  section: { paddingHorizontal: 20, paddingTop: 30, paddingBottom: 28 },
  benefits: { backgroundColor: "#171717", borderRadius: 8, padding: 17, marginBottom: 25, borderLeftWidth: 4, borderLeftColor: "#F4B51B" },
  benefitTitle: { color: "#F4B51B", fontSize: 10, fontWeight: "900", letterSpacing: 1.3, marginBottom: 8 },
  benefitText: { color: "#FFFFFF", fontSize: 12, lineHeight: 19, marginTop: 3 },
  sectionHeading: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  kicker: { color: "#C68A12", fontSize: 9, fontWeight: "900", letterSpacing: 2 },
  sectionTitle: { color: "#191919", fontSize: 25, fontWeight: "900", marginTop: 5 },
  seeAll: { color: "#8A6B32", fontSize: 9, fontWeight: "900", letterSpacing: 1 },
  categoryList: { gap: 8, paddingVertical: 19 },
  category: { borderWidth: 1, borderColor: "#DED9CE", borderRadius: 22, paddingHorizontal: 15, paddingVertical: 10 },
  categoryActive: { backgroundColor: "#171717", borderColor: "#171717" },
  categoryText: { color: "#615D55", fontSize: 11, fontWeight: "700" },
  categoryTextActive: { color: "#FFFFFF" },
  dishCard: { backgroundColor: "#FFFFFF", borderRadius: 9, marginBottom: 12, padding: 11, flexDirection: "row", gap: 14, elevation: 1 },
  dishArtwork: { width: 104, height: 112, borderRadius: 6, backgroundColor: "#211E18", alignItems: "center", justifyContent: "center" },
  dishPhoto: { width: 104, height: 112, borderRadius: 6, backgroundColor: "#E8E1D5" },
  dishArtworkText: { color: "#F4B51B", fontSize: 30, fontWeight: "900", letterSpacing: 2 },
  dishInfo: { flex: 1, justifyContent: "center", paddingVertical: 4 },
  dishCategory: { color: "#C68A12", fontSize: 8, fontWeight: "900", letterSpacing: 1 },
  dishName: { color: "#1B1B1B", fontSize: 16, fontWeight: "900", marginTop: 7 },
  dishDetail: { color: "#77736B", fontSize: 10, lineHeight: 15, marginTop: 4 },
  dishPrice: { color: "#171717", fontSize: 11, fontWeight: "900", marginTop: 7 },
  addButton: { alignSelf: "flex-start", backgroundColor: "#171717", borderRadius: 4, paddingHorizontal: 10, paddingVertical: 8, marginTop: 9 },
  addButtonText: { color: "#F4B51B", fontSize: 8, fontWeight: "900", letterSpacing: 0.5 },
  cartPanel: { marginHorizontal: 20, marginBottom: 22, padding: 17, backgroundColor: "#FFFFFF", borderRadius: 9, borderWidth: 1, borderColor: "#E7E0D3" },
  cartHeading: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  cartTitle: { color: "#191919", fontSize: 20, fontWeight: "900" },
  closeCart: { color: "#8A6B32", fontSize: 9, fontWeight: "900" },
  emptyCart: { color: "#77736B", fontSize: 12, lineHeight: 19 },
  cartLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: "#EEEAE2" },
  cartLineInfo: { flex: 1, paddingRight: 8 },
  cartDishName: { color: "#191919", fontSize: 13, fontWeight: "800" },
  cartDishPrice: { color: "#77736B", fontSize: 10, marginTop: 4 },
  quantityControls: { flexDirection: "row", alignItems: "center", gap: 10 },
  quantityButton: { width: 27, height: 27, borderRadius: 14, backgroundColor: "#F0E9DB", alignItems: "center", justifyContent: "center" },
  quantityText: { color: "#171717", fontSize: 17, fontWeight: "800" },
  quantityValue: { color: "#171717", fontSize: 13, fontWeight: "900" },
  orderFormTitle: { color: "#191919", fontSize: 15, fontWeight: "900", marginTop: 20, marginBottom: 9 },
  paymentChoices: { gap: 8, marginTop: 12 },
  paymentChoice: { borderWidth: 1, borderColor: "#DED9CE", borderRadius: 6, padding: 12, backgroundColor: "#FAF9F6" },
  paymentChoiceActive: { backgroundColor: "#171717", borderColor: "#F4B51B" },
  paymentChoiceTitle: { color: "#191919", fontSize: 14, fontWeight: "900" },
  paymentChoiceTitleActive: { color: "#F4B51B" },
  paymentChoiceDetail: { color: "#77736B", fontSize: 10, marginTop: 4 },
  deliveryRules: { backgroundColor: "#F5F0E5", padding: 13, borderRadius: 6, marginTop: 14 },
  deliveryRulesTitle: { color: "#A87810", fontSize: 10, fontWeight: "900", marginBottom: 6, letterSpacing: 1 },
  deliveryRulesText: { color: "#514B40", fontSize: 10, lineHeight: 16, marginTop: 3 },
  orderInput: { borderWidth: 1, borderColor: "#DED9CE", borderRadius: 6, backgroundColor: "#FAF9F6", paddingHorizontal: 12, paddingVertical: 11, color: "#191919", fontSize: 12, marginTop: 8 },
  orderNoteInput: { minHeight: 74, textAlignVertical: "top" },
  orderButton: { backgroundColor: "#F4B51B", borderRadius: 5, paddingHorizontal: 13, paddingVertical: 15, alignItems: "center", marginTop: 13 },
  orderButtonText: { color: "#101010", fontSize: 10, fontWeight: "900", letterSpacing: 0.4 },
  cartEstimate: { color: "#171717", fontSize: 13, fontWeight: "900", marginTop: 14 },
  cartNotice: { color: "#77736B", fontSize: 10, lineHeight: 16, marginTop: 7 },
  delivery: { marginHorizontal: 20, backgroundColor: "#EDE7D9", borderRadius: 8, padding: 22, marginBottom: 25 },
  deliveryKicker: { color: "#99752F", fontSize: 9, fontWeight: "900", letterSpacing: 1.5 },
  deliveryTitle: { color: "#1A1A1A", fontSize: 21, fontWeight: "900", marginTop: 9 },
  deliveryText: { color: "#686257", fontSize: 11, lineHeight: 18, marginTop: 8 },
  footer: { backgroundColor: "#101010", padding: 24, alignItems: "center" },
  footerBrand: { color: "#F4B51B", fontWeight: "900", letterSpacing: 2, fontSize: 13 },
  footerText: { color: "#A7A197", fontSize: 10, marginTop: 7 },
  feedbackOverlay: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 1000, elevation: 20, backgroundColor: "rgba(0,0,0,0.72)", justifyContent: "center", alignItems: "center", padding: 20 },
  feedbackCard: { width: "100%", maxWidth: 420, maxHeight: "85%", backgroundColor: "#FFFFFF", borderRadius: 12, padding: 20, borderWidth: 2, borderColor: "#F4B51B" },
  feedbackTitle: { color: "#171717", fontSize: 19, fontWeight: "900", marginBottom: 12 },
  feedbackMessage: { color: "#514B40", fontSize: 13, lineHeight: 21 },
  feedbackPrimary: { backgroundColor: "#F4B51B", borderRadius: 5, padding: 15, alignItems: "center", marginTop: 18 },
  feedbackPrimaryText: { color: "#101010", fontSize: 11, fontWeight: "900" },
  feedbackClose: { backgroundColor: "#171717", borderRadius: 5, padding: 13, alignItems: "center", marginTop: 10 },
  feedbackCloseText: { color: "#F4B51B", fontSize: 11, fontWeight: "900" }
});

const more = StyleSheet.create({
  menuWarning: { color: "#8A6B32", fontSize: 10, lineHeight: 15, marginTop: 10 },
  trackBox: { marginHorizontal: 20, marginBottom: 22, padding: 17, backgroundColor: "#FFFFFF", borderRadius: 9, borderWidth: 1, borderColor: "#E7E0D3" },
  trackTitle: { color: "#1A1A1A", fontSize: 18, fontWeight: "900", marginTop: 8, marginBottom: 4 },
  trackButton: { backgroundColor: "#171717", borderRadius: 5, padding: 14, alignItems: "center", marginTop: 12 },
  trackButtonText: { color: "#F4B51B", fontSize: 10, fontWeight: "900", letterSpacing: 0.5 },
  trackError: { color: "#9B2C1F", fontSize: 11, lineHeight: 17, marginTop: 10 },
  trackResult: { backgroundColor: "#F5F0E5", borderRadius: 6, padding: 13, marginTop: 12, borderLeftWidth: 4, borderLeftColor: "#F4B51B" },
  trackResultTitle: { color: "#171717", fontSize: 13, fontWeight: "900" },
  trackResultLine: { color: "#514B40", fontSize: 12, lineHeight: 19, marginTop: 4 }
});
