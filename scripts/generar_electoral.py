"""
Arma data/intervenciones-electoral.json para la app de análisis electoral
(Google Apps Script) a partir de data/intervenciones.csv, que baja la Action
diaria desde GeoGestión.

- Traduce los nombres de GeoGestión a las categorías que usa la app electoral
  (por ejemplo "Plan veredas sanas" -> "Veredas saneadas").
- Asigna el circuito electoral con el mismo criterio que la app "Qué hicimos
  en los barrios": punto en polígono contra data/circuitos.geojson y, si el
  punto cae entre polígonos o fuera del límite, el circuito más cercano a
  menos de 500 m. Las cuadras (filas con el mismo id_cuadra) se arman como
  líneas y toman el circuito del punto medio entre inicio y fin.
- Los registros a más de 500 m de todo circuito no se publican.
- Si data/intervenciones.csv no existe o queda vacío, no toca el archivo anterior.

No necesita librerías externas.
"""
import csv
import json
import math
import os
import sys
from collections import Counter, OrderedDict
from datetime import datetime, timedelta, timezone

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENTRADA = os.path.join(RAIZ, "data", "intervenciones.csv")
CIRCUITOS = os.path.join(RAIZ, "data", "circuitos.geojson")
SALIDA = os.path.join(RAIZ, "data", "intervenciones-electoral.json")


def norm(t):
    t = (t or "").strip().lower()
    for a, b in zip("áéíóúü", "aeiouu"):
        t = t.replace(a, b)
    return " ".join(t.split())


def categoria(fila):
    """Devuelve el nombre de la categoría en la app electoral, o None si no se publica."""
    intervencion = norm(fila.get("intervencion"))
    indicador = norm(fila.get("indicador"))
    tipo = norm(fila.get("tipo"))

    if intervencion == "pavimentacion":
        return "Cuadras pavimentadas"
    if intervencion == "repavimentacion":
        return "Cuadras repavimentadas"
    if intervencion in ("semaforos", "semaforos nuevos"):
        # en la app electoral solo se muestran los semáforos nuevos
        return "Semáforos nuevos" if tipo == "nuevos" else None
    if intervencion == "refugios":
        # comunes + inteligentes
        return "Refugios nuevos"
    if intervencion == "plan veredas sanas":
        return "Veredas saneadas"
    if intervencion == "pintemos la ciudad":
        return "Murales"
    if intervencion == "plazas revalorizadas":
        return "Plazas revalorizadas"
    if intervencion == "mapa verde":
        return {
            "puntos verdes fijos": "Puntos verdes",
            "bolsones": "Bolsones",
            "tulipanes": "Tulipanes",
            "botellones": "Botellones",
            "totem solar": "Totem solar",
        }.get(indicador)
    if intervencion == "alumbrado publico":
        return "Alumbrado público"
    if intervencion == "el gas llega a tu casa":
        return "El gas llega a tu casa"
    if intervencion == "educa":
        return "EDUCÁ"
    return None


# ---------------------------------------------------------------- circuitos

def anillos(geom):
    if geom["type"] == "Polygon":
        return [geom["coordinates"]]
    if geom["type"] == "MultiPolygon":
        return geom["coordinates"]
    return []


def en_anillo(x, y, anillo):
    dentro = False
    j = len(anillo) - 1
    for i in range(len(anillo)):
        xi, yi = anillo[i][0], anillo[i][1]
        xj, yj = anillo[j][0], anillo[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            dentro = not dentro
        j = i
    return dentro


def cargar_circuitos():
    with open(CIRCUITOS, encoding="utf-8") as f:
        gj = json.load(f)
    lista = []
    for ft in gj["features"]:
        nombre = str(ft["properties"].get("nombre", ""))
        codigo = nombre.replace("Circuito", "").replace(" ", "").upper()
        poligonos = anillos(ft["geometry"])
        xs = [p[0] for pol in poligonos for p in pol[0]]
        ys = [p[1] for pol in poligonos for p in pol[0]]
        lista.append((codigo, poligonos, (min(xs), min(ys), max(xs), max(ys))))
    return lista


def distancia_borde(lat, lng, poligonos):
    """Distancia aproximada en metros del punto al borde del polígono (igual que js/app.js)."""
    kx = 111320 * math.cos(math.radians(lat))
    ky = 110540
    mejor = float("inf")
    for pol in poligonos:
        for anillo in pol:
            for i in range(1, len(anillo)):
                ax, ay = (anillo[i - 1][0] - lng) * kx, (anillo[i - 1][1] - lat) * ky
                bx, by = (anillo[i][0] - lng) * kx, (anillo[i][1] - lat) * ky
                dx, dy = bx - ax, by - ay
                largo = dx * dx + dy * dy
                t = max(0.0, min(1.0, -(ax * dx + ay * dy) / largo)) if largo else 0.0
                mejor = min(mejor, math.hypot(ax + t * dx, ay + t * dy))
    return mejor


def buscar_circuito(circuitos, lat, lng, max_metros=500):
    """
    Mismo criterio que la app "Qué hicimos en los barrios" (js/app.js, featureAt):
    el circuito que contiene el punto o, si cae en una rendija entre polígonos
    (p. ej. sobre una avenida) o fuera del límite, el más cercano a menos de 500 m.
    """
    for codigo, poligonos, (x0, y0, x1, y1) in circuitos:
        if not (x0 <= lng <= x1 and y0 <= lat <= y1):
            continue
        for pol in poligonos:
            if en_anillo(lng, lat, pol[0]) and not any(en_anillo(lng, lat, h) for h in pol[1:]):
                return codigo
    mejor, mejor_d = None, max_metros
    for codigo, poligonos, _bbox in circuitos:
        d = distancia_borde(lat, lng, poligonos)
        if d < mejor_d:
            mejor, mejor_d = codigo, d
    return mejor


def num(v):
    try:
        x = float(str(v).replace(",", "."))
    except (TypeError, ValueError):
        return None
    return x if x == x else None


# ---------------------------------------------------------------- principal

def main():
    if not os.path.exists(ENTRADA):
        print("No existe data/intervenciones.csv: no se genera nada.")
        return 0

    with open(ENTRADA, encoding="utf-8") as f:
        filas = list(csv.DictReader(f))
    if not filas:
        print("data/intervenciones.csv está vacío: se mantiene el archivo anterior.")
        return 0

    circuitos = cargar_circuitos()
    datos = OrderedDict()
    cuadras = OrderedDict()  # (categoria, id_cuadra) -> filas
    fuera = Counter()

    for fila in filas:
        cat = categoria(fila)
        if not cat:
            continue
        lat, lng = num(fila.get("latitud")), num(fila.get("longitud"))
        if lat is None or lng is None:
            fuera[cat] += 1
            continue
        id_cuadra = (fila.get("id_cuadra") or "").strip()
        if id_cuadra:
            cuadras.setdefault((cat, id_cuadra), []).append((lat, lng, fila))
            continue

        circuito = buscar_circuito(circuitos, lat, lng)
        if not circuito:
            fuera[cat] += 1
            continue
        item = {"tipo": cat, "circuito": circuito, "lat": round(lat, 7), "lng": round(lng, 7)}
        for campo, col in (("direccion", "direccion"), ("barrio", "barrio"), ("estado", "estado")):
            v = (fila.get(col) or "").strip()
            if v:
                item[campo] = v
        if cat == "Refugios nuevos" and fila.get("tipo"):
            item["nombre"] = "Refugio " + fila["tipo"].strip().lower()
        datos.setdefault(cat, []).append(item)

    for (cat, _id), puntos in cuadras.items():
        if len(puntos) < 2:
            fuera[cat] += 1
            continue
        # circuito según el punto medio entre inicio y fin (igual que js/app.js)
        a, b = puntos[0], puntos[-1]
        circuito = buscar_circuito(circuitos, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        if not circuito:
            fuera[cat] += 1
            continue
        fila = puntos[0][2]
        item = {
            "tipo": cat,
            "circuito": circuito,
            "geometria": "LineString",
            "coordenadas": [[round(p[0], 7), round(p[1], 7)] for p in puntos],
        }
        if (fila.get("direccion") or "").strip():
            item["direccion"] = fila["direccion"].strip()
        datos.setdefault(cat, []).append(item)

    fecha = None
    act = os.path.join(RAIZ, "data", "actualizacion.json")
    if os.path.exists(act):
        with open(act, encoding="utf-8") as f:
            fecha = json.load(f).get("fecha")
    if not fecha:
        fecha = (datetime.now(timezone.utc) - timedelta(hours=3)).strftime("%Y-%m-%d %H:%M")

    salida = {
        "fuente": "GeoGestión",
        "actualizacion": fecha,
        "categorias": {k: len(v) for k, v in datos.items()},
        "datos": datos,
    }
    tmp = SALIDA + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(salida, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, SALIDA)

    for k, v in datos.items():
        print(f"{k}: {len(v)}")
    if fuera:
        print("Sin circuito (no se publican):", dict(fuera))
    return 0


if __name__ == "__main__":
    sys.exit(main())
