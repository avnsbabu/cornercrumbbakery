# Card payments with Stripe

The customer pays on Stripe's own page, so card numbers never touch this website. A small payment
server (`stripe/worker.js`, run by Cloudflare) holds your secret key and sets the price from the
published menu.

**Never** put a Stripe secret key (`sk_…` or `rk_…`) in the admin, the website files or GitHub.
If one ever leaks, replace it at once in Stripe under Developers, API keys.

## 1. Try it on your computer with fake money
1. Create an account at https://dashboard.stripe.com and copy the **test** secret key (`sk_test_…`).
2. Copy `.env.example` to `.env` and paste the key in. Git ignores `.env`.
3. Run `npm start` and open http://localhost:8080/admin/.
4. In **Products & prices**, set some prices. In **Shop settings**, press **Test connection**, tick
   **Take card payments**, and save.
5. Order something in the shop. Pay with card `4242 4242 4242 4242`, any future date, any CVC.
6. Find the payment in the Stripe dashboard, in test mode.

The local server refuses live keys.

## 2. Set up the payment server
Create a free account at https://dash.cloudflare.com, then in a terminal:

```bash
cd stripe
npx wrangler login
npx wrangler deploy                        # prints your https://….workers.dev address
npx wrangler secret put STRIPE_SECRET_KEY  # paste the key when asked
```

Start with the test key here too. In the live admin, **Shop settings**, enter the address (no slash at
the end), press **Test connection**, tick **Take card payments**, and publish. Place a test order on the live site.
Do this before announcing the shop: in test mode, orders look paid but no money moves.

## 3. Go live
1. Finish Stripe's business verification and add your bank account.
2. In Stripe **live** mode, create a **restricted key** with only **Checkout Sessions: Write**.
3. Run `npx wrangler secret put STRIPE_SECRET_KEY` again and paste the live key.
4. In the admin, **Test connection** should now say LIVE. Buy one cheap item with a real card, then refund it in Stripe.

## Day to day
- **Paid orders are in Stripe, under Payments**: order number, items, pickup time, name, phone and notes.
  Turn on email for successful payments in your Stripe profile's notification settings, or you won't be told.
- Turn on customer receipts in Stripe under Settings, Customer emails.
- Refunds are made in Stripe.
- Customers pay before you confirm. If you can't make an order in time, call and refund it.
- A cart with any unpriced item can only be texted or called in.
- The sales tax setting in the admin is charged on card orders too. Ask your accountant which items are taxable.
- If the website address changes, update `SITE_URL` in `stripe/wrangler.toml` and deploy again.
