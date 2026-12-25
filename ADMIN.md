# Admin guide

| Where | Address | "Save" does this |
|---|---|---|
| Your computer | `npm start`, then http://localhost:8080/admin/ | Writes to the project folder. Commit and push to go live. |
| Live site | https://avnsbabu.github.io/cornercrumbbakery/admin/ | Commits to GitHub. The site updates in a minute or two. |

After publishing from the live admin, run `git pull` before working on your computer.

## Who can change the site
Anyone can open the admin page, but it only holds information that is already public. Publishing needs a
GitHub access token that can write to this repository. Create one at
https://github.com/settings/personal-access-tokens/new:

1. Repository access: **Only select repositories**, then this repository.
2. Permissions: **Contents: Read and write**. Nothing else.
3. Set an expiry date, generate it, and paste it into **Publish** in the admin.

The token stays in that browser tab and is forgotten when the tab closes. Treat it like a password.
If it leaks, delete it on the same GitHub page.

## Orders
Customers text or call in their order. Paste the text into **Orders** to track it. The list lives only in
that browser on that device, because the repository is public. Export a CSV regularly as a backup.

## Google Analytics
1. In Google Analytics, create a GA4 property with a web data stream and copy the `G-…` Measurement ID.
2. Admin, **Google Analytics**: paste it, turn on tracking, publish.
3. In Google Analytics, mark `generate_lead` as a key event to count orders started.

Tracking is off in previews. Add your own events in any script:

```js
CC.analytics.track("newsletter_click", { location: "footer" });
```

To feed another tool (Meta Pixel, Tag Manager), listen for the same events:

```js
document.addEventListener("cc:track", (e) => console.log(e.detail.name, e.detail.params));
```

Never put names, phone numbers or order notes in an event.

## Card payments
See `STRIPE.md`.

## Code map
| File | Purpose |
|---|---|
| `data/site.json` | All editable content |
| `js/content.js` | Loads content, shared helpers, preview |
| `js/analytics.js`, `js/banners.js`, `js/cart.js`, `js/order-form.js` | Shared features |
| `js/main.js`, `js/shop.js` | Home page and shop page |
| `js/payments.js`, `js/order-complete.js`, `stripe/worker.js` | Card payments |
| `admin/admin.js` | Admin screens |
| `admin/publish.js` | Saving to disk or GitHub |
| `admin/orders.js` | Order book |

## Needs a server later
Orders arriving in the admin automatically, email confirmations and live stock
counts all need a backend or a hosted service such as Square, Stripe or Shopify.
