// Tests for the pure scoring + username normalization. No network.
// Run: npm test   (node --test)
const { test } = require('node:test');
const assert = require('node:assert');
const handler = require('../api/check.js');
const { scoreProfile, normalizeUsername } = handler;

const NOW = Date.parse('2026-12-23T00:00:00Z');
const daysAgo = (d) => new Date(NOW - d * 86400000).toISOString();

test('normalizeUsername: strips @, URLs, rejects junk', () => {
  assert.strictEqual(normalizeUsername('@Nama.Toko'), 'nama.toko');
  assert.strictEqual(normalizeUsername('https://www.instagram.com/nama.toko/'), 'nama.toko');
  assert.strictEqual(normalizeUsername('instagram.com/nama_toko'), 'nama_toko');
  assert.strictEqual(normalizeUsername('  nama.toko  '), 'nama.toko');
  assert.strictEqual(normalizeUsername(''), null);
  assert.strictEqual(normalizeUsername('nama toko!'), null);
  assert.strictEqual(normalizeUsername('.nama'), null);
  assert.strictEqual(normalizeUsername('a'.repeat(31)), null);
  assert.strictEqual(normalizeUsername(null), null);
  assert.strictEqual(normalizeUsername(123), null);
});

test('good seller scores Aman with good reasons', () => {
  const { score, label, reasons } = scoreProfile({
    username: 'tokoberkah.id',
    fullName: 'Toko Berkah Official',
    bio: 'Official store. Order via marketplace ya kak.',
    followers: 85000,
    following: 320,
    posts: 640,
    verified: false,
    private: false,
    businessAccount: true,
    businessCategory: 'Shopping & retail',
    bioLinks: [{ url: 'https://www.tokopedia.com/tokoberkah' }],
    profilePicture: 'https://example.com/pic.jpg',
    lastPostDate: daysAgo(2),
  }, NOW);
  assert.ok(score < 35, `expected Aman band, got ${score}`);
  assert.strictEqual(label, 'Aman');
  assert.ok(reasons.some((r) => r.type === 'good' && /marketplace/i.test(r.text)));
  assert.ok(reasons.some((r) => r.type === 'good' && /bisnis/i.test(r.text)));
});

test('verified big brand scores very low', () => {
  const { score, label } = scoreProfile({
    username: 'natgeo',
    fullName: 'National Geographic',
    bio: 'Experience the world.',
    followers: 280000000,
    following: 150,
    posts: 29000,
    verified: true,
    private: false,
    businessAccount: true,
    businessCategory: 'Media',
    bioLinks: [{ url: 'https://www.nationalgeographic.com' }],
    profilePicture: 'https://example.com/pic.jpg',
    lastPostDate: daysAgo(1),
  }, NOW);
  assert.ok(score <= 10, `expected <=10, got ${score}`);
  assert.strictEqual(label, 'Aman');
});

test('sketchy account scores Risiko Tinggi with bad reasons', () => {
  const { score, label, reasons } = scoreProfile({
    username: 'jual.hp.murah12345',
    fullName: '',
    bio: 'AMANAH 100% DIJAMIN AMAN transfer dulu no rekber diskon 90%',
    followers: 87,
    following: 3400,
    posts: 3,
    verified: false,
    private: false,
    businessAccount: false,
    bioLinks: [{ url: 'https://wa.me/6281234567890' }],
    profilePicture: null,
    lastPostDate: daysAgo(200),
  }, NOW);
  assert.ok(score >= 65, `expected Risiko Tinggi band, got ${score}`);
  assert.strictEqual(label, 'Risiko Tinggi');
  assert.ok(reasons.filter((r) => r.type === 'bad').length >= 5);
  assert.ok(reasons.some((r) => /WhatsApp/.test(r.text)));
  assert.ok(reasons.some((r) => /angka/.test(r.text)));
});

test('private seller is flagged and not Aman', () => {
  const { score, label, reasons } = scoreProfile({
    username: 'butik.salsabila',
    fullName: 'Butik Salsabila',
    bio: 'DM untuk order',
    followers: 2400,
    following: 900,
    posts: 45,
    verified: false,
    private: true,
    businessAccount: false,
    bioLinks: [],
    profilePicture: 'https://example.com/pic.jpg',
    lastPostDate: daysAgo(10),
  }, NOW);
  assert.ok(score >= 35, `private seller should not be Aman, got ${score}`);
  assert.notStrictEqual(label, 'Aman');
  assert.ok(reasons.some((r) => r.type === 'bad' && /private|dikunci/i.test(r.text)));
});

test('empty/new account scores high risk, score clamped 0-100', () => {
  const { score, label } = scoreProfile({
    username: 'akunbaru9876',
    fullName: null,
    bio: '',
    followers: 0,
    following: 0,
    posts: 0,
    verified: false,
    private: true,
    businessAccount: false,
    bioLinks: [{ url: 'https://bit.ly/xyz' }],
    profilePicture: null,
  }, NOW);
  assert.ok(score <= 100 && score >= 65, `got ${score}`);
  assert.strictEqual(label, 'Risiko Tinggi');
});

test('mid account lands in Hati-hati', () => {
  const { score, label } = scoreProfile({
    username: 'kedai.kopi.senja',
    fullName: 'Kedai Kopi Senja',
    bio: 'Ngopi santai di Bandung',
    followers: 800,
    following: 600,
    posts: 25,
    verified: false,
    private: false,
    businessAccount: false,
    bioLinks: [],
    profilePicture: 'https://example.com/pic.jpg',
    lastPostDate: daysAgo(45),
  }, NOW);
  assert.ok(score >= 35 && score < 65, `expected Hati-hati band, got ${score}`);
  assert.strictEqual(label, 'Hati-hati');
});

test('bioLinks as plain strings also work', () => {
  const { reasons } = scoreProfile({
    username: 'toko.abc',
    fullName: 'Toko ABC',
    bio: 'Jualan',
    followers: 5000,
    following: 100,
    posts: 50,
    verified: false,
    private: false,
    businessAccount: true,
    bioLinks: ['https://shopee.co.id/tokoabc'],
    profilePicture: 'https://example.com/pic.jpg',
    lastPostDate: daysAgo(3),
  }, NOW);
  assert.ok(reasons.some((r) => r.type === 'good' && /marketplace/i.test(r.text)));
});
