// ============================================================
// products.js — Product catalog (prices HAMESHA null)
// ============================================================
// PRICE RULE (critical — kabhi na toren):
// Bot kabhi bhi khud price NAHI dikhata. Is liye is file mein
// prices HAMESHA `null` rehti hain — yahan kabhi koi price
// NAHI likhni. Jab customer price poochhega, bot owner
// (Nobi) ko WhatsApp alert bhejega, owner usi waqt jo price
// reply karega (masalan "PRICE 2500"), bot customer ko sirf
// wahi price dikhayega. Owner ki di hui price sirf us order
// ke liye memory mein rehti hai, yahan save NAHI hoti.
//
// Naya product add karna ho to SIRF is file mein change karein:
//  1. Neeche `products` list mein ek naya block add karein,
//     jaisa baaki products likhe hain.
//  2. Har variant ke liye alag `id` dein, masalan "new-1".
//  3. Price hamesha null rakhein: price: null
//
// IMPORTANT: Is file mein koi real price, Easypaisa number ya
// account name NAHI likha. Easypaisa details .env file mein
// hongi, yahan nahi.
// ============================================================

const products = [
  {
    id: "claude",
    name: "Muse AI Account",
    variants: [
      { id: "claude-1b", label: "1 Billion Tokens", price: null },
      { id: "claude-5b", label: "5 Billion Tokens", price: null },
    ],
  },
  {
    id: "gemini",
    name: "Gemini Pro Subscription",
    variants: [
      { id: "gemini-18", label: "18 Months", price: null },
      { id: "gemini-12", label: "12 Months", price: null },
      { id: "gemini-6", label: "6 Months", price: null },
    ],
  },
  {
    id: "chatgpt",
    name: "ChatGPT Plus Account",
    variants: [
      { id: "chatgpt-plus", label: "Standard Account", price: null },
    ],
  },
  {
    id: "expressvpn",
    name: "ExpressVPN Premium",
    variants: [
      { id: "expressvpn-1y", label: "1 Year", price: null },
      { id: "expressvpn-2y", label: "2 Years", price: null },
    ],
  },
  {
    id: "capcut",
    name: "CapCut Subscription",
    variants: [
      { id: "capcut-7d", label: "7 Days", price: null },
      { id: "capcut-1m", label: "1 Month", price: null },
      { id: "capcut-2m", label: "2 Months", price: null },
    ],
  },
];

// Sirf owner-approved price dikhane ke liye helper.
// Price null ho to khaali string deta hai — kabhi koi price
// invent karke ya placeholder price dikha kar customer ko
// gumrah nahi karta. Customer ko price sirf owner ke reply
// ke baad, server.js mein, dikhayi jati hai.
function formatPrice(price) {
  if (price === null || price === undefined || price === "") {
    return "";
  }
  return `Rs. ${price}`;
}

function findVariant(variantId) {
  for (const product of products) {
    for (const variant of product.variants) {
      if (variant.id === variantId) return { product, variant };
    }
  }
  return null;
}

module.exports = { products, formatPrice, findVariant };
