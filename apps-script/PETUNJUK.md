# Menyambungkan Onthel ke Google Sheet (database + email otomatis)

Tanpa langkah ini website tetap jalan dalam **mode lokal** (data hanya di browser, kata sandi contoh `admin123` / `ceo123`).
Untuk dipakai sungguhan, ikuti langkah berikut.

1. Buka https://sheets.google.com → buat spreadsheet kosong (nama bebas, mis. "Onthel Data").
2. Menu **Extensions → Apps Script**. Hapus isi file, tempel seluruh isi `Code.gs`.
3. Di bagian atas `Code.gs`, ubah:
   - `OWNER_EMAIL` → email Onthel
   - `ADMIN_PASSWORD` → kata sandi admin (bisa mengubah). **Wajib diganti**, jangan diawali "GANTI".
   - `VIEWER_PASSWORD` → kata sandi manajemen/CEO (hanya melihat). **Wajib diganti.**
4. Klik **Save**, lalu **Deploy → New deployment → Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Deploy, setujui izin (Spreadsheet + Gmail), salin URL yang berakhiran `/exec`.
5. Buka `config.js`, isi `API_URL: "URL-/exec-tadi"`. Upload ulang ke hosting.
6. Sheet **Produk** dan **Penjualan** dibuat otomatis saat pertama dipakai.

## Cara pakai
- `admin.html` → masuk dengan kata sandi admin (ubah produk, catat penjualan, ubah status) atau kata sandi manajemen (hanya lihat).
- Ubah harga/status/stok produk → katalog di website ikut berubah (maks. ±1 menit atau saat halaman dimuat ulang).
- Pesanan dari website masuk otomatis ke tab Penjualan dan mengurangi stok; email bukti dikirim ke pembeli.
- Penjualan offline: tombol **Catat penjualan**.

## Penting
- Setiap mengubah `Code.gs`: **Deploy → Manage deployments → Edit → Version: New version → Deploy** (URL tetap sama).
- Kolom gambar produk berisi path/URL (mis. `assets/excelsa-10.jpg`), bukan unggah file.
- Kuota email Gmail biasa ±100/hari.
- Jangan bagikan kata sandi lewat chat/publik. Link admin sebaiknya tidak dipromosikan.

## Pembaruan: info produk, atur stok, sembunyikan produk
- Tempel ulang `Code.gs` lalu **Deploy → Manage deployments → Edit → New version → Deploy**.
- Kolom **Deskripsi** dan **Tampil** otomatis ditambahkan di sheet Produk (data lama tetap aman, produk lama tetap tampil).
- Tombol **Stok** di tab Produk: tambah (restock), kurangi, atau atur jumlah akhir. Memakai selisih, jadi aman walau ada pesanan masuk bersamaan.
- Produk berstatus Habis yang di-restock otomatis kembali Tersedia.
- Produk yang "disembunyikan" hilang dari website dan tidak bisa dipesan online, tapi tetap ada di admin.
