# Red vial por barrio

Mapa de la red vial de San Miguel de Tucumán por material (pavimento, cordón cuneta y ripio), con filtro por barrio y ficha del barrio en PDF. Sigue el diseño de [Qué hicimos en los barrios](https://quehicimosenlosbarrios-smt.github.io/).

Es una página estática: no necesita servidor propio ni compilación. Para probarla en una computadora: `python -m http.server` dentro de la carpeta y abrir `http://localhost:8000`.

## Datos

| Archivo | Contenido | Origen |
|---|---|---|
| `data/red-vial.geojson` | Cada cuadra con su material (`m`: P, C o R) y su barrio (`b`) | `red_vial_definitiva.gpkg`, capa `red_vial`, columna `clase` |
| `data/barrios.geojson` | Límite, población, superficie, circuitos y cantidades de cada barrio | Capa `barrios_resumen` del mismo archivo, más el cruce |
| `data/circuitos.geojson` | Circuitos electorales | `CIRCUITOS_ELECTORALES.geojson` |
| `data/ciudad.json` | Totales de la ciudad | Suma de las capas |
| `data/resumen_barrios.csv` | La misma información por barrio, para abrir en Excel | |

### Actualizar los datos

Si cambia la capa de red vial, volver a correr (requiere Python con `geopandas`):

```
python scripts/preparar_datos.py --red red_vial_definitiva.gpkg --circuitos "CIRCUITOS_ELECTORALES.geojson" --censo "poblacion_por_radio_censo_2022.shp" --manzanas "MANZANAS CORREGIDAS.geojson"
```

La población sale del Censo 2022 por radio censal, tomado de la página de la Provincia. El script reconoce también la capa de 2010 y toma el año de ahí; si se cambia el censo, hay que actualizar el texto de la fuente en `config.js` (`fuentePoblacion`).

### Cómo se calcula

- **Cuadras y km:** cada cuadra cuenta en un solo barrio, el que contiene la mayor parte de su largo. Una calle del borde compartida por dos barrios cuenta en uno solo. Tiene que estar al menos la mitad dentro del barrio o a menos de 15 m de su límite; si no, cuenta solo en el total de la ciudad.
- **Barrios dentro de otro** (por ejemplo A.T.E.P. dentro de Villa 9 de Julio): sus cuadras cuentan en los dos. Por eso la suma de los barrios no es el total de la ciudad.
- **Población:** la de cada radio censal se reparte entre sus manzanas según la superficie y se suma la parte que cae en el barrio. Los radios de municipios vecinos que casi no tienen manzanas en la capa se reparten en toda su superficie. Si el censo cubre menos de la mitad del barrio, queda "Sin dato".
- **Circuito electoral:** los que ocupan más del 5% de la superficie del barrio, del mayor al menor.

## Textos y colores

Están en `config.js`. El código de la app está en `js/app.js` y el diseño en `css/app.css`. Las librerías (Leaflet, jsPDF, html2canvas) y la tipografía Poppins están copiadas en `lib/`.
