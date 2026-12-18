'use strict';
// اجرا: npm test  (با دیتابیس موقت، داده‌های اصلی را تغییر نمی‌دهد)
const os = require('os'), path = require('path'), fs = require('fs');
const tmp = path.join(os.tmpdir(), 'zl-test-' + Date.now() + '.sqlite');
process.env.DB_FILE = tmp;
const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('./server');

let server, base;
test.before(() => new Promise(r => { server = app.listen(0, () => { base = 'http://127.0.0.1:' + server.address().port; r(); }); }));
test.after(() => { server.close(); for (const s of ['', '-wal', '-shm']) try { fs.unlinkSync(tmp + s); } catch (e) {} });

function client() {
  let cookie = '';
  return async (method, url, body) => {
    const r = await fetch(base + '/api' + url, {
      method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: r.status, body: await r.json() };
  };
}

test('ثبت‌نام، ورود و خروج', async () => {
  const c = client();
  assert.equal((await c('POST', '/register', { name: 'علی رضایی', email: 'ali@test.ir', password: '123' })).status, 400);
  assert.equal((await c('POST', '/register', { name: 'علی رضایی', email: 'ali@test.ir', password: '123456' })).status, 200);
  assert.equal((await c('GET', '/state')).body.me.email, 'ali@test.ir');
  assert.equal((await c('POST', '/register', { name: 'علی دوم', email: 'ali@test.ir', password: '123456' })).status, 409);
  await c('POST', '/logout', {});
  assert.equal((await c('GET', '/state')).body.me, null);
  const bad = client();
  assert.equal((await bad('POST', '/login', { email: 'ali@test.ir', password: 'wrong' })).status, 401);
  assert.equal((await bad('POST', '/login', { email: 'ali@test.ir', password: '123456' })).status, 200);
});

test('رزرو: جلوگیری از رزرو تکراری و کنترل دسترسی', async () => {
  const s = client(), t = client(), anon = client();
  await s('POST', '/login', { email: 'student@demo.ir', password: '123456' });
  await t('POST', '/login', { email: 'zahra@demo.ir', password: '123456' });
  assert.equal((await anon('POST', '/bookings', { classId: 't1', day: 1, time: '16:00' })).status, 401);
  assert.equal((await t('POST', '/bookings', { classId: 't1', day: 1, time: '16:00' })).status, 403);
  assert.equal((await s('POST', '/bookings', { classId: 'zzz', day: 1, time: '16:00' })).status, 400);
  assert.equal((await s('POST', '/bookings', { classId: 't1', day: 9, time: '16:00' })).status, 400);
  assert.equal((await s('POST', '/bookings', { classId: 't1', day: 1, time: '16:00' })).status, 200);
  const other = client();
  await other('POST', '/register', { name: 'سارا احمدی', email: 'sara@test.ir', password: '123456' });
  assert.equal((await other('POST', '/bookings', { classId: 't2', day: 1, time: '16:00' })).status, 409);
  // دانش‌آموز نمی‌تواند رزرو را تأیید کند، مدرس می‌تواند
  const id = (await s('GET', '/state')).body.bookings.find(b => b.day === 1).id;
  assert.equal((await s('POST', `/bookings/${id}/confirm`, {})).status, 403);
  assert.equal((await t('POST', `/bookings/${id}/confirm`, {})).status, 200);
  // دانش‌آموز دیگر نمی‌تواند رزرو کس دیگر را لغو کند
  assert.equal((await other('POST', `/bookings/${id}/cancel`, {})).status, 404);
  assert.equal((await s('POST', `/bookings/${id}/cancel`, {})).status, 200);
  // بعد از لغو، زمان دوباره آزاد است
  assert.equal((await other('POST', '/bookings', { classId: 't2', day: 1, time: '16:00' })).status, 200);
});

test('تکلیف', async () => {
  const s = client(), t = client();
  await s('POST', '/login', { email: 'student@demo.ir', password: '123456' });
  await t('POST', '/login', { email: 'zahra@demo.ir', password: '123456' });
  assert.equal((await s('POST', '/homework', { studentEmail: 'student@demo.ir', title: 'x' })).status, 403);
  assert.equal((await t('POST', '/homework', { studentEmail: 'student@demo.ir', title: '' })).status, 400);
  assert.equal((await t('POST', '/homework', { studentEmail: 'student@demo.ir', title: 'مرور درس ۲', body: 'تمرین ۱' })).status, 200);
  const hw = (await s('GET', '/state')).body.homework;
  assert.ok(hw.some(h => h.title === 'مرور درس ۲'));
  assert.equal((await s('POST', `/homework/${hw[0].id}/done`, { done: true })).status, 200);
  assert.equal((await s('GET', '/state')).body.homework[0].done, true);
});

test('آزمون تعیین سطح در سرور تصحیح می‌شود', async () => {
  const s = client();
  await s('POST', '/login', { email: 'student@demo.ir', password: '123456' });
  assert.equal((await s('POST', '/placement', { answers: [0, 1] })).status, 400);
  const full = await s('POST', '/placement', { answers: [0, 1, 1, 1, 1, 1, 1, 1, 1, 1] });
  assert.equal(full.body.score, 10);
  const none = await s('POST', '/placement', { answers: [2, 2, 2, 2, 2, 2, 2, 2, 2, 2] });
  assert.equal(none.body.score, 0);
  assert.equal((await s('GET', '/state')).body.result.score, 0);
});

test('مدرس همه را می‌بیند و دانش‌آموز فقط داده خودش را', async () => {
  const s = client(), t = client();
  await s('POST', '/login', { email: 'student@demo.ir', password: '123456' });
  await t('POST', '/login', { email: 'zahra@demo.ir', password: '123456' });
  const ts = (await t('GET', '/state')).body, ss = (await s('GET', '/state')).body;
  assert.ok(ts.students.length >= 3);
  assert.equal(ss.students.length, 0);
  assert.equal(ss.messages.length, 0);
});

test('تماس و اعتبارسنجی ورودی', async () => {
  const c = client();
  assert.equal((await c('POST', '/contact', { name: 'a', email: 'bad', body: 'hi' })).status, 400);
  assert.equal((await c('POST', '/contact', { name: 'مریم', email: 'm@test.ir', body: 'سلام، قیمت کلاس‌ها چقدر است؟' })).status, 200);
  const t = client();
  await t('POST', '/login', { email: 'zahra@demo.ir', password: '123456' });
  assert.ok((await t('GET', '/state')).body.messages.some(m => m.name === 'مریم'));
});

test('درخواست غیر JSON رد می‌شود و رمز عبور هش‌شده ذخیره می‌شود', async () => {
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
  assert.equal(r.status, 415);
  const { db } = require('./db');
  const row = db.prepare("SELECT password_hash FROM users WHERE email='zahra@demo.ir'").get();
  assert.ok(!row.password_hash.includes('123456') && row.password_hash.includes(':'));
});
