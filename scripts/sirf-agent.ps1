<#
.SYNOPSIS
  Puente entre SIRF (SQL Server local) y la web de Farmacia Cabaleiro.

.DESCRIPTION
  Dos modos:
    catalog  Envía todas las presentaciones activas de SIRF, en lotes, al catálogo de la web.
    sales    Lee los tickets nuevos (tipo T) y las anulaciones (tipo A) desde un cursor persistente
             y los envía a la web. En la primera ejecución el cursor arranca en la última venta
             existente, así que NO importa el historial anterior.

  El stock nunca se envía desde SIRF: la web descuenta sus propios lotes (FEFO). Una venta sin stock
  suficiente queda en estado PENDING_STOCK y se puede reintentar.

.PARAMETER Mode
  catalog o sales.

.PARAMETER Loop
  En sales, queda corriendo y consulta cada PollSeconds. Sin este switch procesa una tanda y termina.

.PARAMETER BatchSize
  Presentaciones por request de catálogo (máx. 200) o ventas por tanda.

.PARAMETER PollSeconds
  Espera entre consultas cuando no hay ventas nuevas y se usa -Loop.

.PARAMETER ConfigPath
  JSON con SirfConnectionString, WebAppUrl, SyncSecret y, opcional, TimeZoneOffset.
  Por defecto: %LOCALAPPDATA%\FarmaciaCabaleiro\sirf-agent.json

.PARAMETER StatePath
  Archivo del cursor de ventas. Por defecto: %LOCALAPPDATA%\FarmaciaCabaleiro\sirf-agent-state.json

.PARAMETER InitCursorOnly
  En sales, solo crea el cursor en la última venta actual y sale (no importa nada).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\sirf-agent.ps1 -Mode catalog

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\sirf-agent.ps1 -Mode sales -Loop
#>
[CmdletBinding()]
param(
  [ValidateSet("catalog", "sales")]
  [string]$Mode = "sales",
  [switch]$Loop,
  [ValidateRange(1, 200)]
  [int]$BatchSize = 200,
  [ValidateRange(5, 3600)]
  [int]$PollSeconds = 30,
  [string]$ConfigPath,
  [string]$StatePath,
  [switch]$InitCursorOnly
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Get-DefaultDataDir {
  $base = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { $env:TEMP }
  $dir = Join-Path $base "FarmaciaCabaleiro"
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  return $dir
}

$DataDir = Get-DefaultDataDir
if (-not $ConfigPath) { $ConfigPath = Join-Path $DataDir "sirf-agent.json" }
if (-not $StatePath) { $StatePath = Join-Path $DataDir "sirf-agent-state.json" }
$LogPath = Join-Path $DataDir "sirf-agent.log"

function Write-Log {
  param([string]$Level, [string]$Message)
  $line = "{0} [{1}] {2}" -f (Get-Date).ToString("yyyy-MM-dd HH:mm:ss"), $Level, $Message
  Write-Host $line
  try {
    if ((Test-Path $LogPath) -and ((Get-Item $LogPath).Length -gt 10MB)) {
      Move-Item -Force $LogPath "$LogPath.1"
    }
    Add-Content -Path $LogPath -Value $line -Encoding UTF8
  } catch {
    # El log no debe tumbar la sincronización.
  }
}

function Read-JsonFile {
  param([string]$Path)
  if (-not (Test-Path $Path)) { throw "No existe el archivo de configuración: $Path" }
  return (Get-Content -Path $Path -Raw -Encoding UTF8 | ConvertFrom-Json)
}

function Write-State {
  param([int]$LastSaleId)
  $dir = Split-Path -Parent $StatePath
  if ($dir) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  $payload = [ordered]@{
    lastSaleId = $LastSaleId
    updatedAt  = (Get-Date).ToString("o")
  } | ConvertTo-Json
  $tmp = "$StatePath.tmp"
  [IO.File]::WriteAllText($tmp, $payload, (New-Object Text.UTF8Encoding($false)))
  Move-Item -Force $tmp $StatePath
}

function Format-Text {
  param($Value)
  if ($null -eq $Value -or $Value -is [DBNull]) { return $null }
  $text = ([string]$Value).Trim()
  if ($text.Length -eq 0) { return $null }
  return $text
}

function Format-Money {
  param($Value, [decimal]$Max = 0)
  if ($null -eq $Value -or $Value -is [DBNull]) { return "0.00" }
  $amount = [decimal]$Value
  if ($Max -gt 0 -and $amount -gt $Max) { $amount = $Max }
  if ($amount -lt 0) { $amount = 0 }
  return $amount.ToString("0.00", [Globalization.CultureInfo]::InvariantCulture)
}

function Format-IsoDate {
  param($Value)
  if ($null -eq $Value -or $Value -is [DBNull]) { return $null }
  return ([datetime]$Value).ToString("yyyy-MM-ddTHH:mm:ss") + $script:TimeZoneOffset
}

function Get-Field {
  param($Row, [string]$Name)
  $value = $Row[$Name]
  if ($null -eq $value -or $value -is [DBNull]) { return $null }
  return $value
}

function Open-SirfConnection {
  $connection = New-Object System.Data.SqlClient.SqlConnection $script:SirfConnectionString
  $connection.Open()
  return $connection
}

function Invoke-SirfQuery {
  param($Connection, [string]$Sql, [hashtable]$Parameters = @{})
  $command = $Connection.CreateCommand()
  $command.CommandText = $Sql
  $command.CommandTimeout = 180
  foreach ($name in $Parameters.Keys) {
    [void]$command.Parameters.AddWithValue("@$name", $Parameters[$name])
  }
  $adapter = New-Object System.Data.SqlClient.SqlDataAdapter $command
  $table = New-Object System.Data.DataTable
  [void]$adapter.Fill($table)
  return ,$table
}

function New-ProductObject {
  param($Row)
  return [ordered]@{
    presentacionId    = [int](Get-Field $Row "presentacionId")
    producto          = [string](Get-Field $Row "producto")
    presentacion      = Format-Text (Get-Field $Row "presentacion")
    codigoBarra       = Format-Text (Get-Field $Row "codigoBarra")
    precioPublico     = Format-Money (Get-Field $Row "precioPublico") 9999999999.99
    laboratorio       = Format-Text (Get-Field $Row "laboratorio")
    droga             = Format-Text (Get-Field $Row "droga")
    concentracion     = Format-Text (Get-Field $Row "concentracion")
    formaFarmaceutica = Format-Text (Get-Field $Row "formaFarmaceutica")
    categoria         = Format-Text (Get-Field $Row "categoria")
  }
}

function Invoke-SirfPost {
  param([string]$Path, $Payload)
  $uri = "$script:WebAppUrl$Path"
  $json = ConvertTo-Json -InputObject $Payload -Depth 12 -Compress
  $body = [Text.Encoding]::UTF8.GetBytes($json)
  $attempt = 0
  $maxAttempts = 6

  while ($true) {
    $attempt += 1
    try {
      return Invoke-RestMethod -Uri $uri -Method Post -TimeoutSec 240 `
        -Headers @{ Authorization = "Bearer $script:SyncSecret" } `
        -ContentType "application/json; charset=utf-8" -Body $body
    } catch {
      $status = $null
      $detail = $null
      if ($_.Exception.Response) {
        $response = $_.Exception.Response
        $status = [int]$response.StatusCode
        try {
          $reader = New-Object IO.StreamReader($response.GetResponseStream())
          $detail = $reader.ReadToEnd()
        } catch { }
      }

      $transient = ($null -eq $status) -or ($status -eq 408) -or ($status -eq 429) -or ($status -ge 500)
      if (-not $transient -or $attempt -ge $maxAttempts) {
        $suffix = if ($detail) { " Respuesta: $detail" } else { "" }
        throw "POST $Path falló (HTTP $status, intento $attempt).$suffix $($_.Exception.Message)"
      }

      $wait = [math]::Min(60, [math]::Pow(2, $attempt))
      Write-Log "WARN" "POST $Path falló (HTTP $status). Reintento $attempt/$maxAttempts en $wait s."
      Start-Sleep -Seconds $wait
    }
  }
}

function Invoke-RetryPending {
  try {
    $result = Invoke-SirfPost "/api/integrations/sirf/sales/retry" @{ limit = 20 }
    if ([int]$result.imported -gt 0) {
      Write-Log "INFO" ("Pendientes: {0} revisadas, {1} importadas, {2} siguen sin stock." -f `
          $result.attempted, $result.imported, $result.pending)
    }
  } catch {
    Write-Log "WARN" "No se pudieron reintentar ventas pendientes: $($_.Exception.Message)"
  }
}

# ---------------------------------------------------------------------------
# Configuración
# ---------------------------------------------------------------------------

$config = Read-JsonFile $ConfigPath
$script:SirfConnectionString = $config.SirfConnectionString
$script:WebAppUrl = $config.WebAppUrl
$script:SyncSecret = $config.SyncSecret
$script:TimeZoneOffset = "-03:00"
if ($env:SIRF_CONNECTION_STRING) { $script:SirfConnectionString = $env:SIRF_CONNECTION_STRING }
if ($env:SIRF_WEBAPP_URL) { $script:WebAppUrl = $env:SIRF_WEBAPP_URL }
if ($env:SIRF_SYNC_SECRET) { $script:SyncSecret = $env:SIRF_SYNC_SECRET }
if ($config.TimeZoneOffset) { $script:TimeZoneOffset = [string]$config.TimeZoneOffset }
$script:WebAppUrl = ([string]$script:WebAppUrl).TrimEnd("/")

if (-not $script:SirfConnectionString) { throw "Falta SirfConnectionString en $ConfigPath" }
if (-not $script:WebAppUrl) { throw "Falta WebAppUrl en $ConfigPath" }
if (-not $script:SyncSecret) { throw "Falta SyncSecret en $ConfigPath" }

$singleInstance = New-Object System.Threading.Mutex($false, "Local\FarmaciaCabaleiroSirfAgent")
if (-not $singleInstance.WaitOne(0)) {
  Write-Log "ERROR" "Ya hay otra instancia del agente ejecutándose."
  exit 2
}

$connection = $null
try {
  $connection = Open-SirfConnection
  Write-Log "INFO" "Conectado a SIRF. Modo=$Mode."

  if ($Mode -eq "catalog") {
    $catalogSql = @'
SELECT TOP (@take)
       p.presentacionId,
       pr.nombre AS producto,
       p.nombre AS presentacion,
       p.codigoBarra,
       p.precioPublico,
       l.nombre AS laboratorio,
       tp.nombre AS categoria,
       ff.nombre AS formaFarmaceutica,
       d.droga,
       d.concentracion
FROM presentacion p
JOIN producto pr ON pr.productoId = p.productoId
LEFT JOIN laboratorio l ON l.laboratorioId = p.laboratorioId
LEFT JOIN formaFarmaceutica ff ON ff.formaFarmaceuticaId = p.formaFarmaceuticaId
LEFT JOIN subtipoProducto sp ON sp.subtipoProductoId = pr.subtipoProductoId
LEFT JOIN tipoProducto tp ON tp.tipoProductoId = sp.tipoProductoId
OUTER APPLY (
  SELECT TOP 1 dd.nombre AS droga, pd.concentracion AS concentracion
  FROM productoDroga pd
  JOIN droga dd ON dd.drogaId = pd.drogaId
  WHERE pd.presentacionId = p.presentacionId AND pd.esPrincipal = 1
) d
WHERE p.activa = 1 AND p.presentacionId > @after
ORDER BY p.presentacionId
'@

    $after = 0
    $total = 0
    $created = 0
    $updated = 0
    $linked = 0

    while ($true) {
      $rows = Invoke-SirfQuery $connection $catalogSql @{ after = $after; take = $BatchSize }
      if ($rows.Rows.Count -eq 0) { break }

      $items = @($rows.Rows | ForEach-Object { New-ProductObject $_ })
      $result = Invoke-SirfPost "/api/integrations/sirf/catalog" @{ presentations = $items }

      $after = [int]$items[$items.Count - 1].presentacionId
      $total += $items.Count
      $created += [int]$result.created
      $updated += [int]$result.updated
      $linked += [int]$result.linked
      Write-Log "INFO" ("Catálogo: {0} presentaciones enviadas (última {1}); creadas {2}, actualizadas {3}, vinculadas {4}." -f `
          $total, $after, $created, $updated, $linked)
    }

    Write-Log "INFO" ("Catálogo completo: {0} presentaciones; creadas {1}, actualizadas {2}, vinculadas {3}." -f `
        $total, $created, $updated, $linked)
    exit 0
  }

  # -------------------------------------------------------------------------
  # Ventas
  # -------------------------------------------------------------------------
  $headersSql = @'
SELECT TOP (@take)
       vc.ventaCabeceraId,
       vc.Fecha,
       vc.tipoOperacionVentaId,
       vc.numero,
       vc.numeroTicket,
       vc.totalImporteBruto,
       vc.totalImporteObraSocial,
       vc.totalImporteAfiliado,
       vc.ventaCabeceraIdAnulacion
FROM ventaCabecera vc
WHERE vc.ventaCabeceraId > @after
  AND vc.tipoOperacionVentaId IN ('T', 'A')
ORDER BY vc.ventaCabeceraId
'@

  $itemsSql = @'
SELECT vi.ventaItemId,
       vi.presentacionId,
       vi.unidadEntero,
       vi.precioVenta,
       vi.totalImporteBruto AS totalLinea,
       p.nombre AS presentacion,
       p.codigoBarra,
       p.precioPublico,
       pr.nombre AS producto,
       l.nombre AS laboratorio,
       tp.nombre AS categoria,
       ff.nombre AS formaFarmaceutica,
       d.droga,
       d.concentracion
FROM ventaItem vi
JOIN presentacion p ON p.presentacionId = vi.presentacionId
JOIN producto pr ON pr.productoId = p.productoId
LEFT JOIN laboratorio l ON l.laboratorioId = p.laboratorioId
LEFT JOIN formaFarmaceutica ff ON ff.formaFarmaceuticaId = p.formaFarmaceuticaId
LEFT JOIN subtipoProducto sp ON sp.subtipoProductoId = pr.subtipoProductoId
LEFT JOIN tipoProducto tp ON tp.tipoProductoId = sp.tipoProductoId
OUTER APPLY (
  SELECT TOP 1 dd.nombre AS droga, pd.concentracion AS concentracion
  FROM productoDroga pd
  JOIN droga dd ON dd.drogaId = pd.drogaId
  WHERE pd.presentacionId = p.presentacionId AND pd.esPrincipal = 1
) d
WHERE vi.ventaCabeceraId = @saleId AND vi.unidadEntero > 0
ORDER BY vi.ventaItemId
'@

  if (Test-Path $StatePath) {
    $state = Read-JsonFile $StatePath
    $lastSaleId = [int]$state.lastSaleId
    Write-Log "INFO" "Cursor actual: ventaCabeceraId $lastSaleId."
  } else {
    $maxRows = Invoke-SirfQuery $connection "SELECT ISNULL(MAX(ventaCabeceraId), 0) AS maxId FROM ventaCabecera"
    $lastSaleId = [int]$maxRows.Rows[0]["maxId"]
    Write-State -LastSaleId $lastSaleId
    Write-Log "INFO" "Cursor inicializado en ${lastSaleId}: no se importa el historial anterior."
  }

  if ($InitCursorOnly) { exit 0 }

  Invoke-RetryPending
  $emptyPolls = 0

  while ($true) {
    $headers = Invoke-SirfQuery $connection $headersSql @{ after = $lastSaleId; take = $BatchSize }

    if ($headers.Rows.Count -eq 0) {
      if (-not $Loop) { break }
      $emptyPolls += 1
      if (($emptyPolls % 60) -eq 0) { Invoke-RetryPending }
      Start-Sleep -Seconds $PollSeconds
      continue
    }

    $emptyPolls = 0

    foreach ($header in $headers.Rows) {
      $saleId = [int](Get-Field $header "ventaCabeceraId")
      $type = [string](Get-Field $header "tipoOperacionVentaId")
      $soldAt = Format-IsoDate (Get-Field $header "Fecha")

      try {
        if ($type -eq "T") {
          $itemRows = Invoke-SirfQuery $connection $itemsSql @{ saleId = $saleId }
          $items = @()
          foreach ($itemRow in $itemRows.Rows) {
            $product = New-ProductObject $itemRow
            $product["externalItemId"] = [string](Get-Field $itemRow "ventaItemId")
            $product["quantity"] = [int](Get-Field $itemRow "unidadEntero")
            $product["unitPrice"] = Format-Money (Get-Field $itemRow "precioVenta")
            $product["totalAmount"] = Format-Money (Get-Field $itemRow "totalLinea")
            $items += $product
          }

          if ($items.Count -eq 0) {
            Write-Log "WARN" "Ticket $saleId sin ítems positivos: se omite."
          } else {
            $payload = @{
              type = "sale"
              sale = @{
                externalId      = [string]$saleId
                soldAt          = $soldAt
                documentNumber  = Get-Field $header "numero"
                ticketNumber    = Get-Field $header "numeroTicket"
                totalAmount     = Format-Money (Get-Field $header "totalImporteBruto")
                insuranceAmount = Format-Money (Get-Field $header "totalImporteObraSocial")
                patientAmount   = Format-Money (Get-Field $header "totalImporteAfiliado")
                items           = $items
              }
            }
            $result = Invoke-SirfPost "/api/integrations/sirf/sales" $payload
            $shortages = @($result.shortages | Where-Object { $_ })
            if ($shortages.Count -gt 0) {
              $names = ($shortages | ForEach-Object { "$($_.productName) (faltan $($_.requested - $_.available))" }) -join "; "
              Write-Log "WARN" "Ticket $saleId queda pendiente de stock: $names"
            } else {
              Write-Log "INFO" "Ticket $saleId importado ($($result.status))."
            }
          }
        } elseif ($type -eq "A") {
          $originalId = Get-Field $header "ventaCabeceraIdAnulacion"
          if ($null -eq $originalId -or [int]$originalId -le 0) {
            Write-Log "WARN" "Anulación $saleId sin venta original: se omite."
          } else {
            $payload = @{
              type = "cancellation"
              cancellation = @{
                externalId         = [string]$saleId
                originalExternalId = [string]([int]$originalId)
                cancelledAt        = $soldAt
                ticketNumber       = Get-Field $header "numeroTicket"
              }
            }
            $result = Invoke-SirfPost "/api/integrations/sirf/sales" $payload
            Write-Log "INFO" "Anulación $saleId de la venta ${originalId}: $($result.status)."
          }
        }

        $lastSaleId = $saleId
        Write-State -LastSaleId $lastSaleId
      } catch {
        Write-Log "ERROR" "Error en la venta $($saleId): $($_.Exception.Message). El cursor queda en $lastSaleId."
        throw
      }
    }

    if (-not $Loop) { break }
  }
} finally {
  if ($connection) { $connection.Close() }
  if ($singleInstance) { $singleInstance.ReleaseMutex() }
}
