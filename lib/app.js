const auth = require('./auth');
const { rankRestaurants } = require('./search');

// Recent reviews count for more; verification adds weight; no headline score below 5 reviews.
const RECENCY = '(1 + extract(epoch from now()-v.created_at)/7776000)';
const WEIGHT = `(1 + (case when v.verified then 0.5 else 0 end))/${RECENCY}`;
const SCORE = `case when count(v.id)>=5 then round((sum(v.rating*${WEIGHT})/nullif(sum(${WEIGHT}),0))::numeric,1)::float end`;
const LIST = `select r.*, count(v.id)::int as total, ${SCORE} as score from restaurants r left join reviews v on v.restaurant_id=r.id`;

const ORDER = {
  latest: 'created_at desc, id desc',
  highest: 'rating desc, created_at desc, id desc',
  lowest: 'rating asc, created_at desc, id desc',
  // Star value never affects "Most relevant".
  relevant: `(helpful*2 + (cardinality(media)>0)::int*2 + (length(comment)>40)::int*2 + verified::int*3 + 3/(1+extract(epoch from now()-created_at)/2592000)) desc, created_at desc, id desc`
};

const PHOTO = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const MAX_PHOTO_CHARS = 350000;
const MAX_PROOF_CHARS = 700000;

function readBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object') return resolve(req.body);
    let raw = typeof req.body === 'string' ? req.body : '';
    const done = () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(Object.assign(new Error('Invalid JSON.'), { status: 400 })); }
    };
    if (typeof req.body === 'string') return done();
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 4500000) reject(Object.assign(new Error('Upload too large.'), { status: 413 }));
      else raw += chunk;
    });
    req.on('end', done);
    req.on('error', reject);
  });
}

module.exports = q => async (req, res) => {
  const send = (code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(body)); };
  const fail = e => send(e.status || 500, { error: e.status ? e.message : 'Something went wrong. Try again.' });
  try {
    const p = new URL(req.url, 'http://localhost').searchParams;
    const a = p.get('a');
    const user = await auth.currentUser(q, req);
    const moderator = auth.isModerator(user);

    if (req.method === 'GET') {
      if (a === 'health') { await q('select 1'); return send(200, { ok: true }); }
      if (a === 'session') return send(200, { user, moderator });
      if (a === 'restaurants') {
        const rows = await q(`${LIST} group by r.id order by r.name`);
        return send(200, rankRestaurants(rows, (p.get('q') || '').slice(0, 80)));
      }
      if (a === 'reviews') {
        const id = parseInt(p.get('id'), 10) || 0;
        const [place] = await q(`${LIST} where r.id=$1 group by r.id`, [id]);
        if (!place) return send(404, { error: 'Restaurant not found.' });
        const breakdown = await q('select rating, count(*)::int as n from reviews where restaurant_id=$1 group by rating', [id]);
        const stars = parseInt(p.get('stars'), 10) || 0;
        const offset = Math.max(0, parseInt(p.get('offset'), 10) || 0);
        const visit = ['delivery', 'dine-in'].includes(p.get('visit')) ? p.get('visit') : '';
        const reviews = await q(
          `select id, user_id, author, rating, comment, media, helpful, reports, created_at,
                  verified, verification_status, edited_at, visit_type, taste, quantity, packaging, delivery, value, dishes
           from reviews
           where restaurant_id=$1 and ($2=0 or rating=$2) and ($3=0 or cardinality(media)>0)
             and ($4=0 or verified) and ($5='' or visit_type=$5)
           order by ${ORDER[p.get('sort')] || ORDER.latest} limit 11 offset $6`,
          [id, stars, p.get('photos') ? 1 : 0, p.get('verified') ? 1 : 0, visit, offset]);
        const page = reviews.slice(0, 10);
        const ids = page.map(r => r.id);
        const votes = ids.length && user
          ? await q('select review_id, kind from review_votes where user_id=$1 and review_id = any($2::int[])', [user.id, ids])
          : [];
        const each = r => ({
          ...r,
          canEdit: !!(user && r.user_id === user.id),
          votedHelpful: votes.some(v => v.review_id === r.id && v.kind === 'helpful'),
          reported: votes.some(v => v.review_id === r.id && v.kind === 'report')
        });
        return send(200, { place, breakdown, reviews: page.map(each), more: reviews.length > 10 });
      }
      if (a === 'moderation') {
        if (!moderator) return send(403, { error: 'Moderator access required.' });
        const [proofs, reported, spikes] = await Promise.all([
          q(`select vp.id, vp.review_id, vp.image_data, vp.created_at, r.author, r.rating, r.comment, rest.name as restaurant
             from verification_proofs vp join reviews r on r.id=vp.review_id join restaurants rest on rest.id=r.restaurant_id
             where vp.status='pending' order by vp.created_at limit 20`),
          q(`select r.id, r.restaurant_id, r.author, r.rating, r.comment, r.reports, r.verified, r.created_at, rest.name as restaurant
             from reviews r join restaurants rest on rest.id=r.restaurant_id
             where r.reports>0 order by r.reports desc, r.created_at desc limit 50`),
          q(`select rest.id, rest.name, count(*)::int as n, round(avg(r.rating)::numeric,1)::float as avg_rating
             from reviews r join restaurants rest on rest.id=r.restaurant_id
             where r.created_at>now()-interval '24 hours' group by rest.id, rest.name
             having count(*)>=4 and (avg(r.rating)>=4.6 or avg(r.rating)<=1.4)
             order by n desc limit 10`)
        ]);
        return send(200, { proofs, reported, spikes, moderator: true });
      }
      return send(404, { error: 'Not found.' });
    }

    if (req.method !== 'POST') return send(405, { error: 'Not allowed.' });
    const b = await readBody(req);

    if (a === 'otp') {
      const phone = auth.normalizePhone(b.phone);
      if (!phone) return send(400, { error: 'Enter a valid 10-digit Indian mobile number.' });
      const out = await auth.createOtp(q, phone, req);
      return send(200, { ok: true, smsSent: out.smsSent, devCode: out.devCode });
    }
    if (a === 'verify') {
      const phone = auth.normalizePhone(b.phone);
      if (!phone) return send(400, { error: 'Enter a valid 10-digit Indian mobile number.' });
      const signed = await auth.verifyOtp(q, phone, b.code, req, res);
      return send(200, { ok: true, user: signed, moderator: auth.isModerator(signed) });
    }
    if (a === 'logout') { await auth.logout(q, req, res); return send(200, { ok: true }); }

    if (a === 'helpful' || a === 'report') {
      if (!user) return send(401, { error: 'Sign in with your phone to vote.' });
      const id = parseInt(b.id, 10) || 0;
      const col = a === 'helpful' ? 'helpful' : 'reports';
      const inserted = await q(
        `with v as (insert into review_votes(review_id, user_id, kind) values($1,$2,$3) on conflict do nothing returning 1)
         update reviews set ${col}=${col}+1 where id=$1 and exists(select 1 from v) returning id`, [id, user.id, a]);
      return send(200, { ok: true, counted: inserted.length > 0 });
    }

    if (a === 'review') {
      if (!user) return send(401, { error: 'Sign in with your phone to post a review.' });
      const rating = Number(b.rating), id = parseInt(b.restaurant_id, 10) || 0;
      const comment = String(b.comment || '').trim();
      const media = Array.isArray(b.media) ? b.media : [];
      const visit = ['delivery', 'dine-in'].includes(b.visit_type) ? b.visit_type : 'delivery';
      const orderKey = String(b.order_key || '').trim().slice(0, 60);
      const dishes = Array.isArray(b.dishes) ? b.dishes.map(d => String(d).trim().slice(0, 40)).filter(Boolean).slice(0, 5) : [];
      const proof = b.proof === undefined || b.proof === null || b.proof === '' ? null : b.proof;
      const subs = {};
      for (const k of ['taste', 'quantity', 'packaging', 'delivery', 'value']) {
        const v = b[k];
        subs[k] = v === '' || v === undefined || v === null ? null : Number(v);
        if (subs[k] !== null && (!Number.isInteger(subs[k]) || subs[k] < 1 || subs[k] > 5))
          return send(400, { error: 'Sub-ratings must be 1 to 5.' });
      }
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) return send(400, { error: 'Choose 1 to 5 stars.' });
      if (comment.length > 1000) return send(400, { error: 'Keep the comment under 1,000 characters.' });
      if (media.length > 5 || !media.every(m => typeof m === 'string' && m.length <= MAX_PHOTO_CHARS && PHOTO.test(m)))
        return send(400, { error: 'Add up to 5 JPEG photos (compressed automatically).' });
      if (proof && (typeof proof !== 'string' || proof.length > MAX_PROOF_CHARS || !PHOTO.test(proof)))
        return send(400, { error: 'Proof must be a single JPEG image under 500 KB.' });
      const [place] = await q('select id from restaurants where id=$1', [id]);
      if (!place) return send(404, { error: 'Restaurant not found.' });
      const author = String(b.author || '').trim().slice(0, 40) || 'Verified customer';
      const [row] = await q(
        `insert into reviews(restaurant_id, user_id, author, rating, comment, media, ip_hash,
           visit_type, order_key, dishes, taste, quantity, packaging, delivery, value, verification_status)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) returning id`,
        [id, user.id, author, rating, comment, media, auth.ipHash(req), visit,
         orderKey || null, dishes, subs.taste, subs.quantity, subs.packaging, subs.delivery, subs.value,
         proof ? 'pending' : 'none']);
      if (proof) {
        await q('insert into verification_proofs(review_id, user_id, image_data) values($1,$2,$3)', [row.id, user.id, proof]);
      }
      return send(201, { ok: true, id: row.id, verification: proof ? 'pending' : 'none' });
    }

    if (a === 'review-edit' || a === 'review-delete') {
      if (!user) return send(401, { error: 'Sign in to change your review.' });
      const id = parseInt(b.id, 10) || 0;
      if (a === 'review-delete') {
        const rows = await q('delete from reviews where id=$1 and user_id=$2 returning id', [id, user.id]);
        return rows.length ? send(200, { ok: true }) : send(404, { error: 'Review not found.' });
      }
      const rating = Number(b.rating), comment = String(b.comment || '').trim();
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) return send(400, { error: 'Choose 1 to 5 stars.' });
      if (comment.length > 1000) return send(400, { error: 'Keep the comment under 1,000 characters.' });
      const rows = await q(
        `update reviews set rating=$1, comment=$2, edited_at=now() where id=$3 and user_id=$4 returning id`,
        [rating, comment, id, user.id]);
      return rows.length ? send(200, { ok: true }) : send(404, { error: 'Review not found.' });
    }

    if (a === 'moderate-proof' || a === 'moderate-review') {
      if (!moderator) return send(403, { error: 'Moderator access required.' });
      const id = parseInt(b.id, 10) || 0;
      if (a === 'moderate-proof') {
        const decision = b.decision === 'approve' ? 'approved' : b.decision === 'reject' ? 'rejected' : null;
        if (!decision) return send(400, { error: 'Choose approve or reject.' });
        const [proof] = await q(
          `update verification_proofs set status=$1, image_data=null, reviewed_at=now()
           where id=$2 and status='pending' returning review_id`, [decision, id]);
        if (!proof) return send(404, { error: 'Pending proof not found.' });
        await q('update reviews set verified=$1, verification_status=$2 where id=$3',
          [decision === 'approved', decision, proof.review_id]);
        return send(200, { ok: true });
      }
      if (b.action === 'dismiss') {
        await q('delete from review_votes where review_id=$1 and kind=\'report\'', [id]);
        await q('update reviews set reports=0 where id=$1', [id]);
        return send(200, { ok: true });
      }
      if (b.action === 'delete') {
        const rows = await q('delete from reviews where id=$1 returning id', [id]);
        return rows.length ? send(200, { ok: true }) : send(404, { error: 'Review not found.' });
      }
      return send(400, { error: 'Unknown moderation action.' });
    }

    return send(404, { error: 'Not found.' });
  } catch (e) {
    if (e.code === '23505') return send(429, { error: 'You already reviewed this restaurant today or for that order.' });
    if (e.code === '42P01' || e.code === '42703') return send(503, { error: 'Database schema is not ready. Run schema.sql.' });
    console.error(e);
    return fail(e);
  }
};
