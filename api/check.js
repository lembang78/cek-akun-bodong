// Cek Akun Bodong — serverless function (Vercel).
// POST { username, anonId } -> { profile, score, label, reasons }
// The Mindcase API key stays server-side (MINDCASE_API_KEY env var).

const USERNAME_RE = /^[A-Za-z0-9._]{1,30}$/;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour — saves API credits
const RATE_LIMIT = 10; // requests per IP per minute
const RATE_WINDOW_MS = 60 * 1000;

const cache = new Map(); // username -> { at, payload }
const hits = new Map(); // ip -> [timestamps]

function normalizeUsername(raw) {
  if (typeof raw !== 'string') return null;
  let u = raw.trim();
  // Accept full profile URLs: https://www.instagram.com/nama.toko/
  const urlMatch = u.match(/instagram\.com\/([A-Za-z0-9._]+)/i);
  if (urlMatch) u = urlMatch[1];
  u = u.replace(/^@+/, '').replace(/\/+$/, '');
  if (!USERNAME_RE.test(u)) return null;
  if (u.startsWith('.') || u.endsWith('.') || u.includes('..')) return null;
  return u.toLowerCase();
}

const SHORTENERS = ['bit.ly', 'tinyurl.com', 's.id', 'cutt.ly', 'rb.gy', 'shorturl.at', 't.ly', 'is.gd'];
const MARKETPLACES = ['tokopedia.com', 'shopee.co.id', 'shopee.com', 'bukalapak.com', 'lazada.co.id', 'blibli.com', 'tiktok.com'];
const RISKY_BIO_WORDS = [
  '100% aman', 'dijamin aman', 'transfer dulu', 'no rekber', 'tanpa rekber',
  'diskon 90%', 'diskon 80%', 'harga termurah', 'promo besar-besaran',
  'amanah 100%', 'trusted 100%', 'garansi uang kembali 100%',
];

function linkUrls(bioLinks) {
  if (!Array.isArray(bioLinks)) return [];
  return bioLinks
    .map((l) => {
      if (typeof l === 'string') return l;
      if (l && typeof l === 'object') return l.url || l.link || l.href || '';
      return '';
    })
    .filter(Boolean)
    .map((s) => String(s).toLowerCase());
}

function daysSince(dateStr, now) {
  if (!dateStr) return null;
  const t = Date.parse(dateStr);
  if (Number.isNaN(t)) return null;
  return Math.floor(((now || Date.now()) - t) / 86400000);
}

// Pure scoring function. Higher score = higher risk (0-100).
function scoreProfile(p, now) {
  const reasons = [];
  let score = 55;
  const add = (points, type, text) => {
    score += points;
    reasons.push({ type, text });
  };

  const followers = Number(p.followers) || 0;
  const following = Number(p.following) || 0;
  const posts = Number(p.posts) || 0;
  const bio = String(p.bio || '');
  const bioLow = bio.toLowerCase();
  const links = linkUrls(p.bioLinks);

  // Verification & business status
  if (p.verified) add(-20, 'good', 'Akun terverifikasi (centang biru).');
  if (p.businessAccount) {
    add(-8, 'good', 'Terdaftar sebagai akun bisnis.');
    if (p.businessCategory) add(-4, 'good', `Kategori bisnis jelas: ${p.businessCategory}.`);
  }

  // Private seller = hard to verify
  if (p.private) add(15, 'bad', 'Akun dikunci (private) — calon pembeli tidak bisa cek isi akunnya.');

  // Followers
  if (followers >= 100000) add(-12, 'good', `Followers banyak (${followers.toLocaleString('id-ID')}).`);
  else if (followers >= 10000) add(-8, 'good', `Followers cukup banyak (${followers.toLocaleString('id-ID')}).`);
  else if (followers >= 1000) add(-4, 'good', `Followers ${followers.toLocaleString('id-ID')}.`);
  else if (followers < 100) add(12, 'bad', `Followers sangat sedikit (${followers}).`);
  else if (followers < 500) add(6, 'bad', `Followers masih sedikit (${followers}).`);

  // Following / followers ratio (follow-for-follow pattern)
  if (following > 500 && following > followers * 2) {
    add(10, 'bad', `Following (${following.toLocaleString('id-ID')}) jauh lebih banyak dari followers — pola akun baru / follow massal.`);
  } else if (followers > 1000 && followers > following * 3) {
    add(-4, 'good', 'Rasio followers dibanding following sehat.');
  }

  // Posts
  if (posts === 0) add(15, 'bad', 'Belum ada postingan sama sekali.');
  else if (posts < 5) add(10, 'bad', `Postingan sangat sedikit (${posts}).`);
  else if (posts < 20) add(4, 'bad', `Postingan masih sedikit (${posts}).`);
  else if (posts >= 100) add(-8, 'good', `Sudah banyak posting (${posts} postingan).`);
  else if (posts >= 30) add(-4, 'good', `Cukup aktif posting (${posts} postingan).`);

  // Last post recency
  const idle = daysSince(p.lastPostDate, now);
  if (idle !== null) {
    if (idle > 180) add(10, 'bad', `Postingan terakhir sudah lama (${idle} hari lalu).`);
    else if (idle > 90) add(5, 'bad', `Sudah ${idle} hari tidak posting.`);
    else if (idle <= 30) add(-4, 'good', 'Baru-baru ini masih aktif posting.');
  }

  // Bio
  if (!bio.trim()) {
    add(8, 'bad', 'Bio kosong — tidak ada keterangan toko sama sekali.');
  } else {
    let keywordPoints = 0;
    for (const w of RISKY_BIO_WORDS) {
      if (bioLow.includes(w) && keywordPoints < 12) {
        keywordPoints += 6;
        reasons.push({ type: 'bad', text: `Bio memakai kata-kata janji berlebihan: "${w}".` });
      }
    }
    score += keywordPoints;
  }

  // Bio links
  if (links.length === 0) {
    add(6, 'bad', 'Tidak ada link di bio (tidak ada link toko/marketplace yang bisa dicek).');
  } else {
    const hasMarketplace = links.some((l) => MARKETPLACES.some((m) => l.includes(m)));
    const hasShortener = links.some((l) => SHORTENERS.some((s) => l.includes(s)));
    const onlyWa = links.every((l) => l.includes('wa.me') || l.includes('api.whatsapp.com') || l.includes('whatsapp.com'));
    if (hasMarketplace) add(-10, 'good', 'Ada link marketplace (Tokopedia/Shopee/dll) di bio — bisa dicek reputasinya di sana.');
    if (hasShortener) add(10, 'bad', 'Link di bio pakai pemendek URL — tujuan aslinya disembunyikan.');
    if (onlyWa) add(6, 'bad', 'Link bio hanya WhatsApp — tidak ada toko/marketplace yang bisa dicek.');
    if (!hasMarketplace && !hasShortener && !onlyWa) add(-4, 'good', 'Ada link website di bio.');
  }

  // Username patterns
  const username = String(p.username || '');
  const digits = (username.match(/\d/g) || []).length;
  if (digits >= 4) add(8, 'bad', 'Username mengandung banyak angka — pola akun sekali pakai.');
  else if (/\d{3,}$/.test(username)) add(6, 'bad', 'Username diakhiri banyak angka.');
  if ((username.match(/[._]/g) || []).length >= 3) add(4, 'bad', 'Username penuh titik/garis bawah — mirip akun tiruan.');

  // Profile completeness
  if (!p.profilePicture) add(8, 'bad', 'Tidak ada foto profil.');
  if (!p.fullName || !String(p.fullName).trim()) add(4, 'bad', 'Nama tampilan kosong.');

  score = Math.max(0, Math.min(100, Math.round(score)));
  const label = score < 35 ? 'Aman' : score < 65 ? 'Hati-hati' : 'Risiko Tinggi';
  return { score, label, reasons };
}

function publicProfile(p) {
  return {
    username: p.username || null,
    fullName: p.fullName || null,
    bio: p.bio || null,
    followers: Number(p.followers) || 0,
    following: Number(p.following) || 0,
    posts: Number(p.posts) || 0,
    verified: Boolean(p.verified),
    private: Boolean(p.private),
    businessAccount: Boolean(p.businessAccount),
    businessCategory: p.businessCategory || null,
    profilePicture: p.profilePicture || null,
    profileUrl: p.profileUrl || null,
  };
}

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear(); // crude memory guard
  return list.length > RATE_LIMIT;
}

async function fetchMindcaseProfile(username, apiKey) {
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };
  const res = await fetch('https://api.mindcase.co/v1/data/instagram/profiles/run?wait=true', {
    method: 'POST',
    headers,
    body: JSON.stringify({ params: { usernames: [username], maxResults: 1 } }),
  });
  let body = null;
  try { body = await res.json(); } catch { /* non-JSON */ }

  if (!res.ok) {
    const code = body && body.error && body.error.code;
    const err = new Error(`mindcase http ${res.status} ${code || ''}`);
    err.httpStatus = res.status;
    throw err;
  }

  // Still running after the 60s wait ceiling: poll the job briefly.
  if (body && body.status === 'running' && body.job_id) {
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const poll = await fetch(`https://api.mindcase.co/v1/jobs/${body.job_id}/results`, { headers });
      if (!poll.ok) break;
      body = await poll.json();
      if (body.status !== 'running' && body.status !== 'queued') break;
    }
  }

  if (!body || body.status === 'failed' || body.status === 'cancelled' || body.status === 'rejected_balance') {
    const err = new Error(`mindcase status ${body && body.status}`);
    err.httpStatus = body && body.status === 'rejected_balance' ? 402 : 502;
    throw err;
  }
  if (body.status === 'running' || body.status === 'queued') {
    const err = new Error('mindcase timeout');
    err.httpStatus = 504;
    throw err;
  }
  const rows = Array.isArray(body.data) ? body.data : [];
  return rows[0] || null;
}

async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method tidak didukung.' });
  }

  let payload = req.body;
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch { payload = null; }
  }
  const username = normalizeUsername(payload && payload.username);
  if (!username) {
    return res.status(400).json({ error: 'Username tidak valid. Isi username Instagram saja, contoh: nama.toko' });
  }

  // Anonymous unique-user counting (for contest user counts).
  const anonId = payload && typeof payload.anonId === 'string' ? payload.anonId.slice(0, 64) : 'unknown';
  console.log(JSON.stringify({ event: 'check', anonId, username, at: new Date().toISOString() }));

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  if (rateLimited(ip)) {
    return res.status(429).json({ error: 'Terlalu sering. Tunggu sebentar lalu coba lagi.' });
  }

  const cached = cache.get(username);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return res.status(200).json({ ...cached.payload, cached: true });
  }

  const apiKey = process.env.MINDCASE_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'Layanan belum siap (kunci API belum dipasang). Coba lagi nanti.' });
  }

  let profile;
  try {
    profile = await fetchMindcaseProfile(username, apiKey);
  } catch (e) {
    if (e.httpStatus === 402) {
      return res.status(503).json({ error: 'Kuota layanan lagi habis. Coba lagi nanti ya.' });
    }
    if (e.httpStatus === 504) {
      return res.status(504).json({ error: 'Instagram lagi lambat menjawab. Coba lagi sebentar lagi.' });
    }
    return res.status(502).json({ error: 'Layanan data lagi bermasalah. Coba lagi sebentar lagi.' });
  }

  if (!profile) {
    return res.status(404).json({ error: `Akun @${username} tidak ditemukan. Cek lagi ejaan usernamenya.` });
  }

  const { score, label, reasons } = scoreProfile(profile);
  const result = { profile: publicProfile(profile), score, label, reasons, cached: false };
  cache.set(username, { at: Date.now(), payload: result });
  if (cache.size > 2000) cache.clear();
  return res.status(200).json(result);
}

module.exports = handler;
module.exports.scoreProfile = scoreProfile;
module.exports.normalizeUsername = normalizeUsername;
