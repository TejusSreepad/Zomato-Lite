# Zomato-Lite

Honest, recent restaurant reviews in Ludhiana so you can decide whether to order on Zomato.
Static frontend in `public/`, one Node serverless function in `api/`, Neon Postgres.
Live: https://zomato-lite-tejus7.vercel.app

## Deploy (GitHub → Vercel)

1. Vercel project `zomato-lite` (repo `TejusSreepad/Zomato-Lite`, framework preset **Other**) builds automatically from `main`.
2. Environment variables on Vercel:
   - `DATABASE_URL` — Neon connection string (required)
   - `MODERATOR_TOKEN` — secret for the `/#mod` moderation queue (recommended)
3. Run `schema.sql` once in the Neon SQL editor (idempotent).

Never commit `.env`.

## What's implemented

- **Search**: by name, area, cuisine or dish tags with typo tolerance.
- **No sign-in required**: anyone can read and post a review directly. An HttpOnly browser cookie gives each visitor an anonymous identity used for one review per restaurant per day, one review per order ID, one Helpful/Report vote per review, and edit/delete of their own reviews (with an "Edited" label). Without phone OTP this spam resistance is browser-based, so reports and moderation matter more.
- **Scores**: recency- and verification-weighted headline score; "Not enough ratings" below 5 reviews; "No reviews yet. Be the first" for empty places.
- **Reviews**: 1–5 stars required, optional comment ≤ 1,000 chars, up to 5 photos (canvas re-encoded to JPEG so EXIF/GPS is stripped), optional sub-ratings, dish tags, delivery/dine-in, order/bill ID.
- **Sorting & filters**: Latest (default), Highest, Lowest, Most relevant (verified, recency, helpful votes, detail/photos — star value never affects rank); rating breakdown chips; with photos, verified only, delivery/dine-in; 10 reviews at a time.
- **Trust & safety**: private bill/order proof with moderator approval and immediate deletion of proof bytes, "Verified order" badge, Helpful/Report votes, moderation queue at `/#mod` (enter `MODERATOR_TOKEN`) with spike alerts. Negative reviews are never removed or hidden for being negative.
- **Zomato link**: plain outbound link only; no scraping or importing of Zomato data. `restaurants.order_url` can hold a restaurant-specific Zomato URL.

## Before public launch

- **Moderation**: set `MODERATOR_TOKEN` on Vercel, open `/#mod`, enter the token to approve/reject proofs and handle reports (~2–4 hours/week suggested by the PRD).
- **Seed data**: the database currently has 3 sample restaurants and no reviews. The PRD calls for ~50 hand-seeded popular Ludhiana restaurants with ≥ 5 genuine reviews each before launch. Insert them into `restaurants(name, cuisine, area, dishes, order_url)`.
- **Name & compliance**: "Zomato" is a trademark — pick an independent name or get permission before public launch. IS 19000:2022 (voluntary, with a 2024 proposal to make it mandatory) should be confirmed for current status and used as the moderation/publication baseline.
- **Deviation from PRD v1**: phone OTP sign-in was removed at the requester's direction so posting needs no account; spam limits are browser-cookie based instead.

## Not in v1

30-second video reviews, restaurant replies, user-suggested restaurants, payments/ordering, other cities, non-English languages.
