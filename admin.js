/* Onthel admin — dashboard, produk, penjualan.
 * Admin = bisa mengubah. Manajemen (CEO) = hanya melihat. Peran ditentukan server dari kata sandi. */
(function () {
  "use strict";

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var rupiah = function (n) { return "Rp " + new Intl.NumberFormat("id-ID").format(Math.round(n || 0)); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var fmtDate = function (iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "-";
    return d.toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  };

  var LOW_STOCK = 10;
  var STATUS_LABEL = { paid: "Lunas", pending: "Menunggu verifikasi", cancelled: "Dibatalkan" };
  var SOURCE_LABEL = { online: "Online", manual: "Manual" };
  var PRODUCT_STATUS = { tersedia: "Tersedia", preorder: "Pre-order", habis: "Habis" };
  var PW_KEY = "onthel-admin-pw";

  var pw = "";
  var state = { role: "", products: [], sales: [] };
  var timer = null;

  var isAdmin = function () { return state.role === "admin"; };

  /* ------------------------------------------------------------ util UI */
  var toastTimer = null;
  function toast(msg, isErr) {
    var el = $("#toast");
    el.textContent = msg;
    el.className = "toast" + (isErr ? " err" : "");
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3200);
  }
  function showError(id, msg) {
    var el = $(id);
    el.textContent = msg || "";
    el.hidden = !msg;
  }
  function errMsg(e) {
    return e && e.friendly ? e.message : "Tidak bisa terhubung ke server. Periksa koneksi lalu coba lagi.";
  }
  function openModal(m) { m.hidden = false; document.body.style.overflow = "hidden"; }
  function closeModals() {
    $$(".modal").forEach(function (m) { m.hidden = true; });
    document.body.style.overflow = "";
  }

  /* ------------------------------------------------------------ login */
  function setSession(on) {
    $("#loginView").hidden = on;
    $("#appView").hidden = !on;
  }

  function enter(data) {
    state = { role: data.role, products: data.products || [], sales: data.sales || [] };
    document.body.classList.toggle("is-viewer", !isAdmin());
    $("#rolePill").textContent = isAdmin() ? "Admin" : "Manajemen";
    $("#viewerBanner").hidden = isAdmin();
    $("#localBanner").hidden = OnthelAPI.remote;
    setSession(true);
    renderAll();
    clearInterval(timer);
    timer = setInterval(function () { if (!document.hidden) load(true); }, 60000);
  }

  function load(silent) {
    return OnthelAPI.getData(pw).then(function (d) {
      state.products = d.products || [];
      state.sales = d.sales || [];
      state.role = d.role;
      renderAll();
      if (!silent) toast("Data diperbarui");
    }).catch(function (e) {
      if (!silent) toast(errMsg(e), true);
    });
  }

  $("#localNote").hidden = OnthelAPI.remote;

  $("#loginForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var val = $("#pw").value;
    if (!val) { showError("#loginError", "Masukkan kata sandi."); return; }
    showError("#loginError", "");
    $("#loginBtn").disabled = true;
    OnthelAPI.getData(val).then(function (d) {
      pw = val;
      try { sessionStorage.setItem(PW_KEY, pw); } catch (x) { /* abaikan */ }
      $("#pw").value = "";
      enter(d);
    }).catch(function (err) {
      showError("#loginError", errMsg(err));
    }).then(function () { $("#loginBtn").disabled = false; });
  });

  $("#logoutBtn").addEventListener("click", function () {
    pw = "";
    try { sessionStorage.removeItem(PW_KEY); } catch (x) { /* abaikan */ }
    clearInterval(timer);
    closeModals();
    setSession(false);
    $("#pw").focus();
  });
  $("#reloadBtn").addEventListener("click", function () { load(false); });

  /* ------------------------------------------------------------ tab */
  function showTab(name) {
    $$(".tabs button").forEach(function (b) { b.setAttribute("aria-selected", String(b.dataset.tab === name)); });
    ["dashboard", "produk", "penjualan"].forEach(function (t) { $("#tab-" + t).hidden = t !== name; });
    try { history.replaceState(null, "", "#" + name); } catch (x) { /* abaikan */ }
  }
  $$(".tabs button").forEach(function (b) { b.addEventListener("click", function () { showTab(b.dataset.tab); }); });
  document.addEventListener("click", function (e) {
    var g = e.target.closest("[data-goto]");
    if (g) showTab(g.dataset.goto);
  });

  function renderAll() {
    renderDashboard();
    renderProducts();
    renderSales();
  }

  /* ------------------------------------------------------------ dashboard */
  function periodStart(period) {
    if (period === "all") return 0;
    var d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (Number(period) - 1));
    return d.getTime();
  }
  function salesInPeriod() {
    var from = periodStart($("#period").value);
    return state.sales.filter(function (s) { return new Date(s.time).getTime() >= from; });
  }
  function sumBy(list, fn) { return list.reduce(function (a, s) { return a + fn(s); }, 0); }
  function qtyOf(s) { return sumBy(s.items, function (i) { return i.qty; }); }

  function renderDashboard() {
    var inP = salesInPeriod();
    var paid = inP.filter(function (s) { return s.status === "paid"; });
    var pending = inP.filter(function (s) { return s.status === "pending"; });
    var cancelled = inP.filter(function (s) { return s.status === "cancelled"; });
    var revenue = sumBy(paid, function (s) { return s.total; });
    var items = sumBy(paid, qtyOf);
    var avg = paid.length ? revenue / paid.length : 0;

    $("#kpis").innerHTML =
      kpi("Total penjualan", rupiah(revenue), "dari transaksi lunas", true) +
      kpi("Jumlah transaksi", paid.length, cancelled.length + " dibatalkan") +
      kpi("Produk terjual", items, "jumlah isi / unit") +
      kpi("Rata-rata transaksi", rupiah(avg), "per transaksi lunas") +
      kpi("Menunggu verifikasi", pending.length, rupiah(sumBy(pending, function (s) { return s.total; })) + " belum dikonfirmasi");

    renderChart(paid);
    renderAttention();

    var byProduct = {};
    paid.forEach(function (s) {
      s.items.forEach(function (i) {
        var k = i.name;
        byProduct[k] = byProduct[k] || { v: 0, q: 0 };
        byProduct[k].v += i.qty * i.price;
        byProduct[k].q += i.qty;
      });
    });
    $("#byProduct").innerHTML = barList(Object.keys(byProduct).map(function (k) {
      return { label: k, value: byProduct[k].v, text: rupiah(byProduct[k].v) + " · " + byProduct[k].q + " terjual" };
    }));

    var byPay = {};
    paid.forEach(function (s) { byPay[s.payment] = (byPay[s.payment] || 0) + s.total; });
    $("#byPayment").innerHTML = barList(Object.keys(byPay).map(function (k) {
      return { label: k, value: byPay[k], text: rupiah(byPay[k]) };
    }));

    var bySrc = {};
    paid.forEach(function (s) { bySrc[s.source] = (bySrc[s.source] || 0) + s.total; });
    $("#bySource").innerHTML = barList(Object.keys(bySrc).map(function (k) {
      return { label: SOURCE_LABEL[k] || k, value: bySrc[k], text: rupiah(bySrc[k]) };
    }));

    $("#recentTable").innerHTML = saleTableHtml(state.sales.slice(0, 6), true);
  }

  function kpi(label, value, sub, accent) {
    return '<div class="kpi' + (accent ? " accent" : "") + '"><div class="k-label">' + esc(label) +
      '</div><div class="k-value">' + esc(value) + '</div><div class="k-sub">' + esc(sub) + "</div></div>";
  }

  function barList(rows) {
    if (!rows.length) return '<p class="empty">Belum ada data pada periode ini.</p>';
    rows.sort(function (a, b) { return b.value - a.value; });
    var max = rows[0].value || 1;
    return '<div class="bars">' + rows.map(function (r) {
      return '<div class="bar-row"><div class="bar-top"><span>' + esc(r.label) + "</span><strong>" + esc(r.text) +
        '</strong></div><div class="bar-track"><div class="bar-fill" style="width:' + Math.max(2, (r.value / max) * 100) + '%"></div></div></div>';
    }).join("") + "</div>";
  }

  function renderAttention() {
    var out = [];
    var pending = state.sales.filter(function (s) { return s.status === "pending"; });
    if (pending.length) {
      out.push('<div class="alert-item"><span>' + pending.length + " pesanan menunggu verifikasi pembayaran</span>" +
        '<button class="link-btn" type="button" data-goto="penjualan">Periksa</button></div>');
    }
    state.products.forEach(function (p) {
      if (p.status === "habis" || (p.status === "tersedia" && p.stock <= 0)) {
        out.push('<div class="alert-item bad"><span>' + esc(p.name) + " habis</span><span class=\"badge b-habis\">Habis</span></div>");
      } else if (p.status === "tersedia" && p.stock <= LOW_STOCK) {
        out.push('<div class="alert-item"><span>Stok ' + esc(p.name) + " menipis</span><strong>" + p.stock + " tersisa</strong></div>");
      }
    });
    $("#attention").innerHTML = out.length ? '<div class="alert-list">' + out.join("") + "</div>" : '<p class="empty">Semua aman: tidak ada yang perlu ditindak.</p>';
  }

  function buckets(period) {
    var out = [];
    var now = new Date();
    var d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var i, start, end;
    if (period === "7" || period === "30") {
      var n = Number(period);
      for (i = n - 1; i >= 0; i--) {
        start = new Date(d0); start.setDate(start.getDate() - i);
        end = new Date(start); end.setDate(end.getDate() + 1);
        out.push({ start: start.getTime(), end: end.getTime(), label: start.getDate() + "/" + (start.getMonth() + 1), title: start.toLocaleDateString("id-ID", { day: "numeric", month: "long" }) });
      }
    } else if (period === "90") {
      for (i = 12; i >= 0; i--) {
        end = new Date(d0); end.setDate(end.getDate() + 1 - i * 7);
        start = new Date(end); start.setDate(start.getDate() - 7);
        out.push({ start: start.getTime(), end: end.getTime(), label: start.getDate() + "/" + (start.getMonth() + 1), title: "Minggu " + start.toLocaleDateString("id-ID", { day: "numeric", month: "short" }) });
      }
    } else {
      for (i = 11; i >= 0; i--) {
        start = new Date(now.getFullYear(), now.getMonth() - i, 1);
        end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
        out.push({ start: start.getTime(), end: end.getTime(), label: start.toLocaleDateString("id-ID", { month: "short" }), title: start.toLocaleDateString("id-ID", { month: "long", year: "numeric" }) });
      }
    }
    return out;
  }

  function niceMax(v) {
    if (v <= 0) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v)));
    var m = v / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
  }

  function renderChart(paid) {
    var period = $("#period").value;
    var bs = buckets(period);
    var times = paid.map(function (s) { return { t: new Date(s.time).getTime(), v: s.total }; });
    bs.forEach(function (b) {
      b.value = times.reduce(function (a, x) { return x.t >= b.start && x.t < b.end ? a + x.v : a; }, 0);
    });
    $("#chartTitle").textContent = "Penjualan " + (period === "all" ? "per bulan (12 bulan terakhir)" : period === "90" ? "per minggu" : "per hari");
    var total = bs.reduce(function (a, b) { return a + b.value; }, 0);
    if (!total) {
      $("#chart").innerHTML = '<p class="empty">Belum ada penjualan lunas pada periode ini.</p>';
      return;
    }
    var W = 700, H = 240, L = 56, B = 28, T = 10, R = 8;
    var max = niceMax(Math.max.apply(null, bs.map(function (b) { return b.value; })));
    var cw = (W - L - R) / bs.length;
    var bw = Math.max(4, cw * 0.62);
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Grafik penjualan">';
    for (var g = 0; g <= 4; g++) {
      var y = T + (H - T - B) * (1 - g / 4);
      var val = max * g / 4;
      svg += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y + '" y2="' + y + '"/>';
      svg += '<text class="axis" x="' + (L - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + (val >= 1000 ? (Math.round(val / 100) / 10).toString().replace(".", ",") + "rb" : Math.round(val)) + "</text>";
    }
    var step = Math.ceil(bs.length / 10);
    bs.forEach(function (b, i) {
      var h = (H - T - B) * (b.value / max);
      var x = L + i * cw + (cw - bw) / 2;
      svg += '<rect class="bar" x="' + x + '" y="' + (H - B - h) + '" width="' + bw + '" height="' + Math.max(h, b.value ? 2 : 0) + '" rx="3"><title>' + esc(b.title) + ": " + rupiah(b.value) + "</title></rect>";
      if (i % step === 0) svg += '<text class="axis" x="' + (x + bw / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(b.label) + "</text>";
    });
    $("#chart").innerHTML = svg + "</svg>";
  }

  $("#period").addEventListener("change", renderDashboard);

  /* ------------------------------------------------------------ produk */
  function renderProducts() {
    var head = "<thead><tr><th></th><th>Produk</th><th class=\"num\">Harga</th><th class=\"num\">Stok</th><th>Status</th>" + (isAdmin() ? "<th></th>" : "") + "</tr></thead>";
    var rows = state.products.map(function (p) {
      var low = p.status === "tersedia" && p.stock <= LOW_STOCK;
      return "<tr><td>" + (p.image ? '<img class="thumb" src="' + esc(p.image) + '" alt="" onerror="this.style.visibility=\'hidden\'">' : '<span class="thumb"></span>') + "</td>" +
        "<td><strong>" + esc(p.name) + "</strong>" + (p.visible === false ? ' <span class="badge b-habis">disembunyikan</span>' : "") + "<small>" + esc(p.note || "") + "</small></td>" +
        '<td class="num">' + rupiah(p.price) + "</td>" +
        '<td class="num">' + (p.status === "preorder" ? "—" : p.stock) + (low ? ' <span class="badge b-pending">menipis</span>' : "") + "</td>" +
        '<td><span class="badge b-' + p.status + '">' + PRODUCT_STATUS[p.status] + "</span></td>" +
        (isAdmin() ? '<td><div class="cell-actions"><button class="btn btn-ghost btn-sm" data-stock="' + esc(p.id) + '" type="button">Stok</button><button class="btn btn-ghost btn-sm" data-edit="' + esc(p.id) + '" type="button">Ubah</button><button class="btn btn-danger btn-sm" data-del="' + esc(p.id) + '" type="button">Hapus</button></div></td>' : "") +
        "</tr>";
    }).join("");
    $("#productTable").innerHTML = head + "<tbody>" + (rows || '<tr><td colspan="6" class="empty">Belum ada produk. Klik “Tambah produk”.</td></tr>') + "</tbody>";
  }

  function openProductForm(p) {
    $("#productModalTitle").textContent = p ? "Ubah produk" : "Tambah produk";
    $("#pId").value = p ? p.id : "";
    $("#pName").value = p ? p.name : "";
    $("#pPrice").value = p ? p.price : "";
    $("#pStock").value = p ? p.stock : "";
    $("#pStatus").value = p ? p.status : "tersedia";
    $("#pImage").value = p ? p.image : "";
    $("#pNote").value = p ? p.note : "";
    $("#pDesc").value = p ? p.description || "" : "";
    $("#pVisible").value = p && p.visible === false ? "tidak" : "ya";
    showError("#productError", "");
    openModal($("#productModal"));
    $("#pName").focus();
  }

  $("#addProductBtn").addEventListener("click", function () { openProductForm(null); });
  $("#productTable").addEventListener("click", function (e) {
    var ed = e.target.closest("[data-edit]");
    var del = e.target.closest("[data-del]");
    var stk = e.target.closest("[data-stock]");
    if (stk) {
      openStockForm(state.products.filter(function (p) { return p.id === stk.dataset.stock; })[0]);
    } else if (ed) {
      openProductForm(state.products.filter(function (p) { return p.id === ed.dataset.edit; })[0]);
    } else if (del) {
      var p = state.products.filter(function (x) { return x.id === del.dataset.del; })[0];
      if (!p || !confirm("Hapus “" + p.name + "” dari katalog?\nProduk langsung hilang dari website. Riwayat penjualan tetap tersimpan.")) return;
      OnthelAPI.deleteProduct(pw, p.id).then(function () { toast("Produk dihapus"); return load(true); }).catch(function (err) { toast(errMsg(err), true); });
    }
  });

  $("#productForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("#pName").value.trim();
    var price = $("#pPrice").value;
    var stock = $("#pStock").value;
    if (!name) return showError("#productError", "Nama produk wajib diisi.");
    if (price === "" || Number(price) < 0) return showError("#productError", "Isi harga dengan angka (Rp).");
    if (stock === "" || Number(stock) < 0) return showError("#productError", "Isi stok dengan angka.");
    showError("#productError", "");
    $("#productSave").disabled = true;
    OnthelAPI.saveProduct(pw, {
      id: $("#pId").value, name: name, price: Number(price), stock: Number(stock),
      status: $("#pStatus").value, image: $("#pImage").value.trim(), note: $("#pNote").value.trim(),
      description: $("#pDesc").value.trim(), visible: $("#pVisible").value !== "tidak",
    }).then(function () {
      closeModals();
      toast("Produk disimpan. Katalog website ikut diperbarui.");
      return load(true);
    }).catch(function (err) {
      showError("#productError", errMsg(err));
    }).then(function () { $("#productSave").disabled = false; });
  });

  /* ------------------------------------------------------------ atur stok */
  function openStockForm(p) {
    if (!p) return;
    $("#stId").value = p.id;
    $("#stInfo").textContent = p.name + " — stok saat ini " + p.stock + (p.status === "preorder" ? " (pre-order: stok tidak membatasi pembelian)" : "");
    $("#stMode").value = "add";
    $("#stQty").value = "";
    showError("#stockError", "");
    openModal($("#stockModal"));
    $("#stQty").focus();
  }

  $("#stockForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var qty = $("#stQty").value;
    if (qty === "" || Number(qty) < 0 || Math.floor(Number(qty)) !== Number(qty)) return showError("#stockError", "Isi jumlah dengan bilangan bulat (0 atau lebih).");
    showError("#stockError", "");
    $("#stockSave").disabled = true;
    OnthelAPI.adjustStock(pw, $("#stId").value, $("#stMode").value, Number(qty)).then(function (r) {
      closeModals();
      toast("Stok diperbarui: sekarang " + r.stock);
      return load(true);
    }).catch(function (err) {
      showError("#stockError", errMsg(err));
    }).then(function () { $("#stockSave").disabled = false; });
  });

  /* ------------------------------------------------------------ penjualan */
  function itemsText(s) {
    return s.items.map(function (i) { return i.qty + "× " + i.name; }).join(", ");
  }

  function saleTableHtml(list, compact) {
    var head = "<thead><tr><th>Waktu</th><th>No.</th><th>Pembeli</th><th>Pesanan</th><th class=\"num\">Total</th><th>Metode</th><th>Status</th>" + (compact ? "" : "<th></th>") + "</tr></thead>";
    var rows = list.map(function (s) {
      var status;
      if (!compact && isAdmin() && s.status !== "cancelled") {
        status = '<select data-status="' + esc(s.id) + '" aria-label="Ubah status">' +
          ["paid", "pending", "cancelled"].map(function (k) { return '<option value="' + k + '"' + (k === s.status ? " selected" : "") + ">" + STATUS_LABEL[k] + "</option>"; }).join("") + "</select>";
      } else {
        status = '<span class="badge b-' + s.status + '">' + STATUS_LABEL[s.status] + "</span>";
      }
      return "<tr><td class=\"nowrap\">" + fmtDate(s.time) + "</td>" +
        '<td class="nowrap"><strong>' + esc(s.id) + '</strong> <span class="badge b-' + s.source + '">' + SOURCE_LABEL[s.source] + "</span>" + (s.demo ? '<span class="badge b-demo">contoh</span>' : "") + "</td>" +
        "<td>" + esc(s.customer.name || "-") + "</td>" +
        "<td>" + esc(itemsText(s)) + "</td>" +
        '<td class="num"><strong>' + rupiah(s.total) + "</strong></td>" +
        "<td>" + esc(s.payment) + "</td><td>" + status + "</td>" +
        (compact ? "" : '<td><div class="cell-actions"><button class="btn btn-ghost btn-sm" data-detail="' + esc(s.id) + '" type="button">Detail</button>' +
          (isAdmin() ? '<button class="btn btn-danger btn-sm" data-delsale="' + esc(s.id) + '" type="button">Hapus</button>' : "") + "</div></td>") +
        "</tr>";
    }).join("");
    return head + "<tbody>" + (rows || '<tr><td colspan="8" class="empty">Belum ada transaksi.</td></tr>') + "</tbody>";
  }

  function filteredSales() {
    var q = $("#saleSearch").value.trim().toLowerCase();
    var st = $("#saleStatus").value;
    var src = $("#saleSource").value;
    return state.sales.filter(function (s) {
      if (st && s.status !== st) return false;
      if (src && s.source !== src) return false;
      if (!q) return true;
      return (s.id + " " + s.customer.name + " " + s.customer.email + " " + itemsText(s)).toLowerCase().indexOf(q) >= 0;
    });
  }

  function renderSales() {
    $("#saleTable").innerHTML = saleTableHtml(filteredSales(), false);
  }
  ["#saleSearch", "#saleStatus", "#saleSource"].forEach(function (id) {
    $(id).addEventListener("input", renderSales);
  });

  $("#saleTable").addEventListener("change", function (e) {
    var sel = e.target.closest("[data-status]");
    if (!sel) return;
    var id = sel.dataset.status;
    var status = sel.value;
    if (status === "cancelled" && !confirm("Batalkan transaksi ini? Stok produk akan dikembalikan dan status tidak bisa diubah lagi.")) {
      renderSales();
      return;
    }
    OnthelAPI.setSaleStatus(pw, id, status).then(function () { toast("Status diperbarui"); return load(true); })
      .catch(function (err) { toast(errMsg(err), true); renderSales(); });
  });

  $("#saleTable").addEventListener("click", function (e) {
    var d = e.target.closest("[data-detail]");
    var del = e.target.closest("[data-delsale]");
    if (d) {
      showDetail(state.sales.filter(function (s) { return s.id === d.dataset.detail; })[0]);
    } else if (del) {
      if (!confirm("Hapus transaksi " + del.dataset.delsale + " dari catatan?\nStok produk TIDAK berubah. Untuk mengembalikan stok, pilih status “Dibatalkan”.")) return;
      OnthelAPI.deleteSale(pw, del.dataset.delsale).then(function () { toast("Transaksi dihapus"); return load(true); })
        .catch(function (err) { toast(errMsg(err), true); });
    }
  });

  function showDetail(s) {
    if (!s) return;
    var rows = [
      ["Nomor", s.id], ["Waktu", fmtDate(s.time)], ["Sumber", SOURCE_LABEL[s.source]], ["Status", STATUS_LABEL[s.status]],
      ["Pembeli", s.customer.name || "-"], ["Email", s.customer.email || "-"], ["Telepon", s.customer.phone || "-"], ["Alamat", s.customer.address || "-"],
      ["Pesanan", itemsText(s)], ["Subtotal", rupiah(s.subtotal)], ["Ongkir", s.shipping ? rupiah(s.shipping) : "Gratis / tidak ada"], ["Total", rupiah(s.total)],
      ["Metode", s.payment], ["Catatan", s.note || "-"],
    ];
    $("#detailBody").innerHTML = '<dl class="detail-list">' + rows.map(function (r) { return "<div><dt>" + esc(r[0]) + "</dt><dd>" + esc(r[1]) + "</dd></div>"; }).join("") + "</dl>";
    openModal($("#detailModal"));
  }

  /* Catat penjualan manual */
  function localNow() {
    var d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  function sellable() {
    return state.products.filter(function (p) { return p.status !== "habis" && !(p.status === "tersedia" && p.stock <= 0); });
  }
  function addItemRow() {
    var list = sellable();
    if (!list.length) { showError("#saleError", "Belum ada produk yang bisa dijual. Tambahkan atau isi stok di tab Produk."); return; }
    var row = document.createElement("div");
    row.className = "item-row";
    row.innerHTML = '<select aria-label="Produk">' + list.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.name) + " — " + rupiah(p.price) + (p.status === "tersedia" ? " (stok " + p.stock + ")" : " (pre-order)") + "</option>";
    }).join("") + '</select><input type="number" min="1" step="1" value="1" aria-label="Jumlah"><button type="button" aria-label="Hapus baris">×</button>';
    $("#saleItems").appendChild(row);
    updateSaleTotal();
  }
  function saleItemsFromForm() {
    return $$("#saleItems .item-row").map(function (r) {
      return { id: r.querySelector("select").value, qty: Number(r.querySelector("input").value) };
    });
  }
  function updateSaleTotal() {
    var total = saleItemsFromForm().reduce(function (a, i) {
      var p = state.products.filter(function (x) { return x.id === i.id; })[0];
      return a + (p ? p.price * (i.qty > 0 ? i.qty : 0) : 0);
    }, 0) + (Number($("#sShip").value) || 0);
    $("#saleTotal").textContent = rupiah(total);
  }

  $("#addSaleBtn").addEventListener("click", function () {
    $("#sTime").value = localNow();
    $("#sName").value = "";
    $("#sNote").value = "";
    $("#sShip").value = 0;
    $("#sStatus").value = "paid";
    $("#sPayment").innerHTML = OnthelAPI.PAYMENTS.map(function (p) { return "<option>" + esc(p) + "</option>"; }).join("");
    $("#saleItems").innerHTML = "";
    showError("#saleError", "");
    addItemRow();
    openModal($("#saleModal"));
  });
  $("#addSaleItem").addEventListener("click", addItemRow);
  $("#saleItems").addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (b) { b.parentNode.remove(); updateSaleTotal(); }
  });
  $("#saleItems").addEventListener("input", updateSaleTotal);
  $("#sShip").addEventListener("input", updateSaleTotal);

  $("#saleForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var items = saleItemsFromForm();
    if (!items.length) return showError("#saleError", "Tambahkan minimal satu produk.");
    if (items.some(function (i) { return !(i.qty >= 1); })) return showError("#saleError", "Jumlah harus 1 atau lebih.");
    if (!$("#sTime").value) return showError("#saleError", "Isi tanggal dan jam penjualan.");
    showError("#saleError", "");
    $("#saleSave").disabled = true;
    OnthelAPI.addSale(pw, {
      time: new Date($("#sTime").value).toISOString(),
      customerName: $("#sName").value.trim(),
      items: items,
      payment: $("#sPayment").value,
      status: $("#sStatus").value,
      shipping: Number($("#sShip").value) || 0,
      note: $("#sNote").value.trim(),
    }).then(function () {
      closeModals();
      toast("Penjualan dicatat");
      return load(true);
    }).catch(function (err) {
      showError("#saleError", errMsg(err));
    }).then(function () { $("#saleSave").disabled = false; });
  });

  /* CSV */
  $("#csvBtn").addEventListener("click", function () {
    var list = filteredSales();
    var cols = ["Waktu", "No", "Sumber", "Pembeli", "Email", "Telepon", "Alamat", "Pesanan", "Subtotal", "Ongkir", "Total", "Metode", "Status", "Catatan"];
    var q = function (v) { v = String(v == null ? "" : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    var lines = [cols.map(q).join(",")].concat(list.map(function (s) {
      return [s.time, s.id, SOURCE_LABEL[s.source], s.customer.name, s.customer.email, s.customer.phone, s.customer.address, itemsText(s), s.subtotal, s.shipping, s.total, s.payment, STATUS_LABEL[s.status], s.note].map(q).join(",");
    }));
    var blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "penjualan-onthel-" + new Date().toISOString().slice(0, 10) + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  /* Modal umum */
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-close]")) closeModals();
    else if (e.target.classList && e.target.classList.contains("modal")) closeModals();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeModals(); });

  /* Masuk otomatis jika sesi masih ada */
  var saved = "";
  try { saved = sessionStorage.getItem(PW_KEY) || ""; } catch (x) { /* abaikan */ }
  if (saved) {
    pw = saved;
    OnthelAPI.getData(pw).then(enter).catch(function () {
      pw = "";
      try { sessionStorage.removeItem(PW_KEY); } catch (x) { /* abaikan */ }
    });
  }
  var hash = (location.hash || "").slice(1);
  if (["produk", "penjualan"].indexOf(hash) >= 0) showTab(hash);
})();
