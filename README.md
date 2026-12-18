# سایت کلاس زبان زهرا اسدی

پروژه درس وب: سامانه‌ای برای معرفی کلاس‌های زبان انگلیسی، ثبت‌نام دانش‌آموز، رزرو جلسه، آزمون تعیین سطح و مدیریت تکلیف.
فرانت‌اند با HTML/CSS/JavaScript و بک‌اند با Node.js (Express) و دیتابیس SQLite نوشته شده است.

## اجرا

نیازمندی: Node.js نسخه ۲۲.۵ یا بالاتر (SQLite داخلی Node استفاده شده، پس چیزی غیر از Express نصب نمی‌شود).

```bash
npm install
npm start
```

بعد از اجرا، آدرس http://localhost:3000 را در مرورگر باز کنید. دیتابیس (`data.sqlite`) در اولین اجرا خودکار ساخته و با داده نمونه پر می‌شود.
اجرای تست‌ها: `npm test`

## حساب‌های نمونه

| نقش | ایمیل | رمز |
|---|---|---|
| مدرس | zahra@demo.ir | 123456 |
| دانش‌آموز | student@demo.ir | 123456 |

ثبت‌نام جدید همیشه نقش دانش‌آموز می‌سازد. نقش مدرس فقط از طریق دیتابیس تعریف می‌شود.

## به‌روزرسانی طراحی

- صفحهٔ نخست با تصویرهای واقعی آموزشی از Unsplash و چیدمان واکنش‌گرا بازطراحی شده است.
- تصاویر از اینترنت بارگذاری می‌شوند؛ برای نمایش آن‌ها هنگام ارائه، اتصال اینترنت لازم است.
- تصاویر صرفاً نمونهٔ فضای آموزشی هستند و به‌عنوان تصویر واقعی مدرس یا آموزشگاه معرفی نشده‌اند.

## امکانات

**بازدیدکننده:** صفحه اصلی، فهرست کلاس‌ها با فیلتر سنی، آزمون تعیین سطح (۱۰ سؤال)، فرم تماس.

**دانش‌آموز:** ثبت‌نام و ورود، رزرو جلسه از زمان‌های خالی (زمان پرشده غیرفعال است)، لغو رزرو، دیدن تکلیف‌ها و علامت‌زدن انجام‌شده‌ها، ذخیره سطح آزمون.

**مدرس:** تأیید یا لغو رزرو، فهرست دانش‌آموزان با سطح و تعداد رزرو، ثبت تکلیف برای هر دانش‌آموز، خواندن پیام‌های فرم تماس.

## ساختار پروژه

```
server.js        سرور و API
db.js            ساخت جدول‌ها، رمزنگاری رمز عبور، داده اولیه
test.js          تست خودکار API (۷ گروه تست)
public/index.html  رابط کاربری (تک‌صفحه‌ای با مسیریابی hash)
```

## نمودار دیتابیس (ER)

```mermaid
erDiagram
    users ||--o{ sessions : "دارد"
    users ||--o{ bookings : "رزرو می‌کند"
    users ||--o{ homework : "دریافت می‌کند (student_id)"
    users ||--o{ homework : "ثبت می‌کند (teacher_id)"
    users ||--o| placement_results : "نتیجه آزمون"
    classes ||--o{ bookings : "برای"
    users { int id PK
            text name
            text email UK
            text password_hash
            text role "student | teacher"
            int created_at }
    sessions { text token PK
               int user_id FK
               int expires_at }
    classes { text id PK
              text grp "teen | adult"
              text name
              text age
              int price
              text points }
    bookings { int id PK
               int user_id FK
               text class_id FK
               int day "0 تا 4"
               text time
               text status "pending | confirmed | cancelled"
               int created_at }
    homework { int id PK
               int student_id FK
               int teacher_id FK
               text title
               text body
               int done
               int created_at }
    placement_results { int user_id PK
                        int score
                        int created_at }
    messages { int id PK
               text name
               text email
               text body
               int created_at }
```

نسخه متنی (اگر Mermaid نمایش داده نشد):

```
users (id, name, email*, password_hash, role, created_at)
 ├─< sessions (token, user_id→users, expires_at)
 ├─< bookings (id, user_id→users, class_id→classes, day, time, status, created_at)
 ├─< homework (id, student_id→users, teacher_id→users, title, body, done, created_at)
 └─1 placement_results (user_id→users, score, created_at)
classes (id, grp, name, age, price, points)
messages (id, name, email, body, created_at)      * یکتا
```

قید مهم: یک ایندکس یکتای جزئی روی `bookings(day, time)` برای رزروهای غیرلغوشده تعریف شده است. به همین دلیل حتی اگر دو نفر همزمان یک ساعت را بگیرند، دیتابیس فقط یکی را می‌پذیرد.

## API

| روش | آدرس | دسترسی | کار |
|---|---|---|---|
| GET | /api/state | همه | داده‌های صفحه بر اساس نقش |
| POST | /api/register | همه | ثبت‌نام دانش‌آموز |
| POST | /api/login | همه | ورود |
| POST | /api/logout | وارد شده | خروج |
| POST | /api/bookings | دانش‌آموز | ثبت رزرو |
| POST | /api/bookings/:id/cancel | صاحب رزرو یا مدرس | لغو رزرو |
| POST | /api/bookings/:id/confirm | مدرس | تأیید رزرو |
| POST | /api/homework | مدرس | ثبت تکلیف |
| POST | /api/homework/:id/done | دانش‌آموز | علامت انجام‌شده |
| POST | /api/placement | همه | تصحیح آزمون در سرور |
| POST | /api/contact | همه | ثبت پیام |

## نکات امنیتی که رعایت شده

- رمز عبور با `scrypt` و salt تصادفی ذخیره می‌شود، نه به‌صورت متن ساده.
- نشست با توکن تصادفی در کوکی `HttpOnly` و `SameSite=Lax` نگه داشته می‌شود.
- همه کوئری‌ها پارامتری‌اند (ایمنی در برابر SQL Injection) و خروجی صفحه escape می‌شود (ایمنی در برابر XSS).
- کنترل دسترسی بر اساس نقش در سرور انجام می‌شود، نه فقط در رابط کاربری.
- کلید پاسخ آزمون فقط در سرور است و تصحیح هم همان‌جا انجام می‌شود.
- ورود با بیش از ۱۰ تلاش ناموفق در ۱۰ دقیقه موقتاً مسدود می‌شود.
- برای انتشار واقعی: `NODE_ENV=production` را تنظیم کنید و پشت HTTPS قرار بدهید. رمز مدرس را هم با `TEACHER_PASSWORD` در اولین اجرا عوض کنید.

## نکته برای ارائه دانشگاهی

برای نمایش پنل‌ها از حساب‌های نمونهٔ بالا استفاده کنید. ابتدا با حساب مدرس وارد شوید و رزروها، فهرست زبان‌آموزان و ثبت تکلیف را نشان دهید؛ سپس با حساب دانش‌آموز، رزرو جلسه و آزمون تعیین سطح را اجرا کنید. قیمت‌ها، پیام‌ها و نظرات فعلی داده‌های نمایشی‌اند و پیش از استفادهٔ واقعی باید با اطلاعات تأییدشده جایگزین شوند.

## محدودیت‌های شناخته‌شده

- زمان‌های خالی ثابت‌اند (شنبه تا چهارشنبه، چهار ساعت در روز). مدرس هنوز نمی‌تواند آن‌ها را از پنل تغییر بدهد.
- پرداخت آنلاین و ارسال ایمیل پیاده‌سازی نشده است.
- قیمت‌ها و نظرات دانش‌آموزان نمونه‌اند.
