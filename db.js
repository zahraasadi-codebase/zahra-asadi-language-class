'use strict';
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');

const file = process.env.DB_FILE || path.join(__dirname, 'data.sqlite');
const db = new DatabaseSync(file);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('student','teacher')),
  created_at    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS classes (
  id     TEXT PRIMARY KEY,
  grp    TEXT NOT NULL CHECK (grp IN ('teen','adult')),
  name   TEXT NOT NULL,
  age    TEXT NOT NULL,
  price  INTEGER NOT NULL,
  points TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bookings (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  class_id   TEXT    NOT NULL REFERENCES classes(id),
  day        INTEGER NOT NULL CHECK (day BETWEEN 0 AND 4),
  time       TEXT    NOT NULL,
  status     TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','cancelled')),
  created_at INTEGER NOT NULL
);
-- یک زمان نمی‌تواند دو رزرو فعال داشته باشد
CREATE UNIQUE INDEX IF NOT EXISTS ux_booking_slot
  ON bookings(day, time) WHERE status <> 'cancelled';
CREATE TABLE IF NOT EXISTS homework (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  teacher_id INTEGER NOT NULL REFERENCES users(id),
  title      TEXT    NOT NULL,
  body       TEXT    NOT NULL DEFAULT '',
  done       INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS placement_results (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  score      INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  email      TEXT    NOT NULL,
  body       TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);
`);

/* ---- رمز عبور: scrypt با salt تصادفی ---- */
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64);
  return salt.toString('hex') + ':' + key.toString('hex');
}
function verifyPassword(pw, stored) {
  const [saltHex, keyHex] = stored.split(':');
  const key = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(key, Buffer.from(keyHex, 'hex'));
}

/* ---- داده اولیه ---- */
const CLASSES = [
  ['t1', 'teen', 'نوجوانان، مقدماتی', '۱۰ تا ۱۲ سال', 450000, ['آموزش با بازی و تصویر', 'واژگان روزمره و جمله‌سازی ساده', 'تکلیف هفتگی کوتاه']],
  ['t2', 'teen', 'نوجوانان، پایه', '۱۳ تا ۱۵ سال', 500000, ['گرامر کاربردی', 'مکالمه در موقعیت‌های واقعی', 'آزمون کوتاه پایان هر درس']],
  ['a1', 'adult', 'بزرگسالان، شروع از صفر', '۱۶ سال به بالا', 550000, ['الفبا تا جمله‌های کامل', 'تلفظ و شنیداری', 'جلسات خصوصی یا دونفره']],
  ['a2', 'adult', 'بزرگسالان، سطح یک', '۱۶ سال به بالا', 600000, ['زمان‌ها و ساختارهای پرکاربرد', 'تمرین نوشتن ایمیل و پیام', 'تکلیف و بازخورد شخصی']],
  ['a3', 'adult', 'مکالمه آزاد', '۱۶ سال به بالا', 650000, ['صحبت درباره موضوع‌های روز', 'رفع اشتباه‌های رایج', 'مناسب مصاحبه و سفر']]
];

function seed() {
  const insClass = db.prepare('INSERT OR IGNORE INTO classes (id,grp,name,age,price,points) VALUES (?,?,?,?,?,?)');
  for (const c of CLASSES) insClass.run(c[0], c[1], c[2], c[3], c[4], JSON.stringify(c[5]));

  if (db.prepare('SELECT COUNT(*) n FROM users').get().n === 0) {
    const now = Date.now();
    const insUser = db.prepare('INSERT INTO users (name,email,password_hash,role,created_at) VALUES (?,?,?,?,?)');
    const teacherPw = process.env.TEACHER_PASSWORD || '123456';
    const t = insUser.run('زهرا اسدی', 'zahra@demo.ir', hashPassword(teacherPw), 'teacher', now).lastInsertRowid;
    const s = insUser.run('دانش‌آموز نمونه', 'student@demo.ir', hashPassword('123456'), 'student', now).lastInsertRowid;
    db.prepare('INSERT INTO bookings (user_id,class_id,day,time,status,created_at) VALUES (?,?,?,?,?,?)').run(s, 't2', 0, '17:00', 'confirmed', now);
    db.prepare('INSERT INTO homework (student_id,teacher_id,title,body,created_at) VALUES (?,?,?,?,?)')
      .run(s, t, 'واژه‌های درس اول', '۱۰ واژه جدید را در جمله بنویس.', now);
  }
}
seed();

module.exports = { db, hashPassword, verifyPassword };
