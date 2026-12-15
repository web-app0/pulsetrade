# Blueprint Produk & Master Context: PulseTrade

---
## ZONA ATAS: SPESIFIKASI KEBUTUHAN PRODUK (BLUEPRINT AWAL)

### 1. Nama Projek & Problem Statement
- **Nama Aplikasi:** **PulseTrade** (*"Track Your Trades. Understand Your Growth."*)
- **Masalah yang Diselesaikan:**
  Trader ritel sering kesulitan mencatat hasil profit/loss harian secara konsisten karena aplikasi jurnal trading konvensional terlalu rumit, penuh kolom teknis yang membingungkan, lambat dibuka di HP, dan datanya hilang saat berganti perangkat.
- **Solusi:**
  Web App jurnal trading **Progressive Web App (PWA)** yang fokus pada pencatatan cepat (*Nominal, Profit/Loss, Tanggal*), visualisasi kalender harian berwarna, analitik perkembangan profit, tampilan estetis beranimasi tinggi (Dark Aurora & Light Mode), sinkronisasi cloud aman lewat **Supabase**, serta dapat di-install langsung melalui Chrome menggunakan ikon resmi **`logo pulse trade.jpeg`**.

---

### 2. Peran Pengguna
| Peran | Hak Akses & Aktivitas |
| :--- | :--- |
| **Trader (Pengguna Akun)** | Daftar/Masuk dengan Username + PIN 6 digit, mencatat hasil trading (Profit/Loss), mengedit atau menghapus riwayat harian, melihat kalender & analitik performa, mengganti mata uang (`IDR`/`USD`), mengganti tema (`Dark`/`Light`), serta melakukan Backup/Restore data (JSON/CSV). |

---

### 3. Arsitektur & Lingkungan Kerja
- **Tipe Arsitektur:** **Modular Static Web App + PWA** terhubung langsung ke **Supabase BaaS (Auth + PostgreSQL + RLS)** — ringan, bebas error build rumit, dan langsung siap deploy ke Vercel / Netlify / Cloudflare Pages / GitHub Pages (HTTPS wajib untuk instalasi PWA di Chrome).
- **Struktur Berkas Rencana:**
  - `index.html` — Kerangka antarmuka responsif (Mobile-First + proporsional di Desktop) & pengaitan PWA.
  - `css/styles.css` — Sistem desain Glassmorphism Aurora (Dark & Light Mode), micro-interactions, dan keyframe animasi.
  - `js/config.js` — Konfigurasi URL & Anon Key Supabase (dapat juga diisi lewat layar Setup Koneksi di UI).
  - `js/supabaseClient.js` — Inisialisasi klien Supabase, autentikasi Username+PIN, serta query Search, Filter, Pagination & ID sekuensial.
  - `js/stateCache.js` — In-memory client caching, Optimistic UI, dan invalidasi otomatis antar menu agar perpindahan tab instan (0 detik).
  - `js/charts.js` — Renderer grafik SVG animasi (sparkline header, mini donut Win Rate, dan area chart Perkembangan Profit interaktif).
  - `js/app.js` — Pengendali navigasi antar layar (Calendar, Daily Detail, Add/Edit Trade, Success Animation, Analytics, Settings) & export/import backup.
  - `manifest.json` & `sw.js` — Konfigurasi PWA & Service Worker agar bisa di-install dari Chrome dan menyimpan aset statis.
  - `icons/` — Ikon PNG berbagai ukuran (`192x192`, `512x512`, `apple-touch-icon`) hasil konversi resmi dari `logo pulse trade.jpeg`.
  - `supabase-setup.sql` — Skrip SQL idempoten untuk membuat tabel, indeks, fungsi ID sekuensial, dan Row Level Security (RLS) di Supabase.

---

### 4. Alur Kerja Aplikasi (User Flow)
1. **Onboarding & Login Akun:**
   - Jika kredensial Supabase belum diisi, aplikasi menampilkan layar **Hubungkan Supabase** (input Project URL & Anon Key dengan panduan singkat).
   - Pengguna masuk/daftar menggunakan **Username + PIN 6 digit** (tanpa perlu verifikasi email).
2. **Dashboard / Calendar (Layar Utama):**
   - Menampilkan kartu hero **Net Profit** (sesuai periode terpilih), persentase pertumbuhan, dan animasi sparkline.
   - Tab filter periode (`Monthly`, `Weekly`, `Daily`, `All`) memperbarui metrik dan data melalui query backend & cache.
   - Kalender interaktif menandai hari **Profit** (hijau emerald), **Loss** (merah rose), dan hari terpilih (glow ungu).
   - Grid 3 kolom kompak di bawah kalender menampilkan **Total Profit**, **Total Loss**, dan **Win Rate**.
3. **Detail Harian:**
   - Mengetuk tanggal di kalender membuka halaman **Detail Harian** berisi total bersih hari itu + daftar **Riwayat Trading**.
   - Setiap item riwayat memiliki tombol menu `⋮` untuk **Edit** atau **Hapus** transaksi.
   - Tombol **+ Tambah Hasil** membuka form dengan tanggal tersebut otomatis terpilih.
4. **Tambah / Edit Hasil Trading & Layar Sukses:**
   - Pengguna mengisi nominal, memilih **Profit** atau **Loss**, dan memastikan tanggal.
   - Menekan **Simpan Hasil** mengirim data ke Supabase, memperbarui cache secara optimistik, lalu memutar layar animasi **Berhasil Disimpan!** dengan tombol **Kembali ke Dashboard**.
5. **Analytics:**
   - Menampilkan filter (`Harian`, `Mingguan`, `Bulanan`, `Semua`), kartu grid 2x2 (**Total Profit**, **Total Loss**, **Net Profit**, **Win Rate**), serta grafik area **Perkembangan Profit**.
6. **Pengaturan:**
   - Mengganti mata uang tampilan (**IDR** / **USD**), mengunduh/memulihkan **Backup Data** (CSV / JSON), mengganti **Mode Tampilan** (**Dark** / **Light**), melihat **Tentang Aplikasi** + tombol **Install PWA**, dan **Keluar Akun**.

---

### 5. Desain Basis Data (Supabase PostgreSQL)
*Seluruh nama tabel dan kolom dirancang bersih tanpa karakter garis bawah (`_`).*

#### Tabel 1: `profiles`
Menyimpan preferensi akun trader yang terhubung ke `auth.users`.

| Nama Kolom | Tipe Data | Keterangan & Contoh Isi |
| :--- | :--- | :--- |
| `id` | `uuid` (PK, FK ke `auth.users.id`) | ID unik user Supabase (`a1b2c3d4-...`) |
| `username` | `text` (Unique, Not Null) | Nama akun trader (`rois`) |
| `currency` | `text` (Default `'USD'`) | Preferensi mata uang (`'USD'` atau `'IDR'`) |
| `theme` | `text` (Default `'dark'`) | Mode tampilan (`'dark'` atau `'light'`) |
| `createdat` | `timestamptz` | Waktu akun dibuat (`2026-12-15T09:00:00Z`) |

#### Tabel 2: `trades`
Menyimpan seluruh catatan hasil trading harian.

| Nama Kolom | Tipe Data | Keterangan & Contoh Isi |
| :--- | :--- | :--- |
| `id` | `uuid` (PK, Default `gen_random_uuid()`) | Primary key transaksi |
| `userid` | `uuid` (FK ke `auth.users.id`, Not Null) | Pemilik transaksi untuk isolasi RLS |
| `tradecode` | `text` (Not Null) | Kode unik sekuensial otomatis (`PT-202612-001`) |
| `tradetype` | `text` (Check `'profit' \| 'loss'`) | Jenis hasil (`'profit'` atau `'loss'`) |
| `amount` | `numeric(18,2)` (Check `> 0`) | Nominal hasil trading positif (`100.00`) |
| `tradedate` | `date` (Not Null) | Tanggal trading (`2026-12-15`) |
| `tradetime` | `text` (Not Null) | Jam pencatatan (`14:32`) |
| `createdat` | `timestamptz` (Default `now()`) | Timestamp pencatatan |

- **Keamanan RLS (Row Level Security):** Kedua tabel mengaktifkan RLS dengan kebijakan `auth.uid() = id` (untuk `profiles`) dan `auth.uid() = userid` (untuk `trades`), sehingga data antar akun tidak pernah bocor.

---

### 6. Aturan Validasi & Logika Khusus
1. **Catatan Integritas Keamanan Login PIN Tanpa Verifikasi Email:**
   - Menyimpan PIN polos di tabel database publik tanpa autentikasi resmi berisiko membocorkan seluruh data trading pengguna lewat API publik Supabase.
   - **Solusi Aman:** Form Login/Daftar tetap sederhana memakai **Username + PIN 6 digit** (tanpa input email dan tanpa verifikasi email), namun di balik layar aplikasi menggunakan **Supabase Auth** (`username@pulsetrade.local` + derivasi kredensial PIN ter-salt) dengan pengaturan *Confirm Email* dimatikan di Supabase Dashboard. Hasilnya: pengalaman login instan ala PIN tetap tercapai sambil mempertahankan proteksi RLS tingkat database.
2. **Validasi Input Transaksi:**
   - Nominal harus angka valid `> 0` (tidak menerima nilai negatif atau nol).
   - Tipe hasil wajib dipilih (`profit` atau `loss`).
   - Tanggal wajib terisi format tanggal valid (`YYYY-MM-DD`).
3. **Penomoran Sekuensial Anti-Tabrakan:**
   - Setiap entitas transaksi baru otomatis dibuatkan `tradecode` berformat `PT-YYYYMM-XXX` (contoh: `PT-202612-001`) dengan membaca nomor urut `MAX + 1` per user pada bulan berjalan melalui fungsi database/backend serta constraint `UNIQUE (userid, tradecode)`.
4. **Search, Filter & Pagination di Backend:**
   - Filter periode (`Monthly`, `Weekly`, `Daily`, `All`), filter tanggal harian, dan pengambilan daftar riwayat dengan `limit` & `offset` dijalankan langsung melalui query Supabase, dikombinasikan dengan **Client-Side In-Memory Cache** & **Optimistic UI**.
5. **Logika Mata Uang (`IDR` vs `USD`):**
   - Mengganti mata uang di Pengaturan mengubah simbol, pemisah ribuan, dan jumlah desimal tampilan (`$` dengan 2 desimal untuk USD, `Rp` tanpa desimal pecah untuk IDR) sesuai opsi yang disetujui.
6. **PWA & Logo Resmi:**
   - Mengonversi `logo pulse trade.jpeg` menjadi ikon PWA resmi (`192x192`, `512x512`, `180x180` PNG), mendaftarkan `manifest.json` + `sw.js`, dan menyediakan tombol pemicu instalasi jika browser mendukung `beforeinstallprompt`.

---

### 7. Rencana Antarmuka (UI & Animasi)
Mengadopsi penuh estetika **Dark Aurora Glassmorphism** dari gambar referensi (serta varian **Clean Light Mode** yang harmonis), dengan micro-interactions dan ikon SVG vektor tajam (bebas emoji berlebihan):
1. **Layar Login / Daftar Akun** — Kartu glassmorphism tengah dengan logo PulseTrade, input Username & 6 kotak PIN interaktif.
2. **Tab Calendar (Beranda)** — Header brand + avatar ke Pengaturan, kartu Hero Net Profit + sparkline animasi, tab filter periode dengan indikator geser, kalender bulanan dengan highlight hari Profit/Loss/Selected, grid 3 metrik bawah, dan Floating Bottom Navbar (`Calendar`, `Analytics`, `+ Add`).
3. **Halaman Detail Harian** — Header tanggal, kartu Total Hari Ini + sparkline, daftar Riwayat Trading dengan menu aksi `⋮` (Edit / Hapus), dan tombol `+ Tambah Hasil`.
4. **Halaman Tambah / Edit Hasil Trading** — Ikon nadi 3D berdenyut (*pulse animation*), input nominal besar, tombol toggle Profit (emerald) / Loss (rose), pemilih tanggal, dan tombol Simpan dengan proteksi anti-tombol macet.
5. **Layar Konfirmasi Sukses** — Animasi ikon centang kaca 3D + partikel konfeti + tombol Kembali ke Dashboard.
6. **Tab Analytics** — Filter periode (`Harian`, `Mingguan`, `Bulanan`, `Semua`), grid 2x2 kartu metrik dengan mini donut Win Rate, dan grafik area **Perkembangan Profit** interaktif dengan tooltip.
7. **Halaman Pengaturan** — Pilihan kartu **IDR** / **USD**, menu **Backup Data** (Download CSV / JSON & Restore JSON), **Tentang Aplikasi** (Versi + status PWA), switch **Light / Dark Mode**, dan **Keluar Akun**.
8. **Responsif HP & Desktop:** Di layar HP tampil penuh seperti aplikasi native; di layar Desktop tampil rapi di tengah dengan bingkai dashboard proporsional/adaptif agar nyaman dilihat di layar lebar tanpa merusak tata letak kartu.

---

### 8. Kriteria Pengujian (Checklist Verifikasi Pengguna)
- [ ] Daftar & Login memakai Username + PIN 6 digit berhasil masuk tanpa verifikasi email.
- [ ] Menambah transaksi Profit/Loss muncul di layar konfirmasi animasi *"Berhasil Disimpan!"* dan langsung memperbarui Kalender, Detail Harian, serta Analytics tanpa perlu refresh manual.
- [ ] Mengedit dan menghapus transaksi lewat ikon `⋮` di Detail Harian mengubah total harian & kalender secara sinkron.
- [ ] Filter periode (`Monthly/Bulanan`, `Weekly/Mingguan`, `Daily/Harian`, `All/Semua`) mengubah angka metrik dan grafik di Dashboard maupun Analytics.
- [ ] Ganti mata uang (`IDR` <-> `USD`) dan ganti tema (`Dark` <-> `Light`) tersimpan di akun Supabase dan langsung berubah.
- [ ] Export Backup (JSON & CSV) berhasil mengunduh file data trading asli.
- [ ] Aplikasi dapat di-install lewat Chrome (ikon PWA muncul sesuai `logo pulse trade.jpeg`).

---
## ZONA BAWAH: MASTER CONTEXT & LOGIKA SISTEM TERKINI (LIVING CONTEXT)

- **Status Arsitektur & Lingkungan Aktif:**
  **v1.1.0 (Auto-Login Tanpa Layar Login).** Modular Static Web App + PWA (`index.html`, `css/styles.css`, `js/config.js`, `js/supabaseClient.js`, `js/stateCache.js`, `js/charts.js`, `js/app.js`, `manifest.json`, `sw.js`, `icons/*`, `supabase-setup.sql`) terhubung ke Supabase menggunakan **Anonymous Auth (`signInAnonymously`)** + PostgreSQL RLS.
- **Skema Kolom Database Terkini yang Sedang Berjalan:**
  - `profiles`: `id`, `username` (default otomatis `Trader-<6char>`), `currency`, `theme`, `createdat`
  - `trades`: `id`, `userid`, `tradecode`, `tradetype`, `amount`, `tradedate`, `tradetime`, `createdat`
  - Fungsi RPC PostgreSQL: `generatetradecode(prefixinput)`, `getperiodsummary(startdate, enddate)`
- **Logika Bisnis & Formula Hitung yang Berlaku Saat Ini:**
  - **Alur Masuk Otomatis (Tanpa Halaman Login):** Aplikasi langsung memeriksa sesi Supabase atau membuat sesi anonim (`signInAnonymously()`) secara otomatis dan langsung membuka **Dashboard Calendar** sambil mempertahankan proteksi RLS (`auth.uid()`).
  - `Total Profit` = SUM(`amount`) di mana `tradetype = 'profit'` pada periode filter (`getperiodsummary`).
  - `Total Loss` = SUM(`amount`) di mana `tradetype = 'loss'` pada periode filter (`getperiodsummary`).
  - `Net Profit` = `Total Profit` - `Total Loss`.
  - `Win Rate (%)` = ROUND((Jumlah transaksi `'profit'` / Total jumlah transaksi) * 100).
  - `Persentase Pertumbuhan` = (`Net Profit` / (`Total Profit` + `Total Loss`)) * 100 (atau `0%` jika belum ada transaksi).
  - `tradecode` otomatis: `PT-YYYYMM-XXX` per user melalui `generatetradecode` dengan `pg_advisory_xact_lock` + constraint unik.
- **Log Pembaruan Resmi:**
  - *v1.0.0:* Implementasi awal seluruh layar UI, grafik SVG, Supabase RLS, Backup/Restore JSON & CSV, serta Chrome PWA.
  - *v1.1.0:* Penghapusan halaman Login wajib; diganti dengan Auto-Login Instan (`ensureAnonymousSession`) tanpa verifikasi/halaman login, penyesuaian layar retry koneksi (`viewConnect`), dan tombol Reset Sesi di Pengaturan dengan pengingat Backup JSON.
