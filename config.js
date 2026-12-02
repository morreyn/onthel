// Pengaturan bersama website pelanggan (index.html) dan panel admin (admin.html).
window.ONTHEL_CONFIG = {
  // URL web app Google Apps Script (berakhiran /exec). Lihat apps-script/PETUNJUK.md.
  // Kosong = MODE LOKAL: katalog, penjualan, dan akun admin hanya tersimpan di browser ini (untuk mencoba).
  API_URL: "https://script.google.com/macros/s/AKfycbwUwul23WDaHWOkiQnWqGhKUjUIO6kpJoXIjr8hgPRvHgk1onq9xcrWh7GYSF0Xs_oyZA/exec",

  // Minimal belanja untuk gratis ongkir dan ongkos kirim flat (rupiah). Samakan dengan apps-script/Code.gs.
  FREE_SHIPPING_MIN: 150000,
  SHIPPING_FEE: 12000,

  // Kata sandi contoh untuk MODE LOKAL saja. Di mode asli, kata sandi diatur di apps-script/Code.gs.
  LOCAL_PASSWORDS: { admin: "admin123", viewer: "manajemen123" },
};
