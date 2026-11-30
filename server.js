// WhatsApp Bot — Nobi's Digital Products (Software / Accounts)
// Meta WhatsApp Cloud API only. No unofficial WhatsApp library.
// Payment: Easypaisa only.
//
// PRICE RULE (critical — kabhi na toren):
// Bot kabhi bhi khud price NAHI dikhata. Prices products.js mein
// hamesha null rehti hain. Jab bhi customer price poochhe, ya
// price dikhani ho, bot pehle owner (OWNER_NUMBER) se poochhta
// hai, aur sirf wahi price customer ko dikhata hai jo owner us
// waqt reply mein bhejta hai. Owner ke reply ke baghair bot
// price invent, guess, ya purani price NAHI dikhata.
// Session state: sirf memory mein (Map), koi database nahi.

require("dotenv").config();
const express = require("express");
const { products, formatPrice, findVariant } = require("./products");

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const WHATSAPP_TOKEN = process.env.WHATSAPP_TOKEN || "";
const PHONE_NUMBER_ID = process.env.PHONE_NUMBER_ID || "";
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || "";
const OWNER_NUMBER = process.env.OWNER_NUMBER || "";
const EASYPAISA_NUMBER = process.env.EASYPAISA_NUMBER || "";
const EASYPAISA_ACCOUNT_NAME = process.env.EASYPAISA_ACCOUNT_NAME || "";

if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID || !VERIFY_TOKEN) {
  console.warn(
    "Warning: WHATSAPP_TOKEN, PHONE_NUMBER_ID ya VERIFY_TOKEN .env mein nahi hai. " +
      "Server phir bhi chalega, lekin WhatsApp ko message nahi bhej payega. README.md dekhein."
  );
}
if (!OWNER_NUMBER) {
  console.warn(
    "Warning: OWNER_NUMBER .env mein nahi hai. Price approval kaam nahi karega — " +
      "owner ki price reply pehchani nahi jayegi. README.md dekhein."
  );
}

// ---------- WhatsApp send helper (Meta Graph API) ----------
async function sendWhatsApp(to, body) {
  if (!WHATSAPP_TOKEN || !PHONE_NUMBER_ID) {
    console.log(`[DRY RUN — WhatsApp configured nahi] To: ${to}\n${body}`);
    return false;
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${WHATSAPP_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "text",
          text: { body },
        }),
      }
    );
    if (!res.ok) console.error("WhatsApp send failed:", res.status, await res.text());
    else console.log("WhatsApp send OK to", to);
    return res.ok;
  } catch (err) {
    console.error("WhatsApp send error:", err.message);
    return false;
  }
}

async function notifyOwner(body) {
  if (!OWNER_NUMBER) {
    console.log(`[OWNER ALERT — OWNER_NUMBER set nahi hai]\n${body}`);
    return;
  }
  await sendWhatsApp(OWNER_NUMBER, body);
}

// ---------- In-memory sessions (koi database nahi) ----------
// step: menu | browse | browse_variant | choose_product | choose_variant |
//        waiting_price | confirm_order | ask_name |
//        payment | proof | booking_product | booking_variant |
//        booking_name | handover | done
// flow: 'order' | 'browse' | 'booking' — price approve hone ke baad
//       customer ko kahan wapas le jana hai, ye batata hai.
const sessions = new Map();
function getSession(from) {
  if (!sessions.has(from)) sessions.set(from, { step: "menu", flow: "order" });
  return sessions.get(from);
}

// ---------- Pending price requests (owner approval) ----------
// Har price request yahan save hoti hai jab tak owner reply na de.
// { id, customerNumber, customerName, productId, productName,
//   variantId, variantLabel, flow, createdAt, status, approvedPrice }
const pendingPriceRequests = [];
let priceRequestSeq = 0;

function normalizeNumber(n) {
  return String(n || "").replace(/\D/g, "").slice(-10);
}
function isOwner(from) {
  return !!OWNER_NUMBER && normalizeNumber(from) === normalizeNumber(OWNER_NUMBER);
}
function normalizeKey(s) {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Amount nikalna: message ke aakhir wala number hi amount hai.
// "PRICE 2500", "Rs. 2,500", "2500 PKR" sab se 2500 milega.
function parseAmount(text) {
  const matches = String(text || "").match(/[\d,]+(?:\.\d+)?/g);
  if (!matches) return null;
  const amount = parseFloat(matches[matches.length - 1].replace(/,/g, ""));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

// Owner reply parse karna. Support:
//   "PRICE 2500"                      -> { key: null, amount: 2500 }
//   "PRICE gemini-12 2500"            -> { key: "gemini-12", amount: 2500 }
//   "PRICE GeminiPro-12M 2500"        -> { key: "GeminiPro-12M", amount: 2500 }
//   "2500" / "Rs. 2500"               -> { key: null, amount: 2500 }
//   Kuch aur                          -> null
function parseOwnerPriceReply(raw) {
  const text = String(raw || "").trim();
  if (!text) return null;
  const amount = parseAmount(text);
  if (!amount) return null;
  if (/^price\b/i.test(text)) {
    const rest = text.replace(/^price\b/i, "").trim();
    const amountStr = String(amount);
    // Aakhri number hata kar jo bacha, wohi product key hai (agar hai to).
    const withoutAmount = rest.replace(/[\d,]+(?:\.\d+)?\s*(?:pkr|rs\.?)?\s*$/i, "").trim();
    return { key: withoutAmount || null, amount };
  }
  // Plain number (ya "Rs. 2500") — sirf tab jab poora message amount hi ho.
  if (/^(?:rs\.?\s*)?[\d,]+(?:\.\d+)?\s*(?:pkr)?$/i.test(text)) {
    return { key: null, amount };
  }
  return null;
}

function latestPending() {
  for (let i = pendingPriceRequests.length - 1; i >= 0; i--) {
    if (pendingPriceRequests[i].status === "pending") return pendingPriceRequests[i];
  }
  return null;
}

function findPendingByKey(key) {
  if (!key) return null;
  const nk = normalizeKey(key);
  for (let i = pendingPriceRequests.length - 1; i >= 0; i--) {
    const p = pendingPriceRequests[i];
    if (p.status !== "pending") continue;
    // Exact: variant id, product id, ya label
    if (nk === normalizeKey(p.variantId) || nk === normalizeKey(p.productId)) return p;
    if (nk === normalizeKey(p.productName + p.variantLabel)) return p;
    // Fuzzy: key mein product ka naam aur variant ki duration/number dono hon.
    // Masalan "GeminiPro-12M" -> gemini + 12 -> Gemini Pro 12 Months.
    const productWord = normalizeKey(p.productName).replace(/pro|premium|subscription|account/g, "");
    const digits = (p.variantLabel.match(/\d+/g) || []).join("");
    if (nk.includes(productWord) && digits && nk.includes(digits)) return p;
    if (nk.includes(normalizeKey(p.variantLabel)) && nk.includes(normalizeKey(p.productName).slice(0, 5))) return p;
  }
  return null;
}

// ---------- Price approval flow ----------
// Customer ne price maangi / price dikhani hai -> owner se poochho.
async function requestPriceApproval(from, product, variant, flow) {
  const session = getSession(from);
  const pending = {
    id: ++priceRequestSeq,
    customerNumber: from,
    customerName: session.name || "",
    productId: product.id,
    productName: product.name,
    variantId: variant.id,
    variantLabel: variant.label,
    flow: flow || "order",
    createdAt: Date.now(),
    status: "pending",
    approvedPrice: null,
  };
  pendingPriceRequests.push(pending);
  session.order = {
    productId: product.id,
    productName: product.name,
    variantId: variant.id,
    variantLabel: variant.label,
    price: null, // Owner approve karega tab hi price ayegi — yahan kabhi khud na likhein.
  };
  session.pendingPriceId = pending.id;
  session.step = "waiting_price";

  // Customer ko: price confirm ho rahi hai, wait karein. KOI price yahan nahi.
  await sendWhatsApp(
    from,
    `Price confirm kar raha hoon, thodi der wait karein. 🙏\n\n` +
      `Product: ${product.name} — ${variant.label}\n` +
      `Jaise hi owner price batayega, main aap ko yahin bhej dunga.\n\n` +
      `Cancel karne ke liye 'cancel' likhein.`
  );

  // Owner ko alert: customer, exact product/variant, aur reply ka tareeqa.
  await notifyOwner(
    `💰 PRICE APPROVAL CHAHIYE\n` +
      `Customer: ${pending.customerName || pending.customerNumber}\n` +
      `Number: ${pending.customerNumber}\n` +
      `Product: ${pending.productName}\n` +
      `Variant / Duration: ${pending.variantLabel}\n` +
      `Product key: ${pending.variantId}\n\n` +
      `Is ko kya price show karni hai? Reply karein:\n` +
      `• PRICE <amount>  — masalan: PRICE 2500\n` +
      `• PRICE <product-key> <amount>  — masalan: PRICE ${pending.variantId} 2500\n` +
      `• Sirf amount bhi bhej sakte hain: 2500\n\n` +
      `Bot customer ko sirf wahi price dikhayega jo aap abhi bhejenge. ` +
      `Bot khud koi price nahi batayega.`
  );
  return pending;
}

// Owner ne price bhej di -> customer ko wahi exact price bhejo, order aage badhao.
async function resolvePriceRequest(pending, amount) {
  pending.status = "answered";
  pending.approvedPrice = amount;
  const session = getSession(pending.customerNumber);
  if (session.order) session.order.price = amount;
  if (session.pendingPriceId === pending.id) session.pendingPriceId = null;

  const priceLine = `Price: Rs. ${amount}`;
  if (pending.flow === "order") {
    session.step = "confirm_order";
    await sendWhatsApp(
      pending.customerNumber,
      `Price mil gayi hai ✅\n\n` +
        `${pending.productName} — ${pending.variantLabel}\n` +
        `${priceLine}\n\n` +
        `Confirm karne ke liye '1' bhejen, change karne ke liye '2' bhejen, cancel ke liye 'cancel' likhein.`
    );
  } else if (pending.flow === "booking") {
    session.step = "booking_name";
    await sendWhatsApp(
      pending.customerNumber,
      `Price mil gayi hai ✅\n\n` +
        `Booking: ${pending.productName} — ${pending.variantLabel}\n` +
        `${priceLine}\n\n` +
        `Apna naam likh kar bhejen, taake stock ate hi aap ko inform kiya ja sake.`
    );
  } else {
    // browse / faq: sirf price batao, order ke liye poochho.
    session.step = "menu";
    await sendWhatsApp(
      pending.customerNumber,
      `Price mil gayi hai ✅\n\n` +
        `${pending.productName} — ${pending.variantLabel}\n` +
        `${priceLine}\n\n` +
        `Order karna hai to '2' likhein, menu ke liye 'menu' likhein.`
    );
  }

  await notifyOwner(
    `✅ Price customer ko bhej di gayi\n` +
      `Customer: ${pending.customerNumber}\n` +
      `Product: ${pending.productName} — ${pending.variantLabel}\n` +
      `Price: Rs. ${amount}`
  );
}

// Owner ka message handle karna (sirf OWNER_NUMBER se).
async function handleOwnerMessage(from, raw) {
  const parsed = parseOwnerPriceReply(raw);
  if (!parsed) {
    const pendingList = pendingPriceRequests
      .filter((p) => p.status === "pending")
      .map((p) => `• #${p.id} ${p.productName} — ${p.variantLabel} (customer: ${p.customerNumber}, key: ${p.variantId})`)
      .join("\n");
    await sendWhatsApp(
      from,
      `Samajh nahi aaya. Price bhejne ke liye ye format use karein:\n` +
        `PRICE <amount> — masalan: PRICE 2500\n` +
        `PRICE <product-key> <amount> — masalan: PRICE gemini-12 2500\n` +
        `Ya sirf amount: 2500\n\n` +
        (pendingList
          ? `Pending price requests:\n${pendingList}`
          : `Abhi koi pending price request nahi hai.`)
    );
    return;
  }

  let pending = null;
  if (parsed.key) {
    pending = findPendingByKey(parsed.key);
    if (!pending) {
      await sendWhatsApp(
        from,
        `Is key se koi pending price request nahi mili: ${parsed.key}\n` +
          `Latest pending request ke liye sirf amount bhejen, ya sahi key ke saath dobara bhejen.`
      );
      return;
    }
  } else {
    pending = latestPending();
    if (!pending) {
      await sendWhatsApp(
        from,
        `Abhi koi pending price request nahi hai, is liye price save nahi ki gayi.\n` +
          `Jab customer price poochhega, tab aap ko alert milega.`
      );
      return;
    }
  }

  await resolvePriceRequest(pending, parsed.amount);
}

// ---------- Texts ----------
// NOTE: Customer ko dikhaye jaane wale kisi bhi message mein
// price NAHI likhi jati, jab tak owner ne usi request ke liye
// price approve na ki ho. products.js mein prices hamesha null hain.
function menuText() {
  return (
    "Assalam-o-Alaikum! 👋 Digital Products mein welcome.\n\n" +
    "Menu:\n" +
    "1. Products Dekhen\n" +
    "2. Naya Order Karen\n" +
    "3. Booking / Reserve Karen (stock khatam ho to)\n" +
    "4. Aam Sawal (Delivery, Payment, Warranty)\n" +
    "5. Owner se Baat Karen\n\n" +
    "Number likh kar bhejen, masalan: 2"
  );
}

function productsText() {
  let lines = ["Hamare products:\n"];
  products.forEach((p, i) => {
    lines.push(`${i + 1}. ${p.name}`);
    p.variants.forEach((v) => lines.push(`   - ${v.label}`));
  });
  lines.push("\nPrice: Owner se confirm karke batayi jati hai — bot khud price nahi batata.");
  lines.push("Kisi product ki price jan'ni ho to us ka number likhein.");
  lines.push("Order karne ke liye '2' likhein, menu ke liye 'menu' likhein.");
  return lines.join("\n");
}

function variantsText(product) {
  let lines = [`${product.name} — duration select karein:\n`];
  product.variants.forEach((v, i) => {
    lines.push(`${i + 1}. ${v.label}`);
  });
  lines.push("\nNumber likhein, ya 'menu' likh kar wapas jayein.");
  lines.push("Price select karne ke baad owner se confirm karke batayi jayegi.");
  return lines.join("\n");
}

function faqText() {
  return (
    "Aam Sawal:\n\n" +
    "• Price: Price har waqt change hoti rehti hai, is liye bot khud price nahi batata. " +
    "Aap product batayein, bot owner se confirm karke price bhejega.\n" +
    "• Payment: Sirf Easypaisa par hai. Payment ke baad screenshot ya transaction ID bhejna zaroori hai.\n" +
    "• Delivery: Payment confirm hone ke baad account / subscription deliver kiya jata hai. " +
    "Exact delivery time owner confirm karega.\n" +
    "• Warranty / Support: Account mein masla ho to owner se rabta karein — " +
    "warranty aur support ki details owner batayega.\n\n" +
    "Price jan'ni ho to product ka naam likhein, menu ke liye 'menu' likhein, owner se baat ke liye '5' likhein."
  );
}

function paymentText(order) {
  const easypaisaLine =
    EASYPAISA_NUMBER && EASYPAISA_ACCOUNT_NAME
      ? `Easypaisa Number: ${EASYPAISA_NUMBER}\nAccount Name: ${EASYPAISA_ACCOUNT_NAME}`
      : "Easypaisa details: Owner aap ko payment details bhejega. (Easypaisa number .env mein add karna baqi hai.)";
  // Total sirf owner-approved price se — agar approve nahi hui to yahan
  // kabhi aana hi nahi chahiye, is liye placeholder price kabhi na dikhayein.
  const totalLine =
    order.price !== null && order.price !== undefined && order.price !== ""
      ? `Total: Rs. ${order.price}`
      : `Total: Owner-approved price`;
  return (
    `Order: ${order.productName} — ${order.variantLabel}\n` +
    `${totalLine}\n\n` +
    "Payment Easypaisa par bhejen:\n" +
    `${easypaisaLine}\n\n` +
    "Payment kar ke screenshot ya transaction ID yahan bhej den."
  );
}

function findProductByText(text) {
  const t = text.toLowerCase();
  if (t.includes("Muse")) return products.find((p) => p.id === "claude");
  if (t.includes("gemini")) return products.find((p) => p.id === "gemini");
  if (t.includes("chatgpt") || t.includes("chat gpt")) return products.find((p) => p.id === "chatgpt");
  if (t.includes("vpn") || t.includes("express")) return products.find((p) => p.id === "expressvpn");
  if (t.includes("capcut") || t.includes("cap cut")) return products.find((p) => p.id === "capcut");
  return null;
}

const HANDOVER_WORDS = ["agent", "insan", "owner", "human", "operator", "owner se baat"];
const PRICE_WORDS = ["price", "qeemat", "rate", "kitne ka", "kitne ki", "price kya"];

// ---------- Main message handler ----------
async function handleMessage(from, text, msgType, imageId) {
  // Owner ka reply — customer flow se pehle, alag se handle karein.
  if (isOwner(from)) {
    await handleOwnerMessage(from, text || "");
    return;
  }

  const session = getSession(from);
  const raw = (text || "").trim();
  const lower = raw.toLowerCase();

  // Payment proof as an image
  if (msgType === "image" && (session.step === "payment" || session.step === "proof")) {
    const order = session.order || {};
    await sendWhatsApp(
      from,
      "Payment proof mil gaya hai. Shukriya! Aap ka order confirm ho raha hai — account ki details jald yahi bheji jayengi."
    );
    await notifyOwner(
      `🧾 NEW ORDER — Payment proof received\n` +
        `Customer: ${session.name || from}\nNumber: ${from}\n` +
        `Product: ${order.productName || "-"} — ${order.variantLabel || "-"}\n` +
        `Total: ${order.price ? `Rs. ${order.price}` : "Owner-approved price"}\n` +
        `Payment: Easypaisa (screenshot, image id: ${imageId || "n/a"})\n` +
        `Please verify Easypaisa and deliver the account.`
    );
    session.step = "done";
    return;
  }

  // Human handover
  if (HANDOVER_WORDS.some((w) => lower.includes(w))) {
    session.step = "handover";
    await sendWhatsApp(
      from,
      "Theek hai, main owner ko alert bhej raha hoon. Owner jald aap se khud baat karega. Tab tak main ruk jata hoon."
    );
    await notifyOwner(`👤 Customer owner se baat karna chahta hai.\nNumber: ${from}\nMessage: ${raw}`);
    return;
  }

  // Cancel / back to menu — waiting_price mein bhi cancel chalega,
  // aur pending request cancel mark ho jayegi.
  if (["cancel", "radd", "menu", "wapas", "0"].includes(lower)) {
    if (session.pendingPriceId) {
      const p = pendingPriceRequests.find((x) => x.id === session.pendingPriceId);
      if (p && p.status === "pending") {
        p.status = "cancelled";
        await notifyOwner(
          `Price request cancel ho gayi\nCustomer: ${from}\nProduct: ${p.productName} — ${p.variantLabel}`
        );
      }
      session.pendingPriceId = null;
    }
    session.step = "menu";
    session.order = null;
    await sendWhatsApp(from, menuText());
    return;
  }

  // Price ka wait chal raha hai — customer ko price mat dikhao,
  // sirf wait ka message do. Owner ke reply ka intezar karein.
  if (session.step === "waiting_price") {
    await sendWhatsApp(
      from,
      "Price confirm kar raha hoon, thodi der wait karein. 🙏\n" +
        "Jaise hi owner price batayega, main aap ko yahin bhej dunga."
    );
    return;
  }

  // Price poochhi gayi (menu mein) — pehle product poochho, phir owner se.
  if (PRICE_WORDS.some((w) => lower.includes(w)) && session.step === "menu") {
    const product = findProductByText(raw);
    if (product) {
      session.flow = "browse";
      session.order = { productId: product.id, productName: product.name };
      if (product.variants.length === 1) {
        await requestPriceApproval(from, product, product.variants[0], "browse");
      } else {
        session.step = "browse_variant";
        await sendWhatsApp(from, variantsText(product));
      }
    } else {
      session.flow = "browse";
      session.step = "choose_product";
      await sendWhatsApp(
        from,
        "Price ke liye pehle product batayein (number likhein):\n" +
          products.map((p, i) => `${i + 1}. ${p.name}`).join("\n")
      );
    }
    return;
  }

  // FAQ keywords (menu se bahar bhi) — price ke ilawa wale.
  if (
    ["delivery", "warranty", "support", "masla", "payment", "easypaisa"].some((w) => lower.includes(w)) &&
    session.step === "menu"
  ) {
    await sendWhatsApp(from, faqText());
    return;
  }

  switch (session.step) {
    case "menu": {
      if (raw === "1") {
        session.step = "browse";
        session.flow = "browse";
        await sendWhatsApp(from, productsText());
      } else if (raw === "2") {
        session.step = "choose_product";
        session.flow = "order";
        await sendWhatsApp(
          from,
          "Kaunsa product chahiye? Number likhein:\n" +
            products.map((p, i) => `${i + 1}. ${p.name}`).join("\n")
        );
      } else if (raw === "3") {
        session.step = "booking_product";
        session.flow = "booking";
        await sendWhatsApp(
          from,
          "Booking / Reserve ke liye product select karein (number likhein):\n" +
            products.map((p, i) => `${i + 1}. ${p.name}`).join("\n")
        );
      } else if (raw === "4") {
        await sendWhatsApp(from, faqText());
      } else if (raw === "5") {
        session.step = "handover";
        await sendWhatsApp(
          from,
          "Theek hai, owner ko alert bhej diya hai. Owner jald aap se khud baat karega."
        );
        await notifyOwner(`👤 Customer owner se baat karna chahta hai.\nNumber: ${from}`);
      } else {
        const product = findProductByText(raw);
        if (product) {
          session.flow = "order";
          session.order = { productId: product.id, productName: product.name };
          if (product.variants.length === 1) {
            await requestPriceApproval(from, product, product.variants[0], "order");
          } else {
            session.step = "choose_variant";
            await sendWhatsApp(from, variantsText(product));
          }
        } else {
          // Pehla message ya samajh na ane wala message: welcome + menu
          session.step = "menu";
          await sendWhatsApp(from, menuText());
        }
      }
      break;
    }

    case "browse": {
      const idx = parseInt(raw, 10) - 1;
      const product = products[idx] || findProductByText(raw);
      if (raw === "2") {
        session.step = "choose_product";
        session.flow = "order";
        await sendWhatsApp(
          from,
          "Kaunsa product chahiye? Number likhein:\n" +
            products.map((p, i) => `${i + 1}. ${p.name}`).join("\n")
        );
      } else if (product) {
        session.flow = "browse";
        session.order = { productId: product.id, productName: product.name };
        if (product.variants.length === 1) {
          await requestPriceApproval(from, product, product.variants[0], "browse");
        } else {
          session.step = "browse_variant";
          await sendWhatsApp(from, variantsText(product));
        }
      } else {
        await sendWhatsApp(from, productsText());
      }
      break;
    }

    case "choose_product":
    case "booking_product": {
      const idx = parseInt(raw, 10) - 1;
      const product = products[idx] || findProductByText(raw);
      if (!product) {
        await sendWhatsApp(from, "Sahi number likhein (1 se " + products.length + " tak), ya 'menu' likhein.");
        break;
      }
      session.order = { productId: product.id, productName: product.name };
      session.flow = session.step === "booking_product" ? "booking" : session.flow || "order";
      if (product.variants.length === 1) {
        await requestPriceApproval(from, product, product.variants[0], session.flow);
        break;
      }
      session.step = session.step === "booking_product" ? "booking_variant" : "choose_variant";
      await sendWhatsApp(from, variantsText(product));
      break;
    }

    case "choose_variant":
    case "booking_variant":
    case "browse_variant": {
      const product = products.find((p) => p.id === session.order?.productId);
      if (!product) {
        session.step = "menu";
        await sendWhatsApp(from, menuText());
        break;
      }
      const idx = parseInt(raw, 10) - 1;
      const variant = product.variants[idx];
      if (!variant) {
        await sendWhatsApp(from, "Sahi number likhein, ya 'menu' likhein.\n\n" + variantsText(product));
        break;
      }
      // Price yahan NAHI dikhani — pehle owner se approve karwao.
      const flow = session.step === "booking_variant" ? "booking" : session.step === "browse_variant" ? "browse" : "order";
      await requestPriceApproval(from, product, variant, flow);
      break;
    }

    case "confirm_order": {
      if (raw === "1") {
        session.step = "ask_name";
        await sendWhatsApp(from, "Shukriya! Apna naam likh kar bhejen (jis naam par account deliver karna hai).");
      } else if (raw === "2") {
        session.step = "choose_product";
        session.flow = "order";
        session.order = null;
        await sendWhatsApp(
          from,
          "Kaunsa product chahiye? Number likhein:\n" +
            products.map((p, i) => `${i + 1}. ${p.name}`).join("\n")
        );
      } else {
        await sendWhatsApp(from, "Confirm karne ke liye '1' bhejen, change karne ke liye '2' bhejen.");
      }
      break;
    }

    case "ask_name":
    case "booking_name": {
      if (!raw) {
        await sendWhatsApp(from, "Apna naam likh kar bhejen.");
        break;
      }
      session.name = raw;
      if (session.step === "booking_name") {
        await notifyOwner(
          `📌 NEW BOOKING / RESERVE\nCustomer: ${raw}\nNumber: ${from}\n` +
            `Product: ${session.order.productName} — ${session.order.variantLabel}\n` +
            `Price: ${session.order.price ? `Rs. ${session.order.price}` : "Owner-approved price"}\n` +
            `Stock ate hi is customer ko pehle inform karein.`
        );
        await sendWhatsApp(
          from,
          `Shukriya, ${raw}! Aap ki booking note kar li gayi hai: ${session.order.productName} — ${session.order.variantLabel}. Stock ate hi aap ko inform kiya jayega.`
        );
        session.step = "done";
      } else {
        session.step = "payment";
        await sendWhatsApp(from, paymentText(session.order));
        session.step = "proof";
      }
      break;
    }

    case "payment":
    case "proof": {
      // Text mein transaction ID aayi
      if (raw) {
        await sendWhatsApp(
          from,
          "Payment proof mil gaya hai. Shukriya! Aap ka order confirm ho raha hai — account ki details jald yahi bheji jayengi."
        );
        await notifyOwner(
          `🧾 NEW ORDER — Payment proof received\n` +
            `Customer: ${session.name || from}\nNumber: ${from}\n` +
            `Product: ${session.order?.productName || "-"} — ${session.order?.variantLabel || "-"}\n` +
            `Total: ${session.order?.price ? `Rs. ${session.order.price}` : "Owner-approved price"}\n` +
            `Payment: Easypaisa — Transaction ID: ${raw}\n` +
            `Please verify Easypaisa and deliver the account.`
        );
        session.step = "done";
      } else {
        await sendWhatsApp(from, paymentText(session.order || {}));
      }
      break;
    }

    case "handover": {
      // Bot ruk gaya hai — owner khud reply karega. Customer "bot" likhe to bot wapas active.
      if (lower === "bot" || lower === "bot wapas") {
        session.step = "menu";
        await sendWhatsApp(from, menuText());
      }
      // Warna kuch na karein — owner chat sambhal raha hai.
      break;
    }

    case "done":
    default: {
      session.step = "menu";
      await sendWhatsApp(from, menuText());
      break;
    }
  }
}

// ---------- Forgot password (code-based reset, website ke liye) ----------
// Website ka forgot-password UI in endpoints ko call karta hai:
//   POST /api/reset-request  { email }                 -> 6-digit code Gmail par bhejta hai
//   POST /api/reset-verify   { email, code, newPassword } -> code check kar ke Firebase
//                                                              Auth user ka password badalta hai
// Reset code sirf memory mein rehta hai (single Render instance, koi database nahi).
// Secrets sirf env vars se aate hain — yahan kabhi hardcode nahi:
//   GMAIL_USER, GMAIL_APP_PASSWORD (Gmail SMTP, App Password)
//   FIREBASE_SERVICE_ACCOUNT (base64-encoded service-account JSON)
// Code kabhi log NAHI hota.

const crypto = require("crypto");
const RESET_CODE_TTL_MS = 10 * 60 * 1000; // 10 minute
const RESET_CODE_MAX_ATTEMPTS = 5; // ghalat code ki koshishen, phir code khatam
const RESET_REQUESTS_PER_HOUR = 3; // aik email par aik ghante mein zyada se zyada 3 code
const RESET_IP_WINDOW_MS = 15 * 60 * 1000; // IP rate limit window
const RESET_IP_MAX_REQUESTS = 20; // aik IP se 15 minute mein zyada se zyada 20 calls

// resetCodes: email -> { code, expiresAt, attempts }
// resetRequestLog: email -> [request timestamps, pichle ghante ke]
const resetCodes = new Map();
const resetRequestLog = new Map();
// resetIpLog: ip -> [request timestamps, pichle 15 minute ke]
const resetIpLog = new Map();

function normalizeResetEmail(email) {
  return String(email || "").trim().toLowerCase();
}
function isValidEmail(email) {
  return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}
function isValidResetCode(code) {
  return typeof code === "string" && /^\d{6}$/.test(code.trim());
}
// Purani/expired entries saaf karna (har request par halka sa cleanup).
function pruneResetStores(now) {
  for (const [email, entry] of resetCodes) {
    if (entry.expiresAt <= now) resetCodes.delete(email);
  }
  for (const [email, stamps] of resetRequestLog) {
    const fresh = stamps.filter((t) => now - t < 60 * 60 * 1000);
    if (fresh.length) resetRequestLog.set(email, fresh);
    else resetRequestLog.delete(email);
  }
  for (const [ip, stamps] of resetIpLog) {
    const fresh = stamps.filter((t) => now - t < RESET_IP_WINDOW_MS);
    if (fresh.length) resetIpLog.set(ip, fresh);
    else resetIpLog.delete(ip);
  }
}
function resetIpAllowed(req) {
  const now = Date.now();
  pruneResetStores(now);
  const ip = req.ip || req.socket?.remoteAddress || "unknown";
  const stamps = resetIpLog.get(ip) || [];
  if (stamps.length >= RESET_IP_MAX_REQUESTS) return false;
  stamps.push(now);
  resetIpLog.set(ip, stamps);
  return true;
}

// Gmail transporter — sirf tab banta hai jab GMAIL_USER + GMAIL_APP_PASSWORD dono hon.
let mailTransporter = null;
function getMailer() {
  if (mailTransporter) return mailTransporter;
  const user = process.env.GMAIL_USER || "";
  const pass = process.env.GMAIL_APP_PASSWORD || "";
  if (!user || !pass) return null;
  const nodemailer = require("nodemailer");
  mailTransporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
  });
  return mailTransporter;
}

// Firebase Admin — sirf tab init hota hai jab FIREBASE_SERVICE_ACCOUNT (base64) ho.
let adminAuth = null;
let adminInitTried = false;
function getAdminAuth() {
  if (adminAuth) return adminAuth;
  if (adminInitTried) return null;
  adminInitTried = true;
  const saValue = process.env.FIREBASE_SERVICE_ACCOUNT || "";
  if (!saValue) return null;
  try {
    const admin = require("firebase-admin");
    let serviceAccount;
    try {
      serviceAccount = JSON.parse(Buffer.from(saValue, "base64").toString("utf8"));
    } catch (e) {
      serviceAccount = JSON.parse(saValue);
    }
    if (admin.apps.length === 0) {
      admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    }
    adminAuth = admin.auth();
    return adminAuth;
  } catch (err) {
    console.error("Firebase Admin init failed:", err.message);
    return null;
  }
}

function resetError(res, status, message) {
  return res.status(status).json({ ok: false, error: message });
}

// POST /api/reset-request — { email } -> 6-digit code Gmail par bhejo.
// Account exist karta hai ya nahi, ye kabhi reveal nahi hota: har valid
// email par hamesha "code sent" jaisa response aata hai (agar email configured ho).
app.post("/api/reset-request", async (req, res) => {
  if (!resetIpAllowed(req)) {
    return resetError(res, 429, "Too many requests. Please try again later.");
  }
  const email = normalizeResetEmail(req.body?.email);
  if (!isValidEmail(email)) {
    return resetError(res, 400, "Please enter a valid email address.");
  }
  const mailer = getMailer();
  if (!mailer) {
    return resetError(res, 503, "Password reset email is not configured yet. Please contact support.");
  }

  const now = Date.now();
  const stamps = resetRequestLog.get(email) || [];
  const recent = stamps.filter((t) => now - t < 60 * 60 * 1000);
  if (recent.length >= RESET_REQUESTS_PER_HOUR) {
    return resetError(res, 429, "Too many reset requests for this email. Please try again in an hour.");
  }

  const code = String(crypto.randomInt(100000, 1000000)); // 6 digits, kabhi log nahi karna
  resetCodes.set(email, { code, expiresAt: now + RESET_CODE_TTL_MS, attempts: 0 });
  recent.push(now);
  resetRequestLog.set(email, recent);

  try {
    await mailer.sendMail({
      from: process.env.GMAIL_USER,
      to: email,
      subject: "PremiVault — Password Reset Code",
      text:
        `Assalam-o-Alaikum,\n\n` +
        `Aap ne PremiVault account ka password reset karne ki request ki hai.\n\n` +
        `Aap ka reset code: ${code}\n\n` +
        `Ye code 10 minute ke liye valid hai. Kisi ko bhi ye code share na karein.\n` +
        `Agar aap ne ye request nahi ki thi, to is email ko ignore kar dein.\n\n` +
        `— PremiVault`,
    });
    console.log(`Reset code email sent to ${email}`);
    return res.json({ ok: true, message: "Reset code sent to your email. It is valid for 10 minutes." });
  } catch (err) {
    console.error("Reset code email failed:", err.message);
    resetCodes.delete(email);
    return resetError(res, 500, "Could not send the reset email. Please try again later.");
  }
});

// POST /api/reset-verify — { email, code, newPassword } -> code check kar ke password badlo.
app.post("/api/reset-verify", async (req, res) => {
  if (!resetIpAllowed(req)) {
    return resetError(res, 429, "Too many requests. Please try again later.");
  }
  const email = normalizeResetEmail(req.body?.email);
  const code = String(req.body?.code || "").trim();
  const newPassword = String(req.body?.newPassword || "");
  if (!isValidEmail(email)) {
    return resetError(res, 400, "Please enter a valid email address.");
  }
  if (!isValidResetCode(code)) {
    return resetError(res, 400, "Please enter the 6-digit code sent to your email.");
  }
  if (newPassword.length < 6) {
    return resetError(res, 400, "New password must be at least 6 characters.");
  }

  // Pehle config check — code tab hi consume ho jab reset asal mein possible ho.
  const auth = getAdminAuth();
  if (!auth) {
    return resetError(res, 503, "Password reset is not configured yet. Please contact support.");
  }

  const entry = resetCodes.get(email);
  // Generic error: code ghalat ho, expired ho, ya account na ho — sab par ek jaisa
  // message, taake koi ye na jaan sake ke account exist karta hai ya nahi.
  const genericError = "Invalid or expired code. Please request a new code.";
  if (!entry || entry.expiresAt <= Date.now()) {
    if (entry) resetCodes.delete(email);
    return resetError(res, 400, genericError);
  }
  if (entry.attempts >= RESET_CODE_MAX_ATTEMPTS) {
    resetCodes.delete(email);
    return resetError(res, 400, genericError);
  }
  if (entry.code !== code) {
    entry.attempts += 1;
    if (entry.attempts >= RESET_CODE_MAX_ATTEMPTS) resetCodes.delete(email);
    return resetError(res, 400, genericError);
  }

  // Code sahi hai — ab password badlo, phir code khatam.
  try {
    const user = await auth.getUserByEmail(email);
    await auth.updateUser(user.uid, { password: newPassword });
    resetCodes.delete(email);
    console.log(`Password reset successful for ${email}`);
    return res.json({ ok: true, message: "Password updated successfully. You can now log in with your new password." });
  } catch (err) {
    // auth/user-not-found bhi generic error — account existence leak nahi karni.
    if (err.code === "auth/user-not-found") {
      resetCodes.delete(email);
      return resetError(res, 400, genericError);
    }
    console.error("Password reset failed:", err.message);
    return resetError(res, 500, "Could not reset the password. Please try again later.");
  }
});

// ---------- Webhook verification (Meta) ----------
// GET /webhook?hub.mode=subscribe&hub.verify_token=...&hub.challenge=...
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && token === VERIFY_TOKEN && VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

// ---------- Webhook receiver ----------
app.post("/webhook", async (req, res) => {
  res.sendStatus(200); // Meta ko foran 200 dein, processing baad mein
  console.log("WEBHOOK POST received:", JSON.stringify(req.body).slice(0, 800));
  try {
    const entries = req.body.entry || [];
    let messageCount = 0;
    for (const entry of entries) {
      for (const change of entry.changes || []) {
        const value = change.value || {};
        for (const msg of value.messages || []) {
          messageCount++;
          console.log(`Incoming message #${messageCount}: from=${msg.from} type=${msg.type}`);
          const from = msg.from;
          if (msg.type === "text") {
            await handleMessage(from, msg.text?.body || "", "text");
          } else if (msg.type === "image") {
            await handleMessage(from, msg.image?.caption || "", "image", msg.image?.id);
          } else {
            await sendWhatsApp(from, "Ye message type support nahi hai. Text likh kar bhejen ya 'menu' likhein.");
          }
        }
      }
    }
    if (messageCount === 0) console.log("WEBHOOK POST: no messages in payload (status update ya aur event ho sakta hai)");
  } catch (err) {
    console.error("Webhook error:", err);
  }
});

app.get("/", (req, res) => res.send("WhatsApp bot server chal raha hai. Webhook: /webhook"));

if (require.main === module) {
  app.listen(PORT, () => console.log(`Bot server listening on port ${PORT} — webhook: /webhook`));
}

module.exports = app;
module.exports.handleMessage = handleMessage;
module.exports._test = {
  getSession,
  sessions,
  pendingPriceRequests,
  parseOwnerPriceReply,
  parseAmount,
  isOwner,
  findPendingByKey,
  latestPending,
};
