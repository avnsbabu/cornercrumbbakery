# Changes

## v2.1.2 (2026-12-25): Cart panel fix

- Fixed: "Review My Order" was cut off at the bottom of the cart. It now stays fully visible there.
- The cart scrolls separately from the page and shows a scrollbar when there is more to see.
- The shop's back-to-top button moved to the left so it can't cover the cart.

## v2.1.1 (2026-12-25): Phone number fix

- Fixed: a phone number typed with the US country code lost its last digit (`18189170671` was saved as
  `1818917067`). It now becomes `(818) 917-0671` in the cart, the Custom Orders form and card payments.
- Extra digits are no longer cut off silently. Numbers that aren't valid US numbers show an error.

## v2.1.0 (2026-12-25): Card payments with Stripe

- Pay by card from the cart, on Stripe's hosted checkout page. Texting or calling in an order still works.
- `stripe/worker.js`: payment server for Cloudflare Workers. It reads prices, tax and pickup rules from the
  published site and refuses orders that don't match.
- `order-complete.html` confirms the payment with Stripe before thanking the customer.
- Admin, Shop settings: turn card payments on, set the payment server address, test the connection.
- Google Analytics: `add_payment_info` and `purchase` events.
- `npm start` runs the same payment code with a Stripe test key from `.env`.
- 37 tests (7 new, using a stand-in for Stripe).
- Off by default. Setup steps are in `STRIPE.md`.

## v2.0.0 (2026-12-25): Admin, shop, marketing and analytics

### Added
- **Admin** at `/admin/`: products and prices, orders, shop settings, banners, images and gallery,
  home page text, baking concepts, business details and hours, Google Analytics, publishing.
  Edits are a private draft with a preview until published. See `ADMIN.md`.
- **Shop** (`shop.html`): products by category, sizes, cart, pickup checkout. The order is sent by
  text or phone call. No online payment.
- **Marketing**: scrolling announcement bar and rotating photo banners, with optional start and end
  dates, page placement and pause buttons.
- **Google Analytics 4**, off until a Measurement ID is entered. Tracks shop, order, call and
  banner events. No customer details are sent.
- `tools/dev-server.mjs`: `npm start` now also lets the admin save to the project folder.

### Changed
- All editable content moved from `index.html` to `data/site.json`; pages render from it.
- Scripts split into `content`, `analytics`, `banners`, `cart`, `order-form`, `main` and `shop`.
- The deploy workflow also publishes `shop.html`, `admin/` and `data/`.
- `npm test` starts its own server on a temporary copy and runs two halves at the same time (30 tests).

### Before going live
- **Prices are blank** ("Price on request") until set in the admin.
- Sizes (Each, Dozen, 9-inch tart...) and the two starter banners are sample content to review.

## v1.2.0 (2026-12-22): GitHub Pages deployment

- Live at **https://avnsbabu.github.io/cornercrumbbakery/**, served from the `gh-pages` branch.
- New workflow `.github/workflows/deploy-pages.yml`: on every push to `main` it copies only the
  public site files (`index.html`, `css/`, `js/`, `assets/`, `IMAGE-CREDITS.md`) to `gh-pages`.
  Tests and tooling are not published.
- `.nojekyll` is added so GitHub serves the files as they are.

## v1.1.1 (2026-12-22): Open every day

- Hours now read **Open every day, 9:00 AM to 8:00 PM CST** in the Visit section, the order form
  hint and the footer.
- Added `"openingHours": "Mo-Su 09:00-20:00"` to the schema.org JSON-LD for search engines.
- Pickups can be booked on any day, so there are no blocked weekdays.

## v1.1.0 (2026-12-22): Business hours & call-ahead policy

### Added
- **Business hours: 9:00 AM to 8:00 PM CST**, shown in the Visit section (with a live
  **"Open now / Closed now"** badge based on Central Time) and in the footer.
- **Call-ahead policy: 4 to 48 hours' notice, depending on order quantity**, shown in:
  - the Visit section (new "Order Ahead" row),
  - the Custom Orders intro, as two cards: *Small orders: 4 hrs* and *Large & custom: up to 48 hrs*,
  - the Our Treats intro and the footer.
- **Pickup time field (CST)** in the order form: 30-minute slots from 9:00 AM to 8:00 PM.

### Changed
- The order form's notice rule changed from a fixed **72 hours** to the new policy:
  - pickups must be within business hours (9 AM to 8 PM CST),
  - pickups must be at least **4 hours** from now (Central Time, whatever the visitor's own time zone),
  - if 4 hours from now is after closing, the earliest pickup date moves to tomorrow,
  - the form and the order summary note that large or custom orders may need up to 48 hours,
    which is confirmed by phone.
- The order summary and SMS text now include the pickup time, e.g. "Friday, December 25 at 8:00 PM CST".
- Servings moved next to the treat field; date and time now share a row.

### Testing
- **17/17 passing** (was 14). New tests freeze the browser clock at fixed Central times to check:
  hours and policy text; the 9:00 AM–8:00 PM slots; at 1:00 PM a 3:00 PM pickup is rejected and
  5:00 PM is accepted; at 5:00 PM the earliest date rolls to tomorrow; and the Open/Closed badge.

## v1.0.0 (2026-12-22): Initial website

### Summary
First release of the Corner Crumb Bakery website: a static, responsive, single-page confectionery
site for the bakery at **1120 Faith Ln, Anna, TX** (contact **Sai Akunuru**, **(818) 675-6640**).

### Design
- **Palette taken from the logo:** cream paper `#f7efe6` / `#fbf1e7`, charcoal storefront `#3f403d`,
  sage awning `#7f9474`, golden crust `#c58f55`.
- **Typography:** *Cormorant Garamond* (elegant serif, echoing the "corner" wordmark) and
  *Jost* (light, spaced sans, echoing "c r u m b").
- Arched hero card (inspired by the storefront window) holding the logo; heart dividers and
  rounded, soft-shadow cards that match the logo's hand-drawn feel.

### Sections
1. **Header:** sticky, blurred, with an active-section underline and a mobile hamburger menu.
2. **Hero:** full-screen bakery photo with parallax, the logo and calls to action.
3. **Values strip:** Baked Fresh Daily · Made With Love · Simple Ingredients · Neighborhood Shop.
4. **Our Treats:** 12 product cards (Cupcakes, Celebration Cakes, Pastries & Croissants, Cookies,
   Biscuits & Shortbread, Brownies & Bars, Pies, Tarts, Macarons, Donuts, Cake Slices &
   Cheesecake, Molten Lava Cakes) with category filters.
5. **The Craft Behind Every Crumb (baking concepts):** an accessible tabbed explainer of the core
   technique behind each dessert:
   Cupcake → creaming method · Pastry → lamination · Cake → structure vs. tenderness ·
   Biscuit → cold fat & minimal gluten · Brownie → fudgy vs. cakey ratios ·
   Cookie → sugar & dough hydration · Pie → flaky crust · Tart → blind baking ·
   Macaron → macaronage. Each has four steps.
6. **Our Story:** Est. 2020, signed by Sai Akunuru.
7. **Gallery:** mosaic grid with a keyboard-accessible lightbox.
8. **Custom Orders form:** validation (name, 10-digit phone, treat, pickup date with a 72-hour
   minimum), automatic phone formatting, and a generated order summary with
   **"Text My Order"** (an SMS link to (818) 675-6640) and **"Call"** buttons. There is no backend;
   nothing is stored or charged online.
9. **Visit / Contact:** address (links to Google Maps), contact name, phone (tap to call),
   directions button and an embedded Google Map.
10. **Footer:** logo, tagline and photo license credit.

### Accessibility & quality
- Semantic landmarks, skip link, alt text on every image, WAI-ARIA tabs (arrow/Home/End keys),
  `aria-pressed` filters, focus styles, focus is returned when the lightbox closes, and
  `prefers-reduced-motion` support.
- User input in the order summary is rendered with `textContent` (no HTML injection).
- SEO: meta description, Open Graph tags and `schema.org/Bakery` JSON-LD.
- No framework or build step: plain HTML, CSS and JS.

### Images
- 22 photos from Unsplash (Unsplash License: free for commercial use), stored locally.
  Full list in `IMAGE-CREDITS.md`. Each photo was checked by eye for third-party branding.
  Two initial picks were replaced because they showed other bakeries' names and labels.
- Logo optimized (1.4 MB PNG → 27 KB WebP) and a storefront favicon cropped from it.

### Testing
- `tests/site.test.mjs`: headless Chrome end-to-end suite (puppeteer-core), **14/14 passing**:
  business details, tel links, all dessert categories present, no broken images, alt text,
  anchor integrity, filters, tabs (click + keyboard), lightbox, form validation, the 72-hour rule,
  summary/SMS link with HTML-escaping, mobile nav, no horizontal overflow at 390px, and
  no console errors or failed requests.
- Screenshots are written to `tests/screenshots/` (git-ignored).

### Files
```
index.html            css/styles.css        js/main.js
assets/images/*       tests/site.test.mjs   package.json
changes.md            IMAGE-CREDITS.md      .gitignore
```

### Run locally
```bash
npm install     # only needed for tests (puppeteer-core)
npm start       # serves http://127.0.0.1:8080/
npm test        # in a second terminal, while the server is running
```

### Placeholder content to review before going live
- Story copy, product descriptions and policies (72-hour notice, weekend-only donuts) are
  sample copy. Edit them to match the real shop.
  (Hours and the 72-hour rule were replaced in v1.1.0.)
- No prices are listed.
