/* Red vial por barrio: mapa con filtro por barrio y ficha del barrio en PDF. */
(function () {
"use strict";
var CFG = window.APP_CONFIG, MAT = CFG.materiales, ORDEN = ["P", "C", "R"];
var PAPER = { ink: "#333333", muted: "#6b6b6b", line: "#d9d9d9", soft: "#f3f7ff", blue: "#0066ff", barrio: "#8b979f", limite: "#3a3a3a", otras: "#b4bec6" };
var fmt = new Intl.NumberFormat("es-AR"), fmt1 = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }), fmt2 = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

var CIUDAD, BARRIOS = [], POR_ID = {}, CIRCUITOS = [], VIAS = [];
var state = { barrio: "", ver: { P: true, C: true, R: true } };
var map, bases, capaVias, capaBarrios, capaNombres, capaCircuitos, poligonos = {}, limiteCiudad;

function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
function norm(s) { return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9ñ]+/g, " ").trim(); }
function plural(n, uno, varios) { return n === 1 ? uno : varios; }
function lista(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " y " + a[a.length - 1]; }

/* ---------- Datos ---------- */
function traer(ruta) {
  // la vista previa en un solo archivo trae los datos adentro
  if (window.APP_DATOS && window.APP_DATOS[ruta]) return Promise.resolve(window.APP_DATOS[ruta]);
  return fetch(ruta, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("No se encontró " + ruta); return r.json(); });
}
function poligonosDe(g) { return g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : (g.geometries || []).reduce(function (a, x) { return a.concat(/Polygon/.test(x.type) ? poligonosDe(x) : []); }, []); }
function sumarCaja(b, p) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); return b; }
function caja(anillos) { return anillos.reduce(function (b, r) { return r.reduce(sumarCaja, b); }, [Infinity, Infinity, -Infinity, -Infinity]); }
function area(r) { var a = 0; for (var i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]); return Math.abs(a / 2); }
function adentro(p, pol) {
  var c = false;
  pol.forEach(function (r) { for (var i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; });
  return c;
}
// punto bien adentro del polígono más grande, para ubicar la etiqueta
function puntoEtiqueta(polys) {
  var pol = polys.slice().sort(function (a, b) { return area(b[0]) - area(a[0]); })[0], b = caja(pol), k = Math.cos(b[1] * Math.PI / 180), mejor = null, dm = -1, N = 14;
  for (var i = 1; i < N; i++) for (var j = 1; j < N; j++) {
    var p = [b[0] + (b[2] - b[0]) * i / N, b[1] + (b[3] - b[1]) * j / N];
    if (!adentro(p, pol)) continue;
    var d = Infinity;
    pol.forEach(function (r) { for (var n = 1; n < r.length; n++) d = Math.min(d, distSeg(p, r[n - 1], r[n], k)); });
    if (d > dm) { dm = d; mejor = p; }
  }
  return mejor || pol[0][0];
}
function distSeg(p, a, b, k) {
  var x = (a[0] - p[0]) * k, y = a[1] - p[1], dx = (b[0] - a[0]) * k, dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, -(x * dx + y * dy) / l)) : 0;
  return Math.hypot(x + t * dx, y + t * dy);
}
function totales(red) {
  var t = { cuadras: 0, km: 0 };
  ORDEN.forEach(function (m) { t.cuadras += red[m].cuadras; t.km += red[m].km; });
  return t;
}
function cargar() {
  var d = CFG.datos;
  return Promise.all([traer(d.ciudad), traer(d.barrios), traer(d.circuitos), traer(d.red)]).then(function (r) {
    CIUDAD = r[0];
    BARRIOS = r[1].features.map(function (f) {
      var p = f.properties, polys = poligonosDe(f.geometry);
      return { id: p.id, nombre: p.nombre, clave: norm(p.nombre), poblacion: p.poblacion, km2: p.superficie_km2, circuitos: p.circuitos, red: p.red, dentroDe: p.dentro_de,
        polys: polys, caja: caja([].concat.apply([], polys)), etiqueta: puntoEtiqueta(polys), vias: [] };
    }).sort(function (a, b) { return a.nombre.localeCompare(b.nombre, "es", { numeric: true }); });
    var veces = {};
    BARRIOS.forEach(function (b) { POR_ID[b.id] = b; veces[b.clave] = (veces[b.clave] || 0) + 1; });
    // hay barrios distintos con el mismo nombre: se distinguen por su circuito
    BARRIOS.forEach(function (b) { b.rotulo = veces[b.clave] > 1 ? b.nombre + " (circuito " + b.circuitos[0][0] + ")" : b.nombre; });
    CIRCUITOS = r[2].features.map(function (f) { var polys = poligonosDe(f.geometry); return { nombre: f.properties.nombre, polys: polys, etiqueta: puntoEtiqueta(polys) }; });
    VIAS = r[3].features.map(function (f) {
      var v = { m: f.properties.m, c: f.geometry.coordinates, caja: caja([f.geometry.coordinates]) };
      f.properties.b.forEach(function (id) { POR_ID[id].vias.push(v); });
      return v;
    });
  });
}

/* ---------- Mapa ---------- */
var ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services/", ATRIB = "Mapa &copy; Esri, HERE, Garmin, &copy; OpenStreetMap";
function ll(p) { return [p[1], p[0]]; }
function llPolys(polys) { return polys.map(function (p) { return p.map(function (r) { return r.map(ll); }); }); }
function iniciarMapa() {
  map = L.map("map", { zoomSnap: 0.25, zoomControl: false });
  L.control.zoom({ position: "topleft", zoomInTitle: "Acercar", zoomOutTitle: "Alejar" }).addTo(map);
  L.control.scale({ imperial: false, position: "bottomleft" }).addTo(map);
  // las calles van en su propio panel, que deja pasar los clics al barrio de abajo; los nombres de calles, encima
  [["vias", 420], ["circuitos", 430], ["rotulos", 440]].forEach(function (p) { var e = map.createPane(p[0]); e.style.zIndex = p[1]; e.style.pointerEvents = "none"; });
  var capa = function (s, max, nat, pane) { return L.tileLayer(ESRI + s + "/MapServer/tile/{z}/{y}/{x}", { maxZoom: max, maxNativeZoom: nat, pane: pane || "tilePane", attribution: ATRIB }); };
  bases = {
    claro: L.layerGroup([capa("Canvas/World_Light_Gray_Base", 19, 16), capa("Canvas/World_Light_Gray_Reference", 19, 16, "rotulos")]),
    calles: capa("World_Street_Map", 19, 19),
    sat: L.tileLayer(ESRI + "World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: "Imágenes &copy; Esri" })
  };
  bases.claro.addTo(map);
  var botones = document.querySelectorAll(".layers .seg button");
  botones.forEach(function (b) {
    b.addEventListener("click", function () {
      botones.forEach(function (x) { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b); });
      Object.keys(bases).forEach(function (k) { bases[k].remove(); });
      if (bases[b.dataset.base]) bases[b.dataset.base].addTo(map);
    });
  });

  capaVias = L.layerGroup().addTo(map); capaBarrios = L.layerGroup().addTo(map); capaNombres = L.layerGroup(); capaCircuitos = L.layerGroup();
  var rv = L.canvas({ pane: "vias", padding: 0.3 });
  capaVias.lineas = {};
  ORDEN.forEach(function (m) { capaVias.lineas[m] = L.polyline([], { renderer: rv, pane: "vias", color: MAT[m].color, interactive: false, lineCap: "round", smoothFactor: 0.6 }).addTo(capaVias); });

  limiteCiudad = L.latLngBounds([]);
  // los barrios más chicos arriba, para poder elegir los que están dentro de otro
  BARRIOS.slice().sort(function (a, b) { return b.km2 - a.km2; }).forEach(function (b) {
    var p = L.polygon(llPolys(b.polys), estiloBarrio(b.id));
    p.bindTooltip(esc(b.rotulo), { sticky: true, className: "btip" });
    p.on("click", function () { elegir(state.barrio === b.id ? "" : b.id); });
    p.on("mouseover", function () { if (state.barrio !== b.id) p.setStyle({ weight: 2.5, fillOpacity: 0.14 }); });
    p.on("mouseout", function () { p.setStyle(estiloBarrio(b.id)); });
    poligonos[b.id] = p.addTo(capaBarrios);
    limiteCiudad.extend(p.getBounds());
    L.tooltip({ permanent: true, direction: "center", className: "blabel" }).setLatLng(ll(b.etiqueta)).setContent(esc(b.nombre)).addTo(capaNombres);
  });
  CIRCUITOS.forEach(function (c) {
    L.polygon(llPolys(c.polys), { pane: "circuitos", color: "#0b5bd3", weight: 2, fill: false, interactive: false }).addTo(capaCircuitos);
    L.tooltip({ permanent: true, direction: "center", className: "clabel" }).setLatLng(ll(c.etiqueta)).setContent(esc(c.nombre)).addTo(capaCircuitos);
  });
  map.fitBounds(limiteCiudad, { padding: [10, 10] });
  map.on("zoomend", function () { grosor(); nombres(); });
  $("lyr-barr").addEventListener("change", function () { if (this.checked) capaBarrios.addTo(map); else capaBarrios.remove(); nombres(); });
  $("lyr-circ").addEventListener("change", function () { if (this.checked) capaCircuitos.addTo(map); else capaCircuitos.remove(); });
}
function estiloBarrio(id) {
  var elegido = state.barrio === id;
  if (elegido) return { color: "#1b2533", weight: 2.5, dashArray: null, opacity: 1, fillColor: "#7cc4ef", fillOpacity: 0.12 };
  return { color: "#7f8f99", weight: 1, dashArray: "4 4", opacity: state.barrio ? 0.6 : 1, fillColor: "#0b63f6", fillOpacity: 0.01 };
}
function grosor() {
  var z = map.getZoom(), w = z < 13 ? 1.4 : z < 14 ? 2 : z < 15 ? 2.8 : z < 16 ? 3.6 : z < 17 ? 4.6 : 6;
  ORDEN.forEach(function (m) { capaVias.lineas[m].setStyle({ weight: w }); });
}
function nombres() { if ($("lyr-barr").checked && map.getZoom() >= 15) capaNombres.addTo(map); else capaNombres.remove(); }
function dibujarVias() {
  var vias = state.barrio ? POR_ID[state.barrio].vias : VIAS;
  ORDEN.forEach(function (m) {
    capaVias.lineas[m].setLatLngs(state.ver[m] ? vias.filter(function (v) { return v.m === m; }).map(function (v) { return v.c.map(ll); }) : []);
  });
}

/* ---------- Panel ---------- */
function circuitosTxt(b, max) {
  var n = b.circuitos.map(function (c) { return c[0]; });
  return n.length > (max || 99) ? n.slice(0, max - 1).join(", ") + " y " + (n.length - max + 1) + " más" : lista(n);
}
function circuitosDetalle(b) { return b.circuitos.length < 2 ? "" : b.circuitos.map(function (c) { return c[0] + ": " + c[1] + "%"; }).join(" · ") + " de la superficie"; }
function mostrar() {
  var b = POR_ID[state.barrio], red = b ? b.red : CIUDAD.red, t = totales(red), pob = b ? b.poblacion : CIUDAD.poblacion;
  $("zone-name").textContent = b ? b.rotulo : "Toda la ciudad";
  $("k-total").textContent = fmt.format(t.cuadras); $("k-total-l").textContent = plural(t.cuadras, "cuadra", "cuadras") + " en total";
  ORDEN.forEach(function (m) { $("k-" + m).textContent = fmt.format(red[m].cuadras); });
  $("k-pob").textContent = pob == null ? "Sin dato" : fmt.format(pob); $("k-pob").classList.toggle("txt", pob == null);
  $("k-pob-l").textContent = plural(pob, "habitante", "habitantes") + " (Censo " + CIUDAD.censo + ")";
  $("k-circ").textContent = b ? circuitosTxt(b, 3) : fmt.format(CIRCUITOS.length); $("k-circ").classList.toggle("txt", !!b && b.circuitos.length > 2);
  $("k-circ-l").textContent = b && b.circuitos.length === 1 ? "circuito electoral" : "circuitos electorales";

  $("red-total").textContent = fmt.format(t.cuadras) + " " + plural(t.cuadras, "cuadra", "cuadras") + " · " + fmt1.format(t.km) + " km";
  ORDEN.forEach(function (m) {
    var f = $("types").querySelector('[data-m="' + m + '"]'), p = t.cuadras ? red[m].cuadras / t.cuadras * 100 : 0;
    f.querySelector(".n").textContent = fmt.format(red[m].cuadras) + " " + plural(red[m].cuadras, "cuadra", "cuadras");
    f.querySelector(".bar i").style.width = p + "%";
    f.querySelector(".det").innerHTML = "<span>" + fmt1.format(p) + "% de las cuadras</span><span>" + fmt1.format(red[m].km) + " km</span>";
  });

  $("datos-h").textContent = b ? "Datos del barrio" : "Datos de la ciudad";
  var filas = [["Población", pob == null ? "Sin dato" : fmt.format(pob), pob == null ? "el Censo " + CIUDAD.censo + " no cubre este barrio" : "Censo " + CIUDAD.censo]];
  if (b) filas.push([plural(b.circuitos.length, "Circuito electoral", "Circuitos electorales"), circuitosTxt(b), circuitosDetalle(b)], ["Superficie", fmt2.format(b.km2) + " km²", ""]);
  else filas.push(["Barrios", fmt.format(BARRIOS.length), ""], ["Circuitos electorales", fmt.format(CIRCUITOS.length), ""]);
  $("datos").innerHTML = filas.map(function (f) { return "<dt>" + f[0] + "</dt><dd>" + esc(f[1]) + (f[2] ? "<small>" + esc(f[2]) + "</small>" : "") + "</dd>"; }).join("");

  var notas = [];
  if (!b) notas.push(fmt.format(CIUDAD.cuadras_sin_barrio) + " cuadras no pertenecen a ningún barrio: cuentan solo en el total de la ciudad.");
  else {
    if (!t.cuadras) notas.push("La red vial no tiene cuadras registradas en este barrio.");
    if (b.dentroDe) notas.push("Este barrio está dentro de " + POR_ID[b.dentroDe].nombre + ": sus cuadras cuentan en los dos.");
    if (pob != null) notas.push("Población estimada a partir de los radios censales, según la superficie de las manzanas del barrio.");
  }
  $("note").textContent = notas.join(" ");
}
function elegir(id) {
  state.barrio = id;
  $("f-barr").value = id; $("clear").hidden = !id;
  $("btn-ficha").disabled = !id; $("btn-ficha").title = id ? "" : "Elegí un barrio para imprimir su ficha";
  Object.keys(poligonos).forEach(function (k) { poligonos[k].setStyle(estiloBarrio(k)); });
  dibujarVias(); mostrar();
  if (id) map.fitBounds(cajaBarrio(POR_ID[id]), { padding: [50, 50], maxZoom: 17.5 });
  else map.fitBounds(limiteCiudad, { padding: [10, 10] });
}
function cajaConVias(b) { return b.vias.reduce(function (c, v) { return sumarCaja(sumarCaja(c, [v.caja[0], v.caja[1]]), [v.caja[2], v.caja[3]]); }, b.caja.slice()); }
function cajaBarrio(b) { var c = cajaConVias(b); return [[c[1], c[0]], [c[3], c[2]]]; }

function iniciarPanel() {
  document.title = CFG.titulo; $("org").textContent = CFG.organismo; $("app-title").textContent = CFG.titulo;
  $("f-barr").insertAdjacentHTML("beforeend", BARRIOS.map(function (b) { return '<option value="' + b.id + '">' + esc(b.rotulo) + "</option>"; }).join(""));
  $("f-barr").addEventListener("change", function () { elegir(this.value); });
  $("clear").addEventListener("click", function () { elegir(""); });
  $("legend").innerHTML = ORDEN.map(function (m) { return '<div><i style="background:' + MAT[m].color + '"></i>' + MAT[m].nombre + "</div>"; }).join("");
  $("types").innerHTML = ORDEN.map(function (m) {
    return '<label class="type-row" data-m="' + m + '"><input type="checkbox" checked aria-label="Mostrar ' + MAT[m].nombre + ' en el mapa"><span class="nm"><i class="sw ' + m + '"></i>' + MAT[m].nombre +
      '</span><span class="n"></span><span class="bar"><i style="background:' + MAT[m].color + '"></i></span><span class="det"></span><span class="tg"></span></label>';
  }).join("");
  $("types").addEventListener("change", function (e) { state.ver[e.target.closest("[data-m]").dataset.m] = e.target.checked; dibujarVias(); });

  var q = $("q"), res = $("results");
  function cerrar() { res.hidden = true; res.innerHTML = ""; }
  q.addEventListener("input", function () {
    var t = norm(q.value);
    if (!t) return cerrar();
    var hallados = BARRIOS.filter(function (b) { return b.clave.indexOf(t) >= 0; }).sort(function (a, b) { return a.clave.indexOf(t) - b.clave.indexOf(t); });
    res.innerHTML = hallados.length ? hallados.slice(0, 8).map(function (b) { return '<li><button type="button" data-id="' + b.id + '">' + esc(b.nombre) + "<small>" + plural(b.circuitos.length, "Circuito ", "Circuitos ") + esc(circuitosTxt(b)) + "</small></button></li>"; }).join("")
      : '<li class="empty">No hay ningún barrio con ese nombre.</li>';
    res.hidden = false;
  });
  q.addEventListener("keydown", function (e) { if (e.key === "Enter") { var b = res.querySelector("button"); if (b) b.click(); } else if (e.key === "Escape") { q.value = ""; cerrar(); } });
  res.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) { q.value = ""; cerrar(); elegir(b.dataset.id); } });
}

/* ---------- Mapa de la ficha ---------- */
// Web Mercator en radianes, igual que las teselas del fondo
function merc(p) { return [p[0] * Math.PI / 180, Math.log(Math.tan(Math.PI / 4 + p[1] * Math.PI / 360))]; }
function proyector(b, W, H, margen) {
  var a = merc([b[0], b[1]]), c = merc([b[2], b[3]]), s = Math.min((W - margen * 2) / (c[0] - a[0]), (H - margen * 2) / (c[1] - a[1]));
  var ox = (W - (c[0] - a[0]) * s) / 2, oy = (H - (c[1] - a[1]) * s) / 2;
  var P = function (p) { var m = merc(p); return [ox + (m[0] - a[0]) * s, oy + (c[1] - m[1]) * s]; };
  P.s = s; P.x0 = a[0] - ox / s; P.y0 = c[1] + oy / s;
  P.pxKm = s * 1000 / (6378137 * Math.cos((b[1] + b[3]) / 2 * Math.PI / 180));
  return P;
}
var teselas = {};
function tesela(url) {
  if (!teselas[url]) teselas[url] = new Promise(function (ok) {
    var img = new Image(), fin = function (x) { clearTimeout(t); if (!x) delete teselas[url]; ok(x); }, t = setTimeout(function () { fin(null); }, 8000);
    img.crossOrigin = "anonymous"; img.onload = function () { fin(img); }; img.onerror = function () { fin(null); };
    img.src = url;
  });
  return teselas[url];
}
function fondo(P, W, H) {
  // zoom en el que la tesela se dibuja cerca de su tamaño real, para que se lean los nombres de las calles
  var z = Math.max(10, Math.min(18, Math.round(Math.log2(P.s * 2 * Math.PI / 256)))), paso = 2 * Math.PI / Math.pow(2, z), g = [];
  var tx = function (x) { return Math.floor((P.x0 + x / P.s + Math.PI) / paso); }, ty = function (y) { return Math.floor((Math.PI - (P.y0 - y / P.s)) / paso); };
  for (var x = tx(0); x <= tx(W); x++) for (var y = ty(0); y <= ty(H); y++) g.push({ z: z, x: x, y: y, px: (x * paso - Math.PI - P.x0) * P.s, py: (P.y0 - (Math.PI - y * paso)) * P.s, l: paso * P.s });
  // el mapa gris llega hasta el zoom 16; más cerca se usa el de calles, pasado a gris
  var capas = z > 16 ? ["World_Street_Map"] : ["Canvas/World_Light_Gray_Base", "Canvas/World_Light_Gray_Reference"];
  return Promise.all(capas.map(function (c) {
    return Promise.all(g.map(function (t) { return tesela(ESRI + c + "/MapServer/tile/" + t.z + "/" + t.y + "/" + t.x).then(function (img) { return { t: t, img: img }; }); }));
  })).then(function (r) { return r[0].some(function (t) { return t.img; }) ? { capas: r, color: z > 16 } : null; });
}
function trazarPolys(ctx, P, polys) { ctx.beginPath(); polys.forEach(function (pol) { pol.forEach(function (r) { r.forEach(function (p, i) { var q = P(p); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); ctx.closePath(); }); }); }
function trazarVias(ctx, P, vias) { ctx.beginPath(); vias.forEach(function (v) { v.c.forEach(function (p, i) { var q = P(p); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }); }); ctx.stroke(); }
function lienzo(cv) { var ctx = cv.getContext("2d"); ctx.setTransform(2, 0, 0, 2, 0, 0); return { ctx: ctx, W: cv.width / 2, H: cv.height / 2 }; }
function mapaFicha(cv, b) {
  var c = lienzo(cv), P = proyector(cajaConVias(b), c.W, c.H, 30);
  pintarFicha(c, P, b, null);
  return fondo(P, c.W, c.H).then(function (f) { if (f) pintarFicha(c, P, b, f); });
}
function pintarFicha(c, P, b, f) {
  var ctx = c.ctx, W = c.W, H = c.H;
  ctx.setLineDash([]); ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.fillStyle = f ? "#ffffff" : "#eef2f4"; ctx.fillRect(0, 0, W, H);
  var teselado = function (x, capa, filtro) {
    x.save();
    if (f.color) x.filter = filtro || "grayscale(1)";
    capa.forEach(function (t) { if (t.img) x.drawImage(t.img, t.t.px, t.t.py, t.t.l + 0.5, t.t.l + 0.5); });
    x.restore();
  };
  if (f) {
    f.capas.forEach(function (capa) { teselado(ctx, capa); });
    if (f.color) { ctx.fillStyle = "rgba(255,255,255,.45)"; ctx.fillRect(0, 0, W, H); }
    // fuera del barrio el mapa queda más apagado
    ctx.save(); trazarPolys(ctx, P, b.polys); ctx.rect(0, 0, W, H); ctx.fillStyle = "rgba(255,255,255,.4)"; ctx.fill("evenodd"); ctx.restore();
  } else { trazarPolys(ctx, P, b.polys); ctx.fillStyle = "#ffffff"; ctx.fill("evenodd"); }

  var a = Math.max(2.2, Math.min(6, P.pxKm * 0.008));
  var x0 = P.x0 * 180 / Math.PI, x1 = (P.x0 + W / P.s) * 180 / Math.PI, lat = function (y) { return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI; }, y1 = lat(P.y0), y0 = lat(P.y0 - H / P.s);
  var propias = new Set(b.vias);
  ctx.strokeStyle = PAPER.otras; ctx.lineWidth = Math.max(1, a * 0.4);
  trazarVias(ctx, P, VIAS.filter(function (v) { return !propias.has(v) && v.caja[2] > x0 && v.caja[0] < x1 && v.caja[3] > y0 && v.caja[1] < y1; }));
  trazarPolys(ctx, P, b.polys); ctx.strokeStyle = PAPER.limite; ctx.lineWidth = 1.6; ctx.stroke();
  // borde blanco fino para que el amarillo se despegue del fondo
  ctx.strokeStyle = "#ffffff"; ctx.lineWidth = a + 2; trazarVias(ctx, P, b.vias);
  ctx.lineWidth = a;
  ORDEN.forEach(function (m) { ctx.strokeStyle = MAT[m].color; trazarVias(ctx, P, b.vias.filter(function (v) { return v.m === m; })); });

  // los nombres de las calles se vuelven a escribir encima de los colores, para que se lean
  if (f && !f.color) teselado(ctx, f.capas[1]);
  else if (f) {
    var m = document.createElement("canvas"); m.width = ctx.canvas.width; m.height = ctx.canvas.height;
    var mx = lienzo(m).ctx; mx.lineCap = "round"; mx.lineJoin = "round"; mx.lineWidth = a + 2; trazarVias(mx, P, b.vias);
    mx.globalCompositeOperation = "source-in";
    var hojaT = document.createElement("canvas"); hojaT.width = m.width; hojaT.height = m.height; teselado(lienzo(hojaT).ctx, f.capas[0], "grayscale(1) contrast(2) brightness(1.1)");
    mx.setTransform(1, 0, 0, 1, 0, 0); mx.drawImage(hojaT, 0, 0);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = "multiply"; ctx.drawImage(m, 0, 0); ctx.restore();
  }

  if (f) {
    ctx.font = "9px Poppins, Arial, sans-serif"; ctx.textAlign = "right"; ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.fillRect(W - 232, H - 15, 232, 15); ctx.fillStyle = PAPER.muted; ctx.fillText("Mapa base © Esri, HERE, Garmin, © OpenStreetMap", W - 5, H - 4);
  }
  // norte
  ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(W - 26, 32, 20, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PAPER.ink; ctx.beginPath(); ctx.moveTo(W - 26, 15); ctx.lineTo(W - 32, 32); ctx.lineTo(W - 26, 28); ctx.lineTo(W - 20, 32); ctx.closePath(); ctx.fill();
  ctx.textAlign = "center"; ctx.textBaseline = "alphabetic"; ctx.font = "700 10px Poppins, Arial, sans-serif"; ctx.fillText("N", W - 26, 45);
  // escala
  var km = [0.05, 0.1, 0.2, 0.5, 1, 2].filter(function (x) { return x * P.pxKm <= W / 4; }).pop() || 0.05, w = km * P.pxKm;
  ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.fillRect(10, H - 36, w + 44, 28);
  ctx.fillStyle = PAPER.ink; ctx.fillRect(20, H - 17, w / 2, 4); ctx.strokeStyle = PAPER.ink; ctx.lineWidth = 1; ctx.strokeRect(20 + w / 2, H - 17, w / 2, 4);
  ctx.font = "600 10px Poppins, Arial, sans-serif"; ctx.fillText("0", 20, H - 22); ctx.fillText(km < 1 ? km * 1000 + " m" : km + " km", 20 + w, H - 22);
}
function ubicacion(cv, b) {
  var c = lienzo(cv), ctx = c.ctx, todo = CIRCUITOS.reduce(function (a, x) { return a.concat([].concat.apply([], x.polys)); }, []), P = proyector(caja(todo), c.W, c.H, 6);
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.W, c.H);
  CIRCUITOS.forEach(function (x) { trazarPolys(ctx, P, x.polys); ctx.fillStyle = "#d5dde3"; ctx.fill("evenodd"); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 0.8; ctx.stroke(); });
  trazarPolys(ctx, P, b.polys); ctx.fillStyle = PAPER.blue; ctx.fill("evenodd"); ctx.strokeStyle = PAPER.blue; ctx.lineWidth = 1; ctx.stroke();
  // los barrios chicos casi no se ven a esta escala: se marcan con un círculo
  var q = P(b.etiqueta); ctx.beginPath(); ctx.arc(q[0], q[1], 9, 0, Math.PI * 2); ctx.strokeStyle = PAPER.blue; ctx.lineWidth = 2; ctx.stroke();
}

/* ---------- Ficha ---------- */
var fichaLista = Promise.resolve();
function mesAnio() { var s = new Date().toLocaleDateString("es-AR", { month: "long", year: "numeric" }).replace(" de ", " "); return s.charAt(0).toUpperCase() + s.slice(1); }
function caratula(b) {
  var largo = b.nombre.length, t = totales(b.red);
  return '<article class="sheet"><div class="cv-top"><div class="cv-mark"><b>Red vial<br><em>por barrio</em></b><span>Fichas técnicas</span></div><img class="cv-city" src="' + $("app-title").closest(".hdr").querySelector("img").src + '" alt="Ciudad SMT"></div>' +
    '<div class="cv-panel"><span class="cv-pill">Ficha de barrio</span><h1 class="' + (largo > 34 ? "l3" : largo > 17 ? "l2" : "") + '">' + esc(b.nombre) + "</h1>" +
    "<p>" + plural(b.circuitos.length, "Circuito electoral ", "Circuitos electorales ") + esc(circuitosTxt(b)) + (b.poblacion == null ? "" : " · " + fmt.format(b.poblacion) + " " + plural(b.poblacion, "habitante", "habitantes")) + " · " + fmt.format(t.cuadras) + " " + plural(t.cuadras, "cuadra", "cuadras") + "</p>" +
    '<ul class="cv-list"><li>Mapa de la red vial</li><li>Cuadras según material</li><li>Población del barrio</li><li>Circuito electoral</li></ul>' +
    '<div class="cv-foot"><div><b>' + esc(CFG.area) + "</b><br>" + esc(CFG.secretaria) + '</div><div class="r"><b>' + esc(mesAnio()) + "</b><br>" + esc(CFG.organismo) + "</div></div></div></article>";
}
function hoja(b) {
  var t = totales(b.red), logo = $("app-title").closest(".hdr").querySelector("img").src, nc = b.circuitos.length;
  var filas = ORDEN.map(function (m) {
    var r = b.red[m], p = t.cuadras ? r.cuadras / t.cuadras * 100 : 0;
    return '<tr><td class="nm"><i class="sw ' + m + '"></i>' + MAT[m].nombre + '</td><td class="barcell"><div class="hbar" style="width:' + p.toFixed(1) + "%;background:" + MAT[m].color + '"></div></td><td class="r q">' + fmt.format(r.cuadras) + '</td><td class="r">' + fmt1.format(p) + '%</td><td class="r">' + fmt1.format(r.km) + "</td></tr>";
  }).join("");
  var tile = function (v, l, chico) { return '<div class="tile"><b' + (chico ? ' class="sm"' : "") + ">" + v + "</b><span>" + l + "</span></div>"; };
  return '<article class="sheet"><div class="pg-head"><div class="ph-sec"><small>Ficha de barrio</small><b>' + esc(b.nombre) + '</b></div><div class="ph-org"><img src="' + logo + '" alt="Ciudad SMT"><i></i><b>Subsecretaría de<br>Gestión Estratégica</b></div></div>' +
    '<div class="side"><div class="rot"><span class="s-top">' + esc(mesAnio()) + '</span><span class="s-bot"><b>Red vial por barrio</b> – ' + esc(CFG.organismo.replace(/^Municipalidad de /, "Ciudad de ")) + "</span></div></div>" +
    '<div class="frame"><div class="band"><h2>Red vial <em>del barrio</em></h2></div><div class="body"><div class="tiles">' +
    tile(b.poblacion == null ? "Sin dato" : fmt.format(b.poblacion), plural(b.poblacion, "Habitante", "Habitantes") + "<small>Censo " + CIUDAD.censo + "</small>", b.poblacion == null) +
    tile(esc(circuitosTxt(b, 3)), plural(nc, "Circuito electoral", "Circuitos electorales"), nc > 1) +
    tile(fmt.format(t.cuadras), plural(t.cuadras, "Cuadra", "Cuadras") + " en total") +
    tile(fmt2.format(b.km2) + "<small> km²</small>", "Superficie") + "</div>" +
    '<div><div class="sh-map"><canvas data-mapa width="1280" height="700"></canvas></div><div class="sh-legend">' +
    ORDEN.map(function (m) { return '<span><i style="background:' + MAT[m].color + '"></i>' + MAT[m].nombre + "</span>"; }).join("") + '<span><i class="otras"></i>Otras calles</span><span><i class="lim"></i>Límite del barrio</span></div></div>' +
    '<div class="sh-cols"><div class="locator"><h3 class="sh-h3">Ubicación</h3><canvas data-ubicacion width="344" height="330"></canvas></div><div><h3 class="sh-h3">Cuadras según material</h3>' +
    '<table class="t"><thead><tr><th>Material</th><th></th><th class="r">Cuadras</th><th class="r">%</th><th class="r">Km</th></tr></thead><tbody>' + filas +
    '</tbody><tfoot><tr><td colspan="2">Total</td><td class="r">' + fmt.format(t.cuadras) + '</td><td class="r">' + (t.cuadras ? "100%" : "–") + '</td><td class="r">' + fmt1.format(t.km) + "</td></tr></tfoot></table></div></div></div>" +
    '<div class="foot"><span><b>Red vial:</b> ' + esc(CFG.fuenteRed) + (b.dentroDe ? " El barrio está dentro de " + esc(POR_ID[b.dentroDe].nombre) + "." : "") + (nc > 1 ? "<br><b>Circuitos:</b> " + esc(circuitosDetalle(b)) + " del barrio." : "") +
    "<br><b>Población:</b> " + (b.poblacion == null ? "el Censo " + CIUDAD.censo + " no cubre este barrio." : esc(CFG.fuentePoblacion)) + '</span><span class="pg">02 / 02</span></div></div></article>';
}
function armarFicha(b) {
  $("sheets").innerHTML = caratula(b) + hoja(b);
  $("viewer-title").textContent = b.rotulo;
  // el mapa ocupa todo el alto que queda libre en la hoja
  var cv = $("sheets").querySelector("canvas[data-mapa]"), sh = cv.closest(".sheet"), body = sh.querySelector(".body"), esc2 = cv.width / cv.getBoundingClientRect().width;
  var libre = sh.querySelector(".foot").getBoundingClientRect().top - body.lastElementChild.getBoundingClientRect().bottom - 10;
  cv.height = Math.round(cv.height + libre * esc2);
  ubicacion($("sheets").querySelector("canvas[data-ubicacion]"), b);
  $("sheets").scrollTop = 0;
  fichaLista = mapaFicha(cv, b);
  return fichaLista;
}
function nombreArchivo(b) { return "Ficha_red_vial_" + b.rotulo.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "") + ".pdf"; }
var armando = false;
function descargar(b) {
  if (armando) return Promise.resolve();
  armando = true;
  var btn = $("btn-pdf"), msg = $("viewer-msg");
  btn.disabled = true; msg.textContent = "Armando el PDF…";
  return fichaLista.then(async function () {
    var pdf = new window.jspdf.jsPDF({ unit: "mm", format: "a4", orientation: "portrait" }), hojas = $("sheets").querySelectorAll(".sheet");
    pdf.setProperties({ title: "Ficha de barrio: " + b.nombre, subject: CFG.titulo, author: CFG.organismo });
    for (var i = 0; i < hojas.length; i++) {
      var c = await window.html2canvas(hojas[i], { scale: 2.5, backgroundColor: "#ffffff", logging: false, ignoreElements: function (e) { return e.classList && e.classList.contains("app"); } });
      if (i) pdf.addPage();
      pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 210, 297);
    }
    pdf.save(nombreArchivo(b));
    msg.textContent = "PDF descargado: " + nombreArchivo(b);
  }).catch(function (e) { msg.textContent = "No se pudo armar el PDF (" + (e && e.message || "error") + "). Probá de nuevo."; }).then(function () { armando = false; btn.disabled = false; });
}
function cerrarFicha() { $("viewer").hidden = true; $("btn-ficha").focus(); }
function iniciarFicha() {
  $("btn-ficha").addEventListener("click", function () {
    var b = POR_ID[state.barrio];
    if (!b || armando) return;
    $("viewer-msg").textContent = "Preparando la ficha…"; $("viewer").hidden = false; $("btn-close").focus();
    // la ficha se escribe con Poppins: hay que esperar a que esté cargada
    Promise.all([400, 600, 700, 800].map(function (w) { return document.fonts.load(w + " 12px Poppins"); })).catch(function () {}).then(function () { armarFicha(b); return descargar(b); });
  });
  $("btn-pdf").addEventListener("click", function () { descargar(POR_ID[state.barrio]); });
  $("btn-close").addEventListener("click", cerrarFicha);
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !$("viewer").hidden) cerrarFicha(); });
}

cargar().then(function () {
  iniciarPanel(); iniciarMapa(); iniciarFicha(); grosor(); dibujarVias(); mostrar();
  $("loading").hidden = true;
}).catch(function (e) {
  $("loading").textContent = "No se pudieron cargar los datos. " + e.message;
  console.error(e);
});
})();
