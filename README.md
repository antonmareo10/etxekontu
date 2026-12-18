# Etxekontu

**Zenbat kostatzen zaizu zure etxearen letra? · ¿Cuánto te cuesta la letra de tu casa?**

Escribe una dirección de Euskadi y Etxekontu busca los certificados energéticos de ese portal en el registro oficial del Gobierno Vasco. Para cada vivienda enseña la letra y la traduce a euros: lo que costaría al año la calefacción y el agua caliente según el propio certificado. También la compara con su municipio y con toda Euskadi, y avisa si el certificado ha caducado.

Funciona en euskera y en castellano, en móvil y en ordenador, sin registro ni cookies.

## Datos

| Qué | De dónde | Cómo |
|---|---|---|
| Certificados de cada portal | API REST de eficiencia energética, Gobierno Vasco (`api.euskadi.eus/energy-efficiency`), endpoints histórico y `v2` | En directo desde el navegador |
| Antigüedad de las viviendas del municipio | API de Udalmap, indicador 69 (`api.euskadi.eus/udalmap`) | En directo desde el navegador |
| Distribución por letra y coste por municipio | Registro de certificados de eficiencia energética (CSV de Open Data Euskadi, 16-12-2026) | Agregado una vez (`data/*.json`) |
| Precios de la energía | Eurostat `nrg_pc_204` y `nrg_pc_202` (1.er semestre de 2026), Boletín Petrolero, BOE (butano), AVEBIOM (pellet) | Tabla en la propia web |

Los datos de Open Data Euskadi se usan con licencia CC BY 4.0.

## Cómo se calcula el coste

1. Si el certificado trae el consumo de energía final por fuente (gas, electricidad, gasóleo…), se multiplica cada fuente por su precio.
2. Si no, se parte de la energía primaria no renovable de calefacción y agua caliente y se pasa a energía final con los coeficientes oficiales de paso del RITE.
3. Se multiplica por la superficie de la vivienda.

Es un coste **teórico**: el que tendría la casa si se calentara a la temperatura de confort todo el invierno. Muchas familias gastan menos porque pasan frío. Sirve para comparar viviendas, no para adivinar una factura.

## Técnica

- HTML, CSS y JavaScript sin dependencias ni compilación.
- Accesible: WCAG 2.2 AA (revisado con axe-core y teclado), gráficos con tabla de datos alternativa.
- Privacidad: el navegador habla directamente con la API del Gobierno Vasco; no hay servidor propio, analítica ni cookies.
- Publicada en Vercel como sitio estático (`vercel.json` con cabeceras de seguridad).

Para probarla en local: `python -m http.server` y abrir `http://localhost:8000`.

## Licencia

Código: MIT. Autor: Antonio González Fernández.
