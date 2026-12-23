/* Configuración de la app: textos, colores y archivos de datos. */
window.APP_CONFIG = {
  titulo: "Red vial por barrio",
  organismo: "Municipalidad de San Miguel de Tucumán",
  area: "Subsecretaría de Gestión Estratégica",
  secretaria: "Secretaría General",

  datos: {
    red: "data/red-vial.geojson",
    barrios: "data/barrios.geojson",
    circuitos: "data/circuitos.geojson",
    ciudad: "data/ciudad.json"
  },

  // Mismos colores que la red vial de "Qué hicimos en los barrios"
  materiales: {
    P: { nombre: "Pavimento", cuadras: "cuadras pavimentadas", color: "#068c30" },
    C: { nombre: "Cordón cuneta", cuadras: "cuadras con cordón cuneta", color: "#f2c200" },
    R: { nombre: "Ripio", cuadras: "cuadras de ripio", color: "#ff2b0f" }
  },

  fuenteRed: "capa municipal de diciembre de 2026 (LiDAR, ortofoto y obras de la gestión).",
  fuentePoblacion: "Censo 2010 (INDEC), estimada para el barrio según la superficie de sus manzanas."
};
