const crypto = require('crypto');
// Recent reviews count for more; no score until there are 5.
const SCORE = `case when count(v.id)>=5 then round((sum(v.rating/(1+extract(epoch from now()-v.created_at)/7776000))/sum(1/(1+extract(epoch from now()-v.created_at)/7776000)))::numeric,1)::float end`;
const LIST = `select r.*, count(v.id)::int as total, ${SCORE} as score from restaurants r left join reviews v on v.restaurant_id=r.id`;
const ORDER = { latest: 'created_at desc', highest: 'rating desc, created_at desc', lowest: 'rating asc, created_at desc',
  // Star value never affects "relevant".
  relevant: `helpful*2 + (cardinality(media)>0)::int + (length(comment)>40)::int + 3/(1+extract(epoch from now()-created_at)/2592000) desc, created_at desc` };
const PHOTO = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;

module.exports = q => async (req, res) => {
  const send = (code, body) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
  try {
    const p = new URL(req.url, 'http://x').searchParams, a = p.get('a');
    if (req.method === 'GET' && a === 'restaurants') {
      const s = '%' + (p.get('q') || '').slice(0, 60) + '%';
      return send(200, await q(`${LIST} where r.name ilike $1 or r.area ilike $1 or r.cuisine ilike $1 group by r.id order by r.name limit 50`, [s]));
    }
    if (req.method === 'GET' && a === 'reviews') {
      const id = parseInt(p.get('id'), 10) || 0;
      const [place] = await q(`${LIST} where r.id=$1 group by r.id`, [id]);
      if (!place) return send(404, { error: 'Restaurant not found.' });
      const breakdown = await q('select rating, count(*)::int as n from reviews where restaurant_id=$1 group by rating', [id]);
      const stars = parseInt(p.get('stars'), 10) || 0, offset = Math.max(0, parseInt(p.get('offset'), 10) || 0);
      const reviews = await q(`select id,author,rating,comment,media,helpful,created_at from reviews where restaurant_id=$1 and ($2=0 or rating=$2) and ($3=0 or cardinality(media)>0) order by ${ORDER[p.get('sort')] || ORDER.latest} limit 11 offset $4`, [id, stars, p.get('photos') ? 1 : 0, offset]);
      return send(200, { place, breakdown, reviews: reviews.slice(0, 10), more: reviews.length > 10 });
    }
    if (req.method !== 'POST') return send(405, { error: 'Not allowed.' });
    const b = req.body || {};
    if (a === 'helpful' || a === 'report') {
      const col = a === 'helpful' ? 'helpful' : 'reports';
      await q(`update reviews set ${col}=${col}+1 where id=$1`, [parseInt(b.id, 10) || 0]);
      return send(200, { ok: true });
    }
    if (a !== 'review') return send(404, { error: 'Not found.' });
    const rating = Number(b.rating), id = parseInt(b.restaurant_id, 10) || 0, comment = String(b.comment || '').trim(), media = b.media || [];
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return send(400, { error: 'Choose 1 to 5 stars.' });
    if (comment.length > 1000) return send(400, { error: 'Keep the comment under 1,000 characters.' });
    if (!Array.isArray(media) || media.length > 5 || !media.every(m => typeof m === 'string' && m.length < 700000 && PHOTO.test(m))) return send(400, { error: 'Add up to 5 photos.' });
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0];
    const hash = crypto.createHmac('sha256', process.env.DATABASE_URL || 'dev').update(ip).digest('hex');
    const [dup] = await q(`select 1 from reviews where restaurant_id=$1 and ip_hash=$2 and created_at>now()-interval '1 day'`, [id, hash]);
    if (dup) return send(429, { error: 'You already reviewed this place today.' });
    await q('insert into reviews(restaurant_id,author,rating,comment,media,ip_hash) values($1,$2,$3,$4,$5,$6)', [id, String(b.author || '').trim().slice(0, 40) || 'Anonymous', rating, comment, media, hash]);
    send(201, { ok: true });
  } catch (e) { console.error(e); send(500, { error: 'Something went wrong. Try again.' }); }
};
