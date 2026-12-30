# truebite (working name: Zomato-Lite)

Honest, recent restaurant reviews in Ludhiana so you can decide whether to order on Zomato.
Static frontend in `public/`, one Node serverless function in `api/`, Neon Postgres.

## Deploy (already connected to GitHub → Vercel)

1. Vercel project `zomato-lite` (repo `TejusSreepad/Zomato-Lite`, app brand **truebite**, framework preset **Other**) builds automatically from `main`.
2. Environment variables on Vercel:
   - `DATABASE_URL` — Neon connection string (required)
   - `MODERATOR_PHONES` — comma-separated 10-digit mobiles allowed at `/#mod` (recommended)
   - `OTP_SECRET` — optional stable secret for OTP hashes
   - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` — required for real OTP SMS
3. Run `schema.sql` once in the Neon SQL editor (idempotent).

Never commit `.env`.

## What's implemented

- **Search**: by name, area, cuisine or dish tags with typo tolerance.
- **Scores**: recency- and verification-weighted headline score; "Not enough ratings" below 5 reviews; "No reviews yet. Be the first" for empty places.
- **Reviews**: 1–5 stars required, optional comment ≤ 1,000 chars, up to 5 photos (canvas re-encoded to JPEG so EXIF/GPS is stripped), optional sub-ratings, dish tags, delivery/dine-in, order/bill ID.
- **Sorting & filters**: Latest (default), Highest, Lowest, Most relevant (verified, recency, helpful votes, detail/photos — star value never affects rank); rating breakdown chips; with photos, verified only, delivery/dine-in; 10 reviews at a time.
- **Trust & safety**: phone OTP sign-in, one review per user per restaurant per day, one per order ID, private bill/order proof with moderator approval and immediate deletion of proof bytes, "Verified order" and "Edited" labels, edit/delete own review, one Helpful/Report vote per user, moderation queue (`/#mod`) with spike alerts. Negative reviews are never removed or hidden for being negative.
- **Zomato link**: plain outbound link only; no scraping or importing of Zomato data. `restaurants.order_url` can hold a restaurant-specific Zomato URL.

## Before public launch

- **Phone OTP SMS**: without Twilio env vars the API returns the OTP in the response (`demo mode`) so the flow can be tested. Configure a real SMS provider (Twilio or MSG91) before launch.
- **Moderators**: set `MODERATOR_PHONES` to your own 10-digit number(s), then open `/#mod` to approve proofs and handle reports.
- **Seed data**: the database currently has 3 sample restaurants and no reviews. The PRD calls for ~50 hand-seeded popular Ludhiana restaurants with ≥ 5 genuine reviews each before launch. Insert them into `restaurants(name, cuisine, area, dishes, order_url)`.
- **Name & compliance**: "Zomato" is a trademark — use an independent brand name before public launch. IS 19000:2022 (voluntary, with a 2024 proposal to make it mandatory) should be confirmed for current status and used as the moderation/publication baseline.
- **Not in v1**: 30-second video reviews, restaurant replies, user-suggested restaurants, payments/ordering, other cities, non-English languages.
