# Integración con SIRF

SIRF sigue siendo el punto de venta. La web no se conecta al SQL Server: un agente local lee SIRF en
**solo lectura** y empuja catálogo y ventas por HTTPS. El stock se descuenta en la web con sus propios
lotes (FEFO); SIRF nunca se modifica.

## Qué importa

### Catálogo (`POST /api/integrations/sirf/catalog`)

- Todas las presentaciones **activas** de SIRF (≈20.000), en lotes de hasta 200.
- Cada presentación se mapea a un producto:
  - código `SIRF-<presentacionId>`;
  - si ya existe un producto con el mismo código de barras, se vincula en lugar de duplicarlo;
  - el código de barras solo se escribe si no pertenece a otro producto.
- Reenviar un lote es seguro: el mapeo externo (`external_products`) y el código hacen la operación
  idempotente. En cada pasada se actualizan nombre, presentación, laboratorio, droga, concentración,
  forma farmacéutica y precio.
- Las presentaciones dadas de baja en SIRF no se borran de la web (quedan para el historial).

### Ventas (`POST /api/integrations/sirf/sales`)

- Solo tickets (`tipoOperacionVentaId = 'T'`) y anulaciones (`'A'`). Las consultas `'C'` no se importan.
- El cursor es un archivo local con el último `ventaCabeceraId` procesado. En la primera ejecución
  arranca en la última venta existente: **no se importa historial anterior**.
- Cada ticket se guarda primero como `PENDING_STOCK` con sus ítems. Después, en una transacción por
  venta, se planifica la salida FEFO de todos los ítems:
  - si alcanza el stock, se escriben los movimientos `EXIT` y la venta queda `IMPORTED`;
  - si falta stock, la venta queda `PENDING_STOCK` y se informan los faltantes (no se descuenta nada);
  - reintentar la misma venta no duplica movimientos.
- Cuando llega una anulación `'A'`, la venta original pasa a `CANCELLED` y se devuelven exactamente
  las unidades y lotes que se habían descontado (una sola vez). Si la venta original es anterior a la
  integración, la anulación se ignora.
- Los movimientos llevan `referenceType = 'sirf_sale' | 'sirf_cancellation'` y el `ventaCabeceraId`
  como referencia, así se pueden auditar desde Movimientos.
- El agente reintenta las ventas pendientes al arrancar y cada ~30 minutos
  (`POST /api/integrations/sirf/sales/retry`): si se cargaron los lotes, pasan a `IMPORTED` sin
  duplicar movimientos.

> **Stock:** la web solo puede descontar lotes cargados en la web. SIRF no aporta lote ni vencimiento
> (y su tabla `stock` está inconsistente), por eso no se importa stock desde SIRF. Mientras no haya
> lotes, las ventas quedan visibles como **Pendientes de stock** en `/ventas`.

## Puesta en marcha

### 1. Variables en Railway (servicio `web`)

| Variable | Obligatoria | Descripción |
| --- | --- | --- |
| `SIRF_SYNC_SECRET` | Sí | Secreto compartido, mínimo 32 caracteres. Sin él los endpoints responden 503. |
| `SIRF_SYNC_USER_ID` | No | UUID del usuario que figura en los movimientos. Por defecto, el admin activo más antiguo. |

Generar el secreto:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 2. Desplegar

El servicio está conectado a `calotwm/farmaciacabaleiro` rama `main`. Al hacer push, Railway ejecuta
`prisma migrate deploy`, el seed y el build.

### 3. Configurar el agente en la PC de la farmacia

El agente es `scripts/sirf-agent.ps1` (PowerShell 5.1 o superior, sin Node). La configuración vive
fuera del repo:

`%LOCALAPPDATA%\FarmaciaCabaleiro\sirf-agent.json`

```json
{
  "SirfConnectionString": "Server=localhost;Database=SIRF;User Id=sa;Password=...;TrustServerCertificate=True;Encrypt=False",
  "WebAppUrl": "https://farmaciacabaleiro.up.railway.app",
  "SyncSecret": "el-mismo-SIRF_SYNC_SECRET",
  "TimeZoneOffset": "-03:00"
}
```

También se puede pasar el secreto por entorno: `SIRF_SYNC_SECRET`, `SIRF_WEBAPP_URL` y
`SIRF_CONNECTION_STRING` tienen prioridad sobre el JSON.

### 4. Importar el catálogo (una vez, y luego cuando cambien precios)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\sirf-agent.ps1 -Mode catalog
```

### 5. Iniciar el cursor de ventas

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\sirf-agent.ps1 -Mode sales -InitCursorOnly
```

Esto fija el cursor en la última venta actual y no importa nada. Es el paso que garantiza "solo desde
ahora".

### 6. Sincronizar ventas

Una pasada (útil para probar):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\sirf-agent.ps1 -Mode sales
```

En producción, dejarlo corriendo:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\sirf-agent.ps1 -Mode sales -Loop
```

O crear una tarea al iniciar sesión:

```powershell
schtasks /Create /TN "Farmacia Cabaleiro - SIRF" /SC ONLOGON /RL LIMITED `
  /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"C:\ruta\a\scripts\sirf-agent.ps1\" -Mode sales -Loop" /F
```

El agente guarda cursor y log en `%LOCALAPPDATA%\FarmaciaCabaleiro\`:

- `sirf-agent-state.json`: cursor (`lastSaleId`).
- `sirf-agent.log`: actividad y errores.

Reintenta automáticamente errores de red y 5xx. Ante un 4xx se detiene sin avanzar el cursor para no
perder la venta.

## Comportamiento ante errores

- **401**: el secreto del agente no coincide con `SIRF_SYNC_SECRET`.
- **503**: falta `SIRF_SYNC_SECRET` o no hay un admin activo para atribuir los movimientos.
- **409**: producto inexistente o problema de datos; revisar el log.
- **Pendiente de stock**: cargar los lotes en la web; la venta no se reintenta sola. Se puede volver a
  enviar la misma venta (el cursor se puede rebobinar editando `lastSaleId`) y el servidor la procesa
  sin duplicar nada.

## Archivos principales

- `prisma/schema.prisma` y `prisma/migrations/20261205000000_sirf_integration`: modelos externos.
- `src/modules/integrations/sirf/`: contratos, catálogo, ventas, consultas y tabla de la UI.
- `src/app/api/integrations/sirf/`: endpoints autenticados con bearer.
- `src/app/(app)/ventas/page.tsx`: listado de ventas importadas.
- `scripts/sirf-agent.ps1`: agente local.
