# Zomato-Lite (shown as "truebite")
Restaurant reviews for Ludhiana: static page in `public/`, one Vercel function in `api/`, Neon Postgres.

## Deploy
1. Import this repo at vercel.com/new (preset: Other).
2. Add the environment variable `DATABASE_URL` (your Neon connection string), then Deploy.
3. New database only: run `schema.sql` in the Neon SQL editor.

Never commit `.env`.

## Not built yet (from the PRD)
OTP sign-in, verified-order proof, edit/delete own review, moderation screen (reported reviews: `select * from reviews where reports>0`), video, typo-tolerant and dish search, delivery/dine-in filter. The order button opens Zomato's Ludhiana page, not the restaurant's.
