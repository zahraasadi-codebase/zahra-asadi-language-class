'use strict';
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { db, hashPassword, verifyPassword } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const SESSION_MS = 7 * 24 * 3600 * 1000;
const TIMES = ['16:00', '17:00', '18:00', '19:00'];
const ANSWER_KEY = [0, 1, 1, 1, 1, 1, 1, 1, 1, 1]; // کلید آزمون تعیین سطح
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.disable('x-powered-by');
app.use(express.json({ limit: '20kb' }));
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy':
      "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
      "font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; img-src 'self' data:"
  });
  next();
});
// فقط درخواست‌های JSON برای تغییر داده (محافظت ساده در برابر CSRF همراه با SameSite)
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && !req.is('application/json')) return res.status(415).json({ error: 'نوع درخواست مجاز نیست.' });
  next();
});

/* ---------- نشست‌ها ---------- */
function parseCookies(h) {
  const out = {};
  (h || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token,user_id,expires_at) VALUES (?,?,?)').run(token, userId, Date.now() + SESSION_MS);
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.set('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${secure}`);
}
app.use((req, res, next) => {
  const token = parseCookies(req.headers.cookie).sid;
  req.user = null;
  if (token) {
    const row = db.prepare(
      'SELECT u.id,u.name,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires_at>?'
    ).get(token, Date.now());
    if (row) { req.user = row; req.token = token; }
  }
  next();
});
const need = role => (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'ابتدا وارد شوید.' });
  if (role && req.user.role !== role) return res.status(403).json({ error: 'اجازه این کار را ندارید.' });
  next();
};

/* ---------- محدودیت تلاش ورود ---------- */
const attempts = new Map();
function tooMany(ip) {
  const now = Date.now(), a = (attempts.get(ip) || []).filter(t => now - t < 10 * 60 * 1000);
  attempts.set(ip, a);
  return a.length >= 10;
}
const noteFail = ip => attempts.set(ip, [...(attempts.get(ip) || []), Date.now()]);

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/* ---------- احراز هویت ---------- */
app.post('/api/register', (req, res) => {
  const name = str(req.body.name, 80), email = str(req.body.email, 120).toLowerCase(), pw = typeof req.body.password === 'string' ? req.body.password : '';
  if (name.length < 3) return res.status(400).json({ error: 'نام کامل را بنویسید.' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'ایمیل را درست وارد کنید.' });
  if (pw.length < 6 || pw.length > 100) return res.status(400).json({ error: 'رمز عبور باید حداقل ۶ نویسه باشد.' });
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) return res.status(409).json({ error: 'با این ایمیل قبلاً ثبت‌نام شده است.' });
  const id = db.prepare('INSERT INTO users (name,email,password_hash,role,created_at) VALUES (?,?,?,?,?)')
    .run(name, email, hashPassword(pw), 'student', Date.now()).lastInsertRowid;
  startSession(res, id);
  res.json({ ok: true });
});

app.post('/api/login', (req, res) => {
  if (tooMany(req.ip)) return res.status(429).json({ error: 'تلاش‌های زیاد. چند دقیقه بعد دوباره امتحان کنید.' });
  const email = str(req.body.email, 120).toLowerCase(), pw = typeof req.body.password === 'string' ? req.body.password : '';
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!u || !verifyPassword(pw, u.password_hash)) { noteFail(req.ip); return res.status(401).json({ error: 'ایمیل یا رمز عبور درست نیست.' }); }
  startSession(res, u.id);
  res.json({ ok: true, role: u.role });
});

app.post('/api/logout', (req, res) => {
  if (req.token) db.prepare('DELETE FROM sessions WHERE token=?').run(req.token);
  res.set('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  res.json({ ok: true });
});

/* ---------- وضعیت کلی (بر اساس نقش) ---------- */
app.get('/api/state', (req, res) => {
  const u = req.user;
  const out = {
    me: u ? { name: u.name, email: u.email, role: u.role } : null,
    classes: db.prepare('SELECT id,grp,name,age,price,points FROM classes ORDER BY rowid').all()
      .map(c => ({ ...c, points: JSON.parse(c.points) })),
    taken: db.prepare("SELECT day,time FROM bookings WHERE status<>'cancelled'").all(),
    bookings: [], homework: [], result: null, students: [], messages: []
  };
  if (u && u.role === 'student') {
    out.bookings = db.prepare('SELECT id,class_id classId,day,time,status FROM bookings WHERE user_id=? ORDER BY id DESC').all(u.id);
    out.homework = db.prepare('SELECT id,title,body,done FROM homework WHERE student_id=? ORDER BY id DESC').all(u.id)
      .map(h => ({ ...h, done: !!h.done }));
    out.result = db.prepare('SELECT score FROM placement_results WHERE user_id=?').get(u.id) || null;
  }
  if (u && u.role === 'teacher') {
    out.bookings = db.prepare(
      'SELECT b.id,u.name,b.class_id classId,b.day,b.time,b.status FROM bookings b JOIN users u ON u.id=b.user_id ORDER BY b.day,b.time'
    ).all();
    out.homework = db.prepare(
      'SELECT h.id,h.title,h.body,h.done,u.name studentName FROM homework h JOIN users u ON u.id=h.student_id ORDER BY h.id DESC'
    ).all().map(h => ({ ...h, done: !!h.done }));
    out.students = db.prepare(
      `SELECT u.id,u.name,u.email,r.score,
        (SELECT COUNT(*) FROM bookings b WHERE b.user_id=u.id AND b.status<>'cancelled') bookings
       FROM users u LEFT JOIN placement_results r ON r.user_id=u.id WHERE u.role='student' ORDER BY u.id`
    ).all();
    out.messages = db.prepare('SELECT id,name,email,body FROM messages ORDER BY id DESC LIMIT 100').all();
  }
  res.json(out);
});

/* ---------- رزرو ---------- */
app.post('/api/bookings', need('student'), (req, res) => {
  const classId = str(req.body.classId, 10), day = req.body.day, time = str(req.body.time, 5);
  if (!db.prepare('SELECT 1 FROM classes WHERE id=?').get(classId)) return res.status(400).json({ error: 'کلاس معتبر نیست.' });
  if (!Number.isInteger(day) || day < 0 || day > 4 || !TIMES.includes(time)) return res.status(400).json({ error: 'زمان معتبر نیست.' });
  try {
    db.prepare('INSERT INTO bookings (user_id,class_id,day,time,status,created_at) VALUES (?,?,?,?,?,?)')
      .run(req.user.id, classId, day, time, 'pending', Date.now());
  } catch (e) {
    if (e.errcode === 2067 || /UNIQUE|constraint/i.test(String(e.message))) return res.status(409).json({ error: 'این زمان پر شد. زمان دیگری انتخاب کنید.' });
    throw e;
  }
  res.json({ ok: true });
});

app.post('/api/bookings/:id/cancel', need(), (req, res) => {
  const b = db.prepare('SELECT * FROM bookings WHERE id=?').get(+req.params.id);
  if (!b || (req.user.role !== 'teacher' && b.user_id !== req.user.id)) return res.status(404).json({ error: 'رزرو پیدا نشد.' });
  db.prepare("UPDATE bookings SET status='cancelled' WHERE id=?").run(b.id);
  res.json({ ok: true });
});

app.post('/api/bookings/:id/confirm', need('teacher'), (req, res) => {
  const r = db.prepare("UPDATE bookings SET status='confirmed' WHERE id=? AND status='pending'").run(+req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'رزرو در انتظار تأیید پیدا نشد.' });
  res.json({ ok: true });
});

/* ---------- تکلیف ---------- */
app.post('/api/homework', need('teacher'), (req, res) => {
  const email = str(req.body.studentEmail, 120).toLowerCase(), title = str(req.body.title, 120), body = str(req.body.body, 1000);
  const s = db.prepare("SELECT id FROM users WHERE email=? AND role='student'").get(email);
  if (!s) return res.status(400).json({ error: 'دانش‌آموز پیدا نشد.' });
  if (!title) return res.status(400).json({ error: 'عنوان تکلیف را بنویسید.' });
  db.prepare('INSERT INTO homework (student_id,teacher_id,title,body,created_at) VALUES (?,?,?,?,?)').run(s.id, req.user.id, title, body, Date.now());
  res.json({ ok: true });
});

app.post('/api/homework/:id/done', need('student'), (req, res) => {
  const r = db.prepare('UPDATE homework SET done=? WHERE id=? AND student_id=?').run(req.body.done ? 1 : 0, +req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'تکلیف پیدا نشد.' });
  res.json({ ok: true });
});

/* ---------- آزمون تعیین سطح (تصحیح در سرور) ---------- */
app.post('/api/placement', (req, res) => {
  const a = req.body.answers;
  if (!Array.isArray(a) || a.length !== ANSWER_KEY.length || !a.every(x => Number.isInteger(x) && x >= 0 && x <= 2))
    return res.status(400).json({ error: 'پاسخ‌ها کامل نیست.' });
  const score = a.reduce((n, x, i) => n + (x === ANSWER_KEY[i] ? 1 : 0), 0);
  if (req.user && req.user.role === 'student') {
    db.prepare('INSERT INTO placement_results (user_id,score,created_at) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET score=excluded.score, created_at=excluded.created_at')
      .run(req.user.id, score, Date.now());
  }
  res.json({ score, total: ANSWER_KEY.length });
});

/* ---------- تماس ---------- */
app.post('/api/contact', (req, res) => {
  const name = str(req.body.name, 80), email = str(req.body.email, 120), body = str(req.body.body, 1000);
  if (!name || !EMAIL_RE.test(email) || body.length < 5) return res.status(400).json({ error: 'نام، ایمیل درست و پیام را کامل کنید.' });
  db.prepare('INSERT INTO messages (name,email,body,created_at) VALUES (?,?,?,?)').run(name, email, body, Date.now());
  res.json({ ok: true });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'آدرس پیدا نشد.' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.status === 400 ? 'درخواست نامعتبر است.' : 'خطای سرور.' });
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`سایت روی http://localhost:${PORT} اجرا شد`));
}
module.exports = app;
