# Intervenciones en los barrios

Mapa de las intervenciones municipales en San Miguel de Tucumán, con filtros por circuito electoral, barrio y tipo de intervención, y ficha técnica del circuito en PDF.

App publicada: https://quehicimosenlosbarrios-smt.github.io

## De dónde salen los datos

| Qué | Archivo | ¿Cambia? |
|---|---|---|
| Circuitos electorales | `data/circuitos.geojson` | No, es fijo |
| Límites de barrios | `data/barrios.geojson` | No, es fijo |
| Intervenciones | `data/intervenciones.csv`, descargado de GeoGestión | Sí, se actualiza todos los días |
| Distritos de Presupuesto Participativo | `data/distritos.geojson` | No, es fijo |
| Cruce circuitos × distritos | `data/circuito-distrito.json` (`scripts/cruce_distritos.py`) | Solo si cambia un mapa |
| Ganadores de Presupuesto Participativo | `data/presupuesto-participativo-2025.json`, descargado de presupuestoparticipativo.smt.gob.ar | Sí, se actualiza todos los días (etapa de la obra) |
| Red vial por material | `data/red-vial.geojson` y `data/red-vial-zonas.json`, de la hoja "Red vial de la ciudad" del Power BI de la Subsecretaría | No: si cambia, correr `python scripts/red_vial.py archivo.pbix` |
| Fotos de los refugios | `img/fotos/`, bajadas de GeoGestión y achicadas a 640 px | Sí, con la descarga diaria (solo las nuevas) |

Mientras `data/intervenciones.csv` no exista, la app muestra datos de ejemplo (`data/ejemplo-intervenciones-smt.csv`).

Los GeoJSON originales vienen en EPSG:5345 (POSGAR 2007 / Argentina 3) y se convirtieron a WGS84. Cada barrio guarda en `circuitos` la lista de circuitos con los que se superpone (más del 5 % de su superficie), porque hay barrios que cruzan el límite de un circuito, y en `distritos` lo mismo para los distritos.

### Circuitos y distritos

En el panel, "Ver por" cambia el mapa y la ficha técnica entre circuitos electorales y distritos de Presupuesto Participativo.

- Ficha de un **circuito**: muestra el proyecto ganador del distrito con el que comparte más superficie, con ese porcentaje.
- Ficha de un **distrito**: muestra su propio ganador y los circuitos electorales que caen en él. Electores y escuelas del distrito son estimados: cada circuito suma según la parte de su superficie que cae dentro del distrito.

## Cómo tiene que ser la planilla

Una fila por intervención, con estas columnas (los nombres pueden variar en mayúsculas o tildes):

| intervencion | direccion | barrio | latitud | longitud | id_cuadra |
|---|---|---|---|---|---|
| Luminarias | San Martín 1200 | Barrio Sur | -26.8301 | -65.2034 | |
| Pavimentación | Lavalle al 900 | Villa Luján | -26.8155 | -65.2290 | C-0012 |
| Pavimentación | Lavalle al 900 | Villa Luján | -26.8164 | -65.2291 | C-0012 |

- **intervencion** es el tipo (Pavimentación, Luminarias, Refugios…). Cada valor distinto aparece como un filtro.
- Las calles ocupan **dos filas con el mismo `id_cuadra`**: la primera con el punto de inicio y la segunda con el punto final. Las intervenciones puntuales dejan `id_cuadra` vacío.
- El **circuito** y el **barrio** se calculan con la ubicación del punto. El barrio escrito en la planilla solo se usa si el punto cae fuera de todos los barrios.

## Descarga automática desde GeoGestión

La Action **Actualizar datos desde GeoGestión** (`.github/workflows/actualizar-datos.yml`) corre todos los días a las 6:00 de Tucumán. Inicia sesión en [GeoGestión](https://smtendatos.gob.ar/apps/GeoGestion/), descarga todos los puntos y líneas, y guarda `data/intervenciones.csv` con `scripts/descargar_geogestion.py`. Si los datos no cambiaron no hace commit.

- Solo se publican los programas, indicadores, estados y tipos listados en `data/filtro-intervenciones.json`. Cada regla dice además con qué nombre aparece en la app (por ejemplo, los tres indicadores de pavimento nuevo salen como **Pavimentación** y la repavimentación aparte). Para sumar o quitar algo alcanza con editar ese archivo; el cambio se aplica en la próxima descarga.
- Una regla con `"diferenciar_por": "indicador"` o `"tipo"` separa ese programa en subgrupos con colores propios en la ficha técnica (hoy Mapa verde por indicador y Refugios por tipo).
- Cada descarga deja la fecha en `data/actualizacion.json`; la ficha la muestra en el pie ("Fuente: GeoGestión, actualizada al …").
- `data/electores.json` (padrón: electores y escuelas por circuito) y `data/concejales2023.json` (las 3 listas más votadas a concejal en 2023 por circuito) alimentan la síntesis y la hoja del plano de la ficha.
- **intervencion** es ese nombre; el programa, indicador, ámbito, estado, tipo y verificación quedan como columnas extra.
- Cada línea o polígono pasa a filas con el mismo `id_cuadra` (`L-` + id del punto), una por vértice.
- No se publican los registros con verificación **Rechazado**.
- Si la descarga falla o viene vacía, el archivo anterior no se toca.

### Archivo para la app de análisis electoral

Después de la descarga, `scripts/generar_electoral.py` arma `data/intervenciones-electoral.json`, que lee la app de análisis electoral (Google Apps Script) para el mapa y las cantidades por circuito.

- Usa las categorías de esa app: Semáforos nuevos (solo tipo *Nuevos*), Refugios nuevos (comunes + inteligentes), Veredas saneadas, Plazas revalorizadas, Murales, Puntos verdes, Bolsones, Tulipanes, Botellones, Totem solar, Cuadras pavimentadas, Cuadras repavimentadas, Alumbrado público, El gas llega a tu casa y EDUCÁ.
- El circuito se asigna con el mismo criterio que esta app: punto en polígono con `data/circuitos.geojson` y, si cae entre polígonos o fuera del límite, el circuito más cercano a menos de 500 m. Las cuadras toman el circuito del punto medio entre inicio y fin. Así las cantidades coinciden con las de la ficha técnica.
- No necesita librerías externas. Si falla, la Action sigue y queda el archivo anterior.

### Cargar el usuario y la contraseña (una sola vez)

1. En GitHub, abrir el repositorio y entrar a **Settings > Secrets and variables > Actions**.
2. **New repository secret**: nombre `GEOGESTION_CUIL`, valor el CUIL con el que se entra a GeoGestión.
3. **New repository secret**: nombre `GEOGESTION_PASSWORD`, valor la contraseña.
4. Para probar sin esperar al día siguiente: **Actions > Actualizar datos desde GeoGestión > Run workflow**.

Los secretos no se ven en el código ni en los registros de la Action.

## Usar otra planilla

Si en algún momento se quiere leer otra fuente, `planillaCSV` en `config.js` acepta cualquier CSV publicado (por ejemplo una Google Sheet: **Archivo > Compartir > Publicar en la web**, formato .csv).
