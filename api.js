/* Onthel — klien API (dipakai index.html dan admin.html).
 * Mode asli  : bicara ke web app Google Apps Script (ONTHEL_CONFIG.API_URL).
 * Mode lokal : jika API_URL kosong, semua data disimpan di localStorage browser ini (untuk mencoba). */
(function (global) {
  "use strict";

  var CFG = global.ONTHEL_CONFIG || {};
  var API_URL = CFG.API_URL || "";
  var REMOTE = Boolean(API_URL);
  var FREE_MIN = CFG.FREE_SHIPPING_MIN != null ? CFG.FREE_SHIPPING_MIN : 150000;
  var SHIP_FEE = CFG.SHIPPING_FEE != null ? CFG.SHIPPING_FEE : 12000;
  var PASS = CFG.LOCAL_PASSWORDS || { admin: "admin123", viewer: "ceo123" };

  var K_PRODUCTS = "onthel-products-v1";
  var K_SALES = "onthel-sales-v1";
  var K_CACHE = "onthel-catalog-cache-v1";

  var STATUSES = ["tersedia", "habis", "preorder"];
  var SALE_STATUSES = ["paid", "pending", "cancelled"];
  var PAYMENTS = ["Tunai", "QRIS", "Transfer Bank BCA", "Lainnya"];

  var DEFAULT_PRODUCTS = [
    { id: "excelsa-10", name: "Excelsa 10 g", price: 7000, stock: 199, status: "tersedia", image: "assets/excelsa-10.jpg", note: "Siap Sekali Seduh" },
  ];

  function fail(msg) {
    var e = new Error(msg);
    e.friendly = true; // pesan aman ditampilkan ke pengguna
    return e;
  }

  function read(key, fallback) {
    try {
      var v = JSON.parse(localStorage.getItem(key));
      return v == null ? fallback : v;
    } catch (e) {
      return fallback;
    }
  }
  function write(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* abaikan */ }
  }

  function int(v, min, max) {
    var n = Math.floor(Number(v));
    if (!isFinite(n) || n < min || n > max) return null;
    return n;
  }
  function str(v, max) {
    return String(v == null ? "" : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
  }
  function slug(name) {
    return str(name, 40).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "produk";
  }
  function normProduct(p) {
    return {
      id: String(p.id),
      name: String(p.name),
      price: Number(p.price) || 0,
      stock: Number(p.stock) || 0,
      status: STATUSES.indexOf(p.status) >= 0 ? p.status : "tersedia",
      image: String(p.image || ""),
      note: String(p.note || ""),
      description: String(p.description || ""),
      visible: p.visible !== false,
    };
  }

  /* ---------------------------------------------------------------- MODE LOKAL */
  function lProducts() {
    var list = read(K_PRODUCTS, null);
    if (!Array.isArray(list)) {
      list = DEFAULT_PRODUCTS.slice();
      write(K_PRODUCTS, list);
    }
    return list.map(normProduct);
  }
  function lSales() {
    var s = read(K_SALES, []);
    return Array.isArray(s) ? s : [];
  }
  function lRole(pw) {
    if (pw && pw === PASS.admin) return "admin";
    if (pw && pw === PASS.viewer) return "viewer";
    return null;
  }
  function needAdmin(pw) {
    var r = lRole(pw);
    if (!r) throw fail("Kata sandi salah.");
    if (r !== "admin") throw fail("Akun manajemen hanya bisa melihat data.");
    return r;
  }

  function buildItems(rawItems, products, allowPreorder) {
    if (!Array.isArray(rawItems) || !rawItems.length || rawItems.length > 20) throw fail("Pesanan kosong.");
    var map = {};
    var items = [];
    rawItems.forEach(function (i) {
      var p = products.filter(function (x) { return x.id === String(i.id); })[0];
      var qty = int(i.qty, 1, 9999);
      if (!p) throw fail("Produk tidak ditemukan. Muat ulang halaman lalu coba lagi.");
      if (qty == null) throw fail("Jumlah tidak valid.");
      map[p.id] = (map[p.id] || 0) + qty;
    });
    Object.keys(map).forEach(function (id) {
      var p = products.filter(function (x) { return x.id === id; })[0];
      if (p.status === "habis") throw fail(p.name + " sedang habis.");
      if (p.status === "tersedia" && map[id] > p.stock) throw fail("Stok " + p.name + " tinggal " + p.stock + ".");
      items.push({ id: p.id, name: p.name, qty: map[id], price: p.price });
    });
    return items;
  }
  function takeStock(items, products, dir) {
    items.forEach(function (i) {
      var p = products.filter(function (x) { return x.id === i.id; })[0];
      if (p && p.status === "tersedia") p.stock = Math.max(0, p.stock + dir * i.qty);
    });
  }
  function sum(items) {
    return items.reduce(function (s, i) { return s + i.qty * i.price; }, 0);
  }

  function lOrder(o) {
    var email = str(o.customer && o.customer.email, 120);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail("Email tidak valid.");
    var products = lProducts();
    var items = buildItems(o.items, products.filter(function (x) { return x.visible; }));
    var subtotal = sum(items);
    var shipping = subtotal >= FREE_MIN ? 0 : SHIP_FEE;
    var sale = {
      id: str(o.id, 30).replace(/[^A-Za-z0-9\-]/g, "") || "ONTH-" + Date.now().toString(36).toUpperCase(),
      time: new Date().toISOString(),
      source: "online",
      customer: { name: str(o.customer.name, 80), email: email, phone: str(o.customer.phone, 20), address: str(o.customer.address, 300) },
      items: items,
      subtotal: subtotal,
      shipping: shipping,
      total: subtotal + shipping,
      payment: o.method === "bank" ? "Transfer Bank BCA" : "QRIS",
      status: o.status === "paid" ? "paid" : "pending",
      demo: o.demo === true,
      note: "",
    };
    takeStock(items, products, -1);
    write(K_PRODUCTS, products);
    var sales = lSales();
    sales.unshift(sale);
    write(K_SALES, sales);
    return { ok: true, emailed: false };
  }

  function lHandle(action, b) {
    var pw = b.password;
    if (action === "products") return { ok: true, products: lProducts().filter(function (x) { return x.visible; }) };
    if (action === "order") return lOrder(b.order);
    var role = lRole(pw);
    if (!role) throw fail("Kata sandi salah.");
    if (action === "login") return { ok: true, role: role };
    if (action === "data") return { ok: true, role: role, products: lProducts(), sales: lSales() };
    needAdmin(pw);

    var products = lProducts();
    var sales = lSales();

    if (action === "saveProduct") {
      var p = b.product || {};
      var name = str(p.name, 80);
      var price = int(p.price, 0, 100000000);
      var stock = int(p.stock, 0, 1000000);
      if (!name) throw fail("Nama produk wajib diisi.");
      if (price == null) throw fail("Harga tidak valid.");
      if (stock == null) throw fail("Stok tidak valid.");
      var status = STATUSES.indexOf(p.status) >= 0 ? p.status : "tersedia";
      var rec = { id: p.id ? String(p.id) : "", name: name, price: price, stock: stock, status: status, image: str(p.image, 300), note: str(p.note, 120), description: str(p.description, 500), visible: p.visible !== false };
      var idx = products.map(function (x) { return x.id; }).indexOf(rec.id);
      if (idx < 0) {
        var base = slug(name), id = base, n = 2;
        while (products.some(function (x) { return x.id === id; })) id = base + "-" + n++;
        rec.id = id;
        products.push(rec);
      } else {
        products[idx] = rec;
      }
      write(K_PRODUCTS, products);
      return { ok: true, product: rec };
    }
    if (action === "adjustStock") {
      var q = int(b.qty, 0, 1000000);
      var sp = products.filter(function (x) { return x.id === String(b.id); })[0];
      if (!sp) throw fail("Produk tidak ditemukan.");
      if (q == null || ["add", "sub", "set"].indexOf(b.mode) < 0) throw fail("Jumlah stok tidak valid.");
      sp.stock = b.mode === "add" ? sp.stock + q : b.mode === "sub" ? Math.max(0, sp.stock - q) : q;
      if (sp.status === "habis" && sp.stock > 0) sp.status = "tersedia";
      write(K_PRODUCTS, products);
      return { ok: true, stock: sp.stock, status: sp.status };
    }
    if (action === "deleteProduct") {
      write(K_PRODUCTS, products.filter(function (x) { return x.id !== String(b.id); }));
      return { ok: true };
    }
    if (action === "addSale") {
      var s = b.sale || {};
      var items = buildItems(s.items, products);
      var pay = PAYMENTS.indexOf(s.payment) >= 0 ? s.payment : "Tunai";
      var ship = int(s.shipping || 0, 0, 100000000);
      if (ship == null) throw fail("Ongkir tidak valid.");
      var t = s.time ? new Date(s.time) : new Date();
      if (isNaN(t.getTime())) t = new Date();
      var subtotal = sum(items);
      var sale = {
        id: "MAN-" + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 90 + 10),
        time: t.toISOString(),
        source: "manual",
        customer: { name: str(s.customerName, 80) || "Pembeli langsung", email: "", phone: "", address: "" },
        items: items,
        subtotal: subtotal,
        shipping: ship,
        total: subtotal + ship,
        payment: pay,
        status: s.status === "pending" ? "pending" : "paid",
        demo: false,
        note: str(s.note, 200),
      };
      takeStock(items, products, -1);
      write(K_PRODUCTS, products);
      sales.unshift(sale);
      write(K_SALES, sales);
      return { ok: true, sale: sale };
    }
    if (action === "setSaleStatus") {
      var st = SALE_STATUSES.indexOf(b.status) >= 0 ? b.status : null;
      var sale2 = sales.filter(function (x) { return x.id === String(b.id); })[0];
      if (!sale2 || !st) throw fail("Transaksi tidak ditemukan.");
      if (sale2.status === "cancelled") throw fail("Transaksi yang dibatalkan tidak bisa diubah lagi.");
      if (st === "cancelled") {
        takeStock(sale2.items, products, +1);
        write(K_PRODUCTS, products);
      }
      sale2.status = st;
      write(K_SALES, sales);
      return { ok: true };
    }
    if (action === "deleteSale") {
      write(K_SALES, sales.filter(function (x) { return x.id !== String(b.id); }));
      return { ok: true };
    }
    throw fail("Aksi tidak dikenal.");
  }

  /* ---------------------------------------------------------------- MODE ASLI */
  function post(action, body) {
    var payload = Object.assign({ action: action }, body || {});
    return fetch(API_URL, {
      method: "POST",
      // Apps Script tidak menangani preflight CORS, jadi dikirim sebagai text/plain
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
    })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || !data.ok) throw fail((data && data.error) || "Permintaan ditolak server.");
        return data;
      });
  }

  function call(action, body) {
    if (REMOTE) return post(action, body);
    return new Promise(function (resolve, reject) {
      try { resolve(lHandle(action, body || {})); } catch (e) { reject(e); }
    });
  }

  /* ---------------------------------------------------------------- API PUBLIK */
  function getProducts() {
    var p;
    if (REMOTE) {
      p = fetch(API_URL + "?action=products", { cache: "no-store" })
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(function (d) { if (!d || !d.ok || !Array.isArray(d.products)) throw new Error("bad"); return d.products.map(normProduct); });
    } else {
      p = Promise.resolve(lProducts().filter(function (x) { return x.visible; }));
    }
    return p
      .then(function (list) { write(K_CACHE, list); return { products: list, stale: false }; })
      .catch(function () {
        var cached = read(K_CACHE, null);
        return { products: Array.isArray(cached) ? cached.map(normProduct) : DEFAULT_PRODUCTS.map(normProduct), stale: true };
      });
  }

  global.OnthelAPI = {
    remote: REMOTE,
    productsKey: K_PRODUCTS,
    PAYMENTS: PAYMENTS,
    getProducts: getProducts,
    submitOrder: function (order) { return call("order", { order: order }); },
    login: function (password) { return call("login", { password: password }); },
    getData: function (password) { return call("data", { password: password }); },
    saveProduct: function (password, product) { return call("saveProduct", { password: password, product: product }); },
    adjustStock: function (password, id, mode, qty) { return call("adjustStock", { password: password, id: id, mode: mode, qty: qty }); },
    deleteProduct: function (password, id) { return call("deleteProduct", { password: password, id: id }); },
    addSale: function (password, sale) { return call("addSale", { password: password, sale: sale }); },
    setSaleStatus: function (password, id, status) { return call("setSaleStatus", { password: password, id: id, status: status }); },
    deleteSale: function (password, id) { return call("deleteSale", { password: password, id: id }); },
  };
})(window);
