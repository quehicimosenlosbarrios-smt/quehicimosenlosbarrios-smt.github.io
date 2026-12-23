"""Genera los archivos de data/ a partir de la capa definitiva de red vial.

Uso:
  python scripts/preparar_datos.py --red red_vial_definitiva.gpkg --circuitos "CIRCUITOS_ELECTORALES.geojson" \
      --censo "poblacion_por_radio_censo_2022.shp" --manzanas "MANZANAS CORREGIDAS.geojson"

Requiere geopandas. Todas las capas en EPSG:5345; la salida queda en WGS84.
"""
import argparse
import json
import re
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely

CRS = 5345
MATERIAL = {"PAVIMENTO": "P", "CORDON CUNETA": "C", "RIPIO": "R"}
BORDE_M = 15          # una calle pegada al límite (hasta 15 m) se considera del barrio
MIN_LARGO = 0.5       # al menos la mitad de la cuadra tiene que estar en el barrio o sobre su borde
MIN_CIRCUITO = 0.05   # se listan los circuitos con más del 5 % de la superficie del barrio
MIN_CENSO = 0.5       # si el censo cubre menos de la mitad del barrio, la población queda sin dato
MIN_MANZANAS = 0.4    # radio vecino con menos superficie de manzanas que esto: se reparte por superficie total
DEPTO_CAPITAL = "90084"

# columna de habitantes según la capa del censo: la de 2022 trae "total"; la de 2010, "totalpobl"
POBLACION = {"total": 2022, "totalpobl": 2010}


def largo_en(lineas, poligonos):
    return shapely.length(shapely.intersection(lineas, poligonos)) / shapely.length(lineas)


def asignar_barrio(red, barrios):
    """Cada cuadra va a un solo barrio: el que contiene la mayor parte de su largo.

    Devuelve (índice de barrio o -1, lista de barrios contenidos en otro que también la incluyen).
    """
    g, pol = red.geometry.values, barrios.geometry.values
    zona = shapely.buffer(pol, BORDE_M)
    i, b = shapely.STRtree(zona).query(g, predicate="intersects")
    t = pd.DataFrame({"i": i, "b": b, "cerca": largo_en(g[i], zona[b]), "dentro": largo_en(g[i], pol[b])})
    t = t[t.cerca >= MIN_LARGO]

    # barrios dibujados dentro de otro más grande (ej.: A.T.E.P. dentro de Villa 9 de Julio)
    x, y = shapely.STRtree(pol).query(pol, predicate="intersects")
    area = shapely.area(pol)
    adentro = (x != y) & (area[x] < area[y]) & (shapely.area(shapely.intersection(pol[x], pol[y])) > 0.5 * area[x])
    chicos = set(x[adentro])

    # los barrios contenidos no compiten: sus cuadras cuentan en los dos
    principal = np.full(len(red), -1)
    orden = t[~t.b.isin(chicos)].sort_values(["dentro", "cerca"], ascending=False).drop_duplicates("i")
    principal[orden.i] = orden.b
    extra = [[] for _ in range(len(red))]
    for r in t[t.b.isin(chicos)].itertuples():
        if principal[r.i] < 0:
            principal[r.i] = r.b
        else:
            extra[r.i].append(int(r.b))
    return principal, extra, {int(a): int(c) for a, c in zip(x[adentro], y[adentro])}


def poblacion_por_barrio(barrios, censo, manzanas):
    """Reparte la población de cada radio censal entre sus manzanas, por superficie, y suma la parte que cae en cada barrio."""
    p = gpd.overlay(manzanas[["geometry"]], censo[["link", "hab", "geometry"]], how="intersection", keep_geom_type=True)
    # radios de municipios vecinos que la capa de manzanas toca apenas: se reparten en toda su superficie,
    # si no, toda su gente caería en las pocas manzanas del lado de la ciudad
    con_manzana = (p.area.groupby(p.link).sum() / censo.set_index("link").area).reindex(censo.link).fillna(0).values
    vecino = censo[~censo.link.astype(str).str.startswith(DEPTO_CAPITAL) & (con_manzana < MIN_MANZANAS)]
    p = pd.concat([p[~p.link.isin(vecino.link)], vecino], ignore_index=True)
    p["total"] = p.area.groupby(p.link).transform("sum")
    q = gpd.overlay(p, barrios[["id_barrio", "geometry"]], how="intersection", keep_geom_type=True)
    pob = (q.hab * q.area / q.total).groupby(q.id_barrio).sum()
    cobertura = barrios.intersection(censo.union_all()).area / barrios.area
    r = barrios.id_barrio.map(pob)
    return r.where(cobertura >= MIN_CENSO).round()


def coords(geom, dec=6):
    return json.loads(shapely.to_geojson(shapely.set_precision(geom, 10 ** -dec, mode="pointwise")))


def guardar(ruta, contenido):
    ruta.write_text(json.dumps(contenido, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(ruta.name, round(ruta.stat().st_size / 1024), "KB")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for a in ("red", "circuitos", "censo", "manzanas"):
        ap.add_argument("--" + a, required=True)
    ap.add_argument("--salida", default=str(Path(__file__).resolve().parent.parent / "data"))
    a = ap.parse_args()
    salida = Path(a.salida)

    red = gpd.read_file(a.red, layer="red_vial").to_crs(CRS)
    barrios = gpd.read_file(a.red, layer="barrios_resumen").to_crs(CRS)
    circ = gpd.read_file(a.circuitos).to_crs(CRS)
    # la capa de 2010 viene rotulada en POSGAR 94; coincide con 5345 a menos de un metro
    censo = gpd.read_file(a.censo).set_crs(CRS, allow_override=True)
    columna = next((c for c in POBLACION if c in censo), None)
    if columna is None:
        raise SystemExit(f"La capa del censo no tiene columna de habitantes ({', '.join(POBLACION)})")
    anio = POBLACION[columna]
    censo = censo.rename(columns={columna: "hab"})[["link", "hab", "geometry"]]
    mz = gpd.read_file(a.manzanas).to_crs(CRS)
    if "estado_mz" in mz:
        mz = mz[(mz.tipo != "DEFINIR") & (mz.estado_mz != "NO_MANZANA")]
    mz = mz[mz.geometry.notna()]
    for capa in (barrios, circ, censo, mz):
        capa["geometry"] = shapely.make_valid(capa.geometry.values)
    desconocidas = set(red.clase) - set(MATERIAL)
    if desconocidas:
        raise SystemExit(f"Hay valores en 'clase' que no son de la clasificación: {desconocidas}")

    red["m"] = red.clase.map(MATERIAL)
    red["km"] = red.length / 1000
    principal, extra, contenidos = asignar_barrio(red, barrios)

    filas = [(b, i) for i, b in enumerate(principal) if b >= 0] + [(b, i) for i, bs in enumerate(extra) for b in bs]
    f = pd.DataFrame(filas, columns=["b", "i"])
    f["m"], f["km"] = red.m.values[f.i], red.km.values[f.i]
    tot = f.groupby(["b", "m"]).km.agg(["size", "sum"])

    barrios["poblacion"] = poblacion_por_barrio(barrios, censo, mz).values

    circ["nombre"] = circ.NUMERO_CIR.astype(str).str.replace(" ", "")
    ci, cj = shapely.STRtree(circ.geometry.values).query(barrios.geometry.values, predicate="intersects")
    parte = shapely.area(shapely.intersection(barrios.geometry.values[ci], circ.geometry.values[cj])) / barrios.area.values[ci]

    ids = barrios.id_barrio.tolist()
    wb = barrios.to_crs(4326)
    feats, tabla = [], []
    for k, r in enumerate(barrios.itertuples()):
        nombre = re.sub(r"\s+", " ", r.BARRIOS).strip()
        cs = sorted(((circ.nombre[c], float(v)) for c, v in zip(cj[ci == k], parte[ci == k]) if v > MIN_CIRCUITO), key=lambda v: -v[1])
        mat = {m: {"cuadras": int(tot["size"].get((k, m), 0)), "km": round(float(tot["sum"].get((k, m), 0)), 3)} for m in "PCR"}
        pob = None if pd.isna(r.poblacion) else int(r.poblacion)
        pr = {"id": r.id_barrio, "nombre": nombre, "poblacion": pob, "superficie_km2": round(r.geometry.area / 1e6, 3),
              "circuitos": [[n, round(100 * v)] for n, v in cs], "red": mat}
        if k in contenidos:
            pr["dentro_de"] = ids[contenidos[k]]
        feats.append({"type": "Feature", "properties": pr, "geometry": coords(wb.geometry.values[k])})
        fila = {"id_barrio": r.id_barrio, "barrio": nombre, "circuito_principal": cs[0][0] if cs else "", "circuitos": ", ".join(n for n, _ in cs),
                f"poblacion_censo_{anio}": pob, "superficie_km2": pr["superficie_km2"]}
        for m, n in (("P", "pavimento"), ("C", "cordon_cuneta"), ("R", "ripio")):
            fila["cuadras_" + n], fila["km_" + n] = mat[m]["cuadras"], mat[m]["km"]
        fila["cuadras_total"] = sum(v["cuadras"] for v in mat.values())
        tabla.append(fila)
    guardar(salida / "barrios.geojson", {"type": "FeatureCollection", "features": feats})
    t = pd.DataFrame(tabla)
    t[f"poblacion_censo_{anio}"] = t[f"poblacion_censo_{anio}"].astype("Int64")
    t.to_csv(salida / "resumen_barrios.csv", index=False, encoding="utf-8-sig", sep=";", decimal=",")

    wc = circ.to_crs(4326)
    guardar(salida / "circuitos.geojson", {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"nombre": n}, "geometry": coords(g)} for n, g in zip(circ.nombre, wc.geometry.values)]})

    wr = red.to_crs(4326)
    lineas = []
    for k, g in enumerate(wr.geometry.values):
        bs = ([ids[principal[k]]] if principal[k] >= 0 else []) + [ids[b] for b in extra[k]]
        lineas.append({"type": "Feature", "properties": {"id": red.id_tramo[k], "m": red.m[k], "b": bs}, "geometry": coords(shapely.force_2d(g))})
    guardar(salida / "red-vial.geojson", {"type": "FeatureCollection", "features": lineas})

    ciudad = {"poblacion": int(censo[censo.link.astype(str).str.startswith(DEPTO_CAPITAL)].hab.sum()),
              "censo": anio, "barrios": len(barrios), "cuadras_sin_barrio": int((principal < 0).sum()),
              "red": {m: {"cuadras": int((red.m == m).sum()), "km": round(float(red.km[red.m == m].sum()), 3)} for m in "PCR"}}
    guardar(salida / "ciudad.json", ciudad)
    print(ciudad)


if __name__ == "__main__":
    main()
