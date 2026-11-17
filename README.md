# WhatsApp Bot — Nobi's Digital Products

Software / accounts ki sale ke liye WhatsApp bot. Meta WhatsApp Cloud API use karta hai — koi unofficial WhatsApp automation nahi.

Products: Muse AI, Gemini Pro, ChatGPT Plus, ExpressVPN Premium, CapCut
Payment: **Easypaisa only**
Prices: **Bot khud kabhi price nahi batata** — har price owner (Nobi) se usi waqt confirm karke dikhayi jati hai. `products.js` mein prices hamesha `null` rehti hain.

> ⚠️ **Ye code alone live NAHI hai.** Bot ko live karne ke liye Meta Business / WhatsApp Cloud API setup, bot ke liye alag number, aur hosting chahiye. Wo steps neeche hain. Jab tak wo na ho, bot customers ko reply nahi dega.

## Bot ka flow kya hai?

1. Customer "Hi" bhejta hai → Welcome + numbered menu (1–5)
2. Product select karta hai → phir variant / duration (masalan Gemini Pro → 12 Months)
3. **Price approval (naya rule):** Bot customer ko price NAHI batata. Pehle owner ko WhatsApp alert bhejta hai, owner jo price reply karta hai, bot customer ko sirf wahi price bhejta hai (neeche "Price approval flow" dekhein)
4. Order confirm karta hai → apna naam bhejta hai
5. Bot Easypaisa payment instructions bhejta hai (owner-approved price ke saath)
6. Customer payment screenshot ya transaction ID bhejta hai
7. Bot order confirm karta hai aur owner ko WhatsApp par order alert bhejta hai (product, naam, number, payment proof)
8. Owner Easypaisa verify kar ke account deliver karta hai

Extra features:
- **Booking / Reserve:** Stock khatam ho to customer booking kar sakta hai, owner ko alert milta hai.
- **FAQ:** Price, delivery, payment (Easypaisa), warranty/support ke sawalon ke jawab.
- **Owner se baat:** Customer "agent", "insan" ya "owner" likhe to bot ruk jata hai aur owner ko alert milta hai. "bot" likhne par bot wapas active ho jata hai.
- **Cancel:** Kisi bhi step par "cancel" ya "menu" likh kar menu par wapas ja sakte hain.

## Price approval flow (Naya rule — bot khud price kabhi nahi batata)

**Ye sab se ahem rule hai: Bot kabhi bhi khud price NAHI dikhata.**

Prices `products.js` mein hamesha `null` rehti hain. Price wahan add NAHI karni — price har dafa owner se usi waqt poochhi jati hai.

### Customer ko kya nazar aata hai?

1. Customer product select karta hai, ya "Gemini Pro ki price kya hai?" poochhta hai.
2. Bot jawab deta hai (Roman Urdu):
   > "Price confirm kar raha hoon, thodi der wait karein. 🙏
   > Product: Gemini Pro Subscription — 12 Months
   > Jaise hi owner price batayega, main aap ko yahin bhej dunga."
3. Customer wait karta hai — bot is doran koi price invent, guess, ya purani price NAHI dikhata. Customer "cancel" likh kar wapas ja sakta hai.
4. Jaise hi owner reply karta hai, bot customer ko bhejta hai:
   > "Price mil gayi hai ✅
   > Gemini Pro Subscription — 12 Months
   > Price: Rs. 2500
   > Confirm karne ke liye '1' bhejen..."
5. Phir order normal flow se aage badhta hai — naam, Easypaisa payment, screenshot / transaction ID, delivery.

### Owner (Nobi) ko kya karna hai?

Jab customer price poochhega, aap ko WhatsApp par ye alert milega:

> 💰 PRICE APPROVAL CHAHIYE
> Customer: 92300XXXXXXX
> Product: Gemini Pro Subscription
> Variant / Duration: 12 Months
> Product key: gemini-12
>
> Is ko kya price show karni hai? Reply karein...

Aap usi chat mein in mein se koi ek tareeqa use karein:

| Format | Misaal | Matlab |
|---|---|---|
| `PRICE <amount>` | `PRICE 2500` | Latest pending request ki price 2500 |
| `PRICE <product-key> <amount>` | `PRICE gemini-12 2500` | Us product ki price 2500 |
| Sirf amount | `2500` | Latest pending request ki price 2500 |

**Example (poora):**
- Customer: "Gemini Pro 12 months ki price?"
- Owner ko alert aata hai, owner reply karta hai: `PRICE 2500`
- Customer ko milta hai: "Gemini Pro Subscription — 12 Months, Price: Rs. 2500"

Notes:
- Amount mein sirf number likhein — `Rs.`, comma ya `PKR` likhna bhi chalega, bot aakhri number ko amount samjhega.
- Agar ek waqt mein kai pending requests hon, to key wala format use karein (masalan `PRICE gemini-12 2500`), warna latest request ki price set ho jayegi.
- Owner ki di hui price sirf usi customer / usi order ke liye hoti hai — agli dafa customer poochhega to bot dobara aap se poochhega. Is liye prices change hone ka koi masla nahi.
- Agar aap ghalat format mein reply karein, bot aap ko sahi format aur pending requests ki list bhej dega.

## Naya product kaise add karein? (Sirf 1 file)

**Sirf `products.js` badlein — aur kuch nahi. Price wahan kabhi NAHI likhni.**

1. `products.js` kholein.
2. Naya product add karna ho to `products` list mein ek naya block add karein, jaisa baaki likhe hain. Har variant ko alag `id` dein, aur price hamesha `null` rakhein:
   ```js
   { id: "new-1", label: "1 Month", price: null },
   ```
3. File save karein aur server restart karein (`npm start`).

Naya product menu mein khud aa jayega, aur us ki price bhi owner-approval flow se hi milegi.

## Local par kaise chalaye? (Test ke liye)

```bash
cd whatsapp-bot
npm install
cp .env.example .env
# .env mein apni values bhar dein (neeche dekhein)
npm start
```

Server `http://localhost:3000` par chalega. Health check: browser mein `http://localhost:3000` kholein.

## Live karne ke liye kya chahiye? (Step by step)

### Step 1 — Meta Business account
1. Meta Business (business.facebook.com) par account banayein.
2. Meta for Developers (developers.facebook.com) par app banayein aur **WhatsApp** product add karein.

### Step 2 — WhatsApp Cloud API aur alag number
1. WhatsApp Cloud API mein bot ke liye **alag number** add karein. Ye number aap ke personal WhatsApp number se alag hona chahiye.
2. Wahan se ye 3 cheezein milein gi:
   - `WHATSAPP_TOKEN` — temporary token (test ke liye) ya permanent token (live ke liye)
   - `PHONE_NUMBER_ID`
   - Apna `VERIFY_TOKEN` khud banayein (koi secret word, masalan `nobi-bot-123`)

### Step 3 — .env bhar dein
`.env.example` ko copy kar ke `.env` banayein aur values bhar dein:
- `WHATSAPP_TOKEN`, `PHONE_NUMBER_ID`, `VERIFY_TOKEN`
- `OWNER_NUMBER` — jis number par order alerts aayenge (country code ke saath, masalan `92XXXXXXXXXX`)
- `EASYPAISA_NUMBER`, `EASYPAISA_ACCOUNT_NAME` — customer ko payment ke liye yehi dikhaya jayega

⚠️ `.env` ko kisi ko na bhejen aur GitHub par upload na karein.

### Step 4 — Hosting
Bot ko 24 ghante chalana hai, is liye is code ko kisi hosting par deploy karein (masalan Render, Railway, ya VPS). Hosting se aap ko ek public URL milega, masalan `https://aap-ka-bot.onrender.com`.

### Step 5 — Webhook Meta mein lagayein
Meta WhatsApp settings mein webhook URL lagayein:
- Callback URL: `https://aap-ka-bot.onrender.com/webhook`
- Verify Token: wohi jo `.env` mein `VERIFY_TOKEN` mein likha hai
- Phir "Verify and Save" karein, aur `messages` field ko subscribe karein.

### Step 6 — Test order
Apne phone se bot ke number par "Hi" bhejen, ek test order karein, aur check karein ke owner ko alert aata hai ya nahi. Test pass ho to customers ke liye open kar dein.

## Files

| File | Kaam |
|---|---|
| `server.js` | Express server, webhook verify + receive, message send, order flow, price-approval flow, session state (memory mein) |
| `products.js` | Product catalog — prices hamesha `null` hain, price kabhi yahan nahi likhni |
| `package.json` | Dependencies: express, dotenv |
| `.env.example` | Env variables ki example — real values `.env` mein |
| `README.md` | Ye file — setup aur price add karne ka tareeqa |

## Note

- Koi database nahi hai — session state sirf memory mein hai. Server restart hone par chalti hui chats reset ho jayengi.
- Koi real price, Easypaisa number, account name ya token is code mein nahi likha — sab `.env` mein placeholder hain, aur prices `products.js` mein hamesha `null` hain. Owner ki di hui price sirf memory mein, usi order ke liye rehti hai.
- Delivery time aur warranty ki exact details owner ki policy ke mutabiq hain — bot exact time invent nahi karta, owner confirm karega.
