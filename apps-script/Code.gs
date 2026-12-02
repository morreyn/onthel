/**
 * Onthel — backend toko (Google Apps Script + Google Sheet)
 *
 * - Katalog produk (sheet "Produk") dibaca website pelanggan.
 * - Pesanan online masuk ke sheet "Penjualan" + email bukti PDF ke pembeli.
 * - Panel admin (admin.html): kelola produk, catat penjualan, lihat dashboard.
 *   Kata sandi ADMIN = bisa mengubah. Kata sandi MANAJEMEN = hanya melihat.
 *
 * Pasang: Extensions > Apps Script di Google Sheet, tempel file ini, ubah kata sandi di bawah,
 * lalu Deploy > Web app (Execute as: Me, Who has access: Anyone). Petunjuk: PETUNJUK.md
 */

// ====== PENGATURAN ======
var STORE_NAME = "Onthel Coffee";
var OWNER_EMAIL = "";                      // opsional: salinan setiap pesanan online dikirim ke sini
var FREE_SHIPPING_MIN = 150000;            // samakan dengan config.js
var SHIPPING_FEE = 12000;                  // samakan dengan config.js
var ADMIN_PASSWORD = "admin123";        // WAJIB diganti: akses penuh (ubah produk, catat penjualan)
var VIEWER_PASSWORD = "manajemen123";   // WAJIB diganti: hanya melihat dashboard (CEO / manajemen)
var MAX_ORDERS_PER_EMAIL_PER_HOUR = 5;
// ========================

var SHEET_PRODUCTS = "Produk";
var SHEET_SALES = "Penjualan";
var PRODUCT_HEADERS = ["ID", "Nama", "Harga", "Stok", "Status", "Gambar", "Catatan", "Diubah", "Deskripsi", "Tampil"];
var SALES_HEADERS = ["ID", "Waktu", "Sumber", "Nama", "Email", "Telepon", "Alamat", "Ringkasan", "Subtotal", "Ongkir", "Total", "Metode", "Status", "Contoh", "Catatan", "ItemsJSON"];
var STATUSES = ["tersedia", "habis", "preorder"];
var SALE_STATUSES = ["paid", "pending", "cancelled"];
var PAYMENTS = ["Tunai", "QRIS", "Transfer Bank BCA", "Lainnya"];
var DEFAULT_PRODUCTS = [
  ["excelsa-10", "Excelsa 10 g", 7000, 199, "tersedia", "assets/excelsa-10.jpg", "Siap Sekali Seduh"]
];

/* ============================== ENTRY POINT ============================== */

function doGet(e) {
  try {
    var action = e && e.parameter && e.parameter.action;
    if (action === "products") return json_({ ok: true, products: productsCached_().filter(function (p) { return p.visible; }) });
    return json_({ ok: true, service: "onthel-api" });
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: String(err.message || err) });
  }
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var action = body.action || "order";

    if (action === "order") return json_(withLock_(function () { return handleOrder_(body.order || body); }));

    var role = roleOf_(body.password);
    if (action === "login") return json_({ ok: true, role: role });
    if (action === "data") return json_({ ok: true, role: role, products: readProducts_(), sales: readSales_() });

    if (role !== "admin") throw new Error("Akun manajemen hanya bisa melihat data.");
    return json_(withLock_(function () { return handleAdmin_(action, body); }));
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: String(err.message || err) });
  }
}

/* ============================== UTIL ============================== */

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function str_(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
}

function int_(v, min, max) {
  var n = Math.floor(Number(v));
  if (!isFinite(n) || n < min || n > max) return null;
  return n;
}

function esc_(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

function rupiah_(n) {
  return "Rp " + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function slug_(name) {
  return str_(name, 40).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "produk";
}

function roleOf_(password) {
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get("loginfail") || 0);
  if (fails >= 20) throw new Error("Terlalu banyak percobaan masuk. Coba lagi 10 menit lagi.");
  var pw = String(password || "");
  var adminSet = ADMIN_PASSWORD.indexOf("GANTI") !== 0;
  var viewerSet = VIEWER_PASSWORD.indexOf("GANTI") !== 0;
  if (!adminSet && !viewerSet) throw new Error("Kata sandi belum diatur. Ubah ADMIN_PASSWORD dan VIEWER_PASSWORD di Code.gs.");
  if (pw && adminSet && pw === ADMIN_PASSWORD) return "admin";
  if (pw && viewerSet && pw === VIEWER_PASSWORD) return "viewer";
  cache.put("loginfail", String(fails + 1), 600);
  throw new Error("Kata sandi salah.");
}

/* ============================== SHEET ============================== */

function ss_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("Skrip harus dibuat dari dalam Google Sheet (Extensions > Apps Script).");
  return ss;
}

function sheet_(name, headers, textCols) {
  var ss = ss_();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(headers);
    sh.setFrozenRows(1);
    (textCols || []).forEach(function (c) {
      sh.getRange(2, c, Math.max(sh.getMaxRows() - 1, 1), 1).setNumberFormat("@");
    });
  }
  return sh;
}

function productsSheet_() {
  var sh = sheet_(SHEET_PRODUCTS, PRODUCT_HEADERS, [1]);
  // sheet lama (8 kolom) otomatis ditambah kolom Deskripsi & Tampil
  if (sh.getLastColumn() < PRODUCT_HEADERS.length) sh.getRange(1, 1, 1, PRODUCT_HEADERS.length).setValues([PRODUCT_HEADERS]);
  if (sh.getLastRow() < 2) {
    DEFAULT_PRODUCTS.forEach(function (p) { sh.appendRow(p.concat([new Date()])); });
  }
  return sh;
}

function salesSheet_() {
  return sheet_(SHEET_SALES, SALES_HEADERS, [1, 6]);
}

function readProducts_() {
  var rows = productsSheet_().getDataRange().getValues();
  var list = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r[0]) continue;
    list.push({
      id: String(r[0]), name: String(r[1]), price: Number(r[2]) || 0, stock: Number(r[3]) || 0,
      status: STATUSES.indexOf(r[4]) >= 0 ? r[4] : "tersedia", image: String(r[5] || ""), note: String(r[6] || ""),
      description: String(r[8] || ""), visible: String(r[9]).toLowerCase() !== "tidak"
    });
  }
  return list;
}

function productsCached_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get("products");
  if (hit) return JSON.parse(hit);
  var list = readProducts_();
  cache.put("products", JSON.stringify(list), 60);
  return list;
}

function bustCache_() {
  CacheService.getScriptCache().remove("products");
}

function findRow_(sh, id) {
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(id)) return i + 1;
  return -1;
}

function writeProduct_(p) {
  var sh = productsSheet_();
  var row = [p.id, p.name, p.price, p.stock, p.status, p.image, p.note, new Date(), p.description, p.visible ? "ya" : "tidak"];
  var at = findRow_(sh, p.id);
  if (at < 0) sh.appendRow(row);
  else sh.getRange(at, 1, 1, row.length).setValues([row]);
}

function setStock_(id, stock) {
  var sh = productsSheet_();
  var at = findRow_(sh, id);
  if (at > 0) {
    sh.getRange(at, 4).setValue(stock);
    sh.getRange(at, 8).setValue(new Date());
  }
}

function readSales_() {
  var rows = salesSheet_().getDataRange().getValues();
  var list = [];
  for (var i = 1; i < rows.length; i++) {
    var r = rows[i];
    if (!r[0]) continue;
    var items = [];
    try { items = JSON.parse(r[15] || "[]"); } catch (e) { items = []; }
    list.push({
      id: String(r[0]),
      time: r[1] instanceof Date ? r[1].toISOString() : String(r[1]),
      source: String(r[2]),
      customer: { name: String(r[3] || ""), email: String(r[4] || ""), phone: String(r[5] || ""), address: String(r[6] || "") },
      items: items,
      subtotal: Number(r[8]) || 0, shipping: Number(r[9]) || 0, total: Number(r[10]) || 0,
      payment: String(r[11] || ""), status: String(r[12] || "pending"),
      demo: String(r[13]) === "ya", note: String(r[14] || "")
    });
  }
  list.sort(function (a, b) { return a.time < b.time ? 1 : -1; });
  return list;
}

function appendSale_(s) {
  var summary = s.items.map(function (i) { return i.qty + "x " + i.name; }).join(", ");
  salesSheet_().appendRow([
    s.id, new Date(s.time), s.source, s.customer.name, s.customer.email, s.customer.phone, s.customer.address,
    summary, s.subtotal, s.shipping, s.total, s.payment, s.status, s.demo ? "ya" : "", s.note || "", JSON.stringify(s.items)
  ]);
}

/* ============================== LOGIKA PESANAN ============================== */

// Validasi item terhadap sheet Produk (harga & stok dipercaya dari server, bukan dari browser)
function buildItems_(rawItems, products) {
  if (!rawItems || !rawItems.length || rawItems.length > 20) throw new Error("Pesanan kosong.");
  var want = {};
  rawItems.forEach(function (i) {
    var qty = int_(i.qty, 1, 9999);
    if (qty == null) throw new Error("Jumlah tidak valid.");
    want[String(i.id)] = (want[String(i.id)] || 0) + qty;
  });
  var items = [];
  Object.keys(want).forEach(function (id) {
    var p = products.filter(function (x) { return x.id === id; })[0];
    if (!p) throw new Error("Produk tidak ditemukan. Muat ulang halaman lalu coba lagi.");
    if (p.status === "habis") throw new Error(p.name + " sedang habis.");
    if (p.status === "tersedia" && want[id] > p.stock) throw new Error("Stok " + p.name + " tinggal " + p.stock + ".");
    items.push({ id: p.id, name: p.name, qty: want[id], price: p.price });
  });
  return items;
}

function moveStock_(items, products, dir) {
  items.forEach(function (i) {
    var p = products.filter(function (x) { return x.id === i.id; })[0];
    if (p && p.status === "tersedia") setStock_(p.id, Math.max(0, p.stock + dir * i.qty));
  });
}

function sumItems_(items) {
  return items.reduce(function (s, i) { return s + i.qty * i.price; }, 0);
}

function handleOrder_(o) {
  var email = str_(o.customer && o.customer.email, 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Email tidak valid.");

  var cache = CacheService.getScriptCache();
  var key = "rl_" + Utilities.base64EncodeWebSafe(email);
  var n = Number(cache.get(key) || 0);
  if (n >= MAX_ORDERS_PER_EMAIL_PER_HOUR) throw new Error("Terlalu banyak pesanan, coba lagi nanti.");

  var products = readProducts_();
  var items = buildItems_(o.items, products.filter(function (p) { return p.visible; }));
  var subtotal = sumItems_(items);
  var shipping = subtotal >= FREE_SHIPPING_MIN ? 0 : SHIPPING_FEE;

  var sale = {
    id: str_(o.id, 30).replace(/[^A-Za-z0-9\-]/g, "") || "ONTH-" + new Date().getTime().toString(36).toUpperCase(),
    time: new Date().toISOString(),
    source: "online",
    customer: { name: str_(o.customer.name, 80), email: email, phone: str_(o.customer.phone, 20), address: str_(o.customer.address, 300) },
    items: items, subtotal: subtotal, shipping: shipping, total: subtotal + shipping,
    payment: o.method === "bank" ? "Transfer Bank BCA" : "QRIS",
    status: o.status === "paid" ? "paid" : "pending",
    demo: o.demo === true, note: ""
  };

  cache.put(key, String(n + 1), 3600);
  appendSale_(sale);
  moveStock_(items, products, -1);
  bustCache_();

  var emailed = false;
  try {
    sendReceipt_({
      id: sale.id, createdAt: new Date(sale.time), items: items, subtotal: subtotal, shipping: shipping,
      total: sale.total, payment: sale.payment, status: sale.status, demo: sale.demo, customer: sale.customer
    });
    emailed = true;
  } catch (err) {
    console.error("Gagal kirim email: " + err);
  }
  return { ok: true, emailed: emailed };
}

/* ============================== AKSI ADMIN ============================== */

function handleAdmin_(action, b) {
  var products = readProducts_();

  if (action === "saveProduct") {
    var p = b.product || {};
    var name = str_(p.name, 80);
    var price = int_(p.price, 0, 100000000);
    var stock = int_(p.stock, 0, 1000000);
    if (!name) throw new Error("Nama produk wajib diisi.");
    if (price == null) throw new Error("Harga tidak valid.");
    if (stock == null) throw new Error("Stok tidak valid.");
    var rec = {
      id: p.id ? String(p.id) : "", name: name, price: price, stock: stock,
      status: STATUSES.indexOf(p.status) >= 0 ? p.status : "tersedia",
      image: str_(p.image, 300), note: str_(p.note, 120),
      description: str_(p.description, 500), visible: p.visible !== false
    };
    var exists = products.some(function (x) { return x.id === rec.id; });
    if (!exists) {
      var base = slug_(name), id = base, k = 2;
      while (products.some(function (x) { return x.id === id; })) id = base + "-" + k++;
      rec.id = id;
    }
    writeProduct_(rec);
    bustCache_();
    return { ok: true, product: rec };
  }

  if (action === "adjustStock") {
    // pakai selisih (bukan menimpa angka) supaya pesanan yang masuk bersamaan tidak hilang
    var ap = products.filter(function (x) { return x.id === String(b.id); })[0];
    var aq = int_(b.qty, 0, 1000000);
    if (!ap) throw new Error("Produk tidak ditemukan.");
    if (aq == null || ["add", "sub", "set"].indexOf(b.mode) < 0) throw new Error("Jumlah stok tidak valid.");
    var anext = b.mode === "add" ? ap.stock + aq : b.mode === "sub" ? Math.max(0, ap.stock - aq) : aq;
    setStock_(ap.id, anext);
    var astatus = ap.status;
    if (ap.status === "habis" && anext > 0) {
      astatus = "tersedia";
      var psh = productsSheet_();
      psh.getRange(findRow_(psh, ap.id), 5).setValue(astatus);
    }
    bustCache_();
    return { ok: true, stock: anext, status: astatus };
  }

  if (action === "deleteProduct") {
    var sh = productsSheet_();
    var at = findRow_(sh, b.id);
    if (at > 0) sh.deleteRow(at);
    bustCache_();
    return { ok: true };
  }

  if (action === "addSale") {
    var s = b.sale || {};
    var items = buildItems_(s.items, products);
    var ship = int_(s.shipping || 0, 0, 100000000);
    if (ship == null) throw new Error("Ongkir tidak valid.");
    var t = s.time ? new Date(s.time) : new Date();
    if (isNaN(t.getTime())) t = new Date();
    var subtotal = sumItems_(items);
    var sale = {
      id: "MAN-" + new Date().getTime().toString(36).toUpperCase() + Math.floor(Math.random() * 90 + 10),
      time: t.toISOString(), source: "manual",
      customer: { name: str_(s.customerName, 80) || "Pembeli langsung", email: "", phone: "", address: "" },
      items: items, subtotal: subtotal, shipping: ship, total: subtotal + ship,
      payment: PAYMENTS.indexOf(s.payment) >= 0 ? s.payment : "Tunai",
      status: s.status === "pending" ? "pending" : "paid",
      demo: false, note: str_(s.note, 200)
    };
    appendSale_(sale);
    moveStock_(items, products, -1);
    bustCache_();
    return { ok: true, sale: sale };
  }

  if (action === "setSaleStatus") {
    var st = SALE_STATUSES.indexOf(b.status) >= 0 ? b.status : null;
    var ssh = salesSheet_();
    var row = findRow_(ssh, b.id);
    if (row < 0 || !st) throw new Error("Transaksi tidak ditemukan.");
    var current = String(ssh.getRange(row, 13).getValue());
    if (current === "cancelled") throw new Error("Transaksi yang dibatalkan tidak bisa diubah lagi.");
    if (st === "cancelled") {
      var items2 = [];
      try { items2 = JSON.parse(ssh.getRange(row, 16).getValue() || "[]"); } catch (e) { items2 = []; }
      moveStock_(items2, products, +1);
      bustCache_();
    }
    ssh.getRange(row, 13).setValue(st);
    return { ok: true };
  }

  if (action === "deleteSale") {
    var sh2 = salesSheet_();
    var r2 = findRow_(sh2, b.id);
    if (r2 > 0) sh2.deleteRow(r2);
    return { ok: true };
  }

  throw new Error("Aksi tidak dikenal.");
}

/* ============================== EMAIL BUKTI ============================== */

function receiptHtml_(order) {
  var paid = order.status === "paid";
  var when = Utilities.formatDate(order.createdAt, "Asia/Jakarta", "d MMMM yyyy, HH:mm") + " WIB";
  var rows = order.items.map(function (i) {
    return '<tr><td>' + i.qty + '× ' + esc_(i.name) + '</td><td style="text-align:right">' + rupiah_(i.price * i.qty) + '</td></tr>';
  }).join("");
  var note = order.demo
    ? "Ini email contoh dari mode prototipe, bukan bukti pembayaran sungguhan."
    : paid
      ? "Terima kasih, pesananmu akan segera kami proses."
      : "Kami akan memeriksa pembayaranmu sebelum pesanan diproses. Kirim bukti transfer lewat WhatsApp agar lebih cepat.";

  return '<div style="background:#f5f3dc;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#3a1a0a">' +
    '<div style="max-width:520px;margin:0 auto;background:#ffebb8;border-radius:16px;overflow:hidden">' +
    '<div style="background:#351a05;padding:18px 24px;color:#fff;font-size:22px;letter-spacing:1px">Onthel <span style="color:#e08c00;font-style:italic;font-size:15px">bukti pembelian</span></div>' +
    '<div style="padding:24px">' +
    '<h2 style="margin:0 0 6px;font-weight:400;font-size:24px">Halo ' + esc_(order.customer.name) + ',</h2>' +
    '<p style="margin:0 0 16px;color:#6a4630;font-size:14px">Terima kasih sudah memesan kopi Onthel. Berikut bukti pesananmu.</p>' +
    '<table width="100%" style="background:#fff3d1;border-radius:12px;padding:12px 16px;font-size:14px">' +
    '<tr><td style="color:#6a4630">Nomor pesanan</td><td style="text-align:right"><b>#' + esc_(order.id) + '</b></td></tr>' +
    '<tr><td style="color:#6a4630">Tanggal</td><td style="text-align:right">' + when + '</td></tr>' +
    '<tr><td style="color:#6a4630">Metode</td><td style="text-align:right"><b>' + esc_(order.payment) + '</b></td></tr>' +
    '<tr><td style="color:#6a4630">Status</td><td style="text-align:right"><b>' + (paid ? "Lunas • Pembayaran berhasil" : "Menunggu verifikasi pembayaran") + '</b></td></tr></table>' +
    '<p style="margin:20px 0 6px;font-size:11px;letter-spacing:2px;color:#9a5200;font-weight:bold">PESANAN</p>' +
    '<table width="100%" style="font-size:14px">' + rows +
    '<tr><td style="color:#6a4630;padding-top:8px">Subtotal</td><td style="text-align:right;padding-top:8px">' + rupiah_(order.subtotal) + '</td></tr>' +
    '<tr><td style="color:#6a4630">Pengiriman</td><td style="text-align:right">' + (order.shipping === 0 ? "Gratis" : rupiah_(order.shipping)) + '</td></tr>' +
    '<tr><td style="padding-top:8px"><b>Total</b></td><td style="text-align:right;padding-top:8px;font-size:20px"><b>' + rupiah_(order.total) + '</b></td></tr></table>' +
    '<p style="margin:20px 0 6px;font-size:11px;letter-spacing:2px;color:#9a5200;font-weight:bold">DIKIRIM KE</p>' +
    '<div style="font-size:14px;line-height:1.6">' + esc_(order.customer.name) + ' · ' + esc_(order.customer.phone) + '<br>' + esc_(order.customer.address) + '</div>' +
    '<p style="margin:20px 0 0;font-size:13px;color:#6a4630">' + esc_(note) + '</p>' +
    '</div><div style="background:#2a140a;color:#cdbba6;padding:12px 24px;font-size:12px">' + STORE_NAME + ' · Wonosalam · Jombang · Jawa Timur</div></div></div>';
}

function sendReceipt_(order) {
  var html = receiptHtml_(order);
  var pdf = HtmlService.createHtmlOutput(html).getBlob().getAs("application/pdf").setName("Bukti-" + order.id + ".pdf");
  var opts = {
    to: order.customer.email,
    subject: (order.demo ? "[CONTOH] " : "") + "Bukti pesanan Onthel #" + order.id,
    htmlBody: html,
    name: STORE_NAME,
    attachments: [pdf]
  };
  if (OWNER_EMAIL) opts.bcc = OWNER_EMAIL;
  MailApp.sendEmail(opts);
}
