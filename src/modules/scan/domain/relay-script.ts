/** Title marker the web app adds while the scan menu is open; the script waits for it to go away. */
export const RELAY_TITLE_MARKER = "[ESCANEO]";

/**
 * Builds the AutoHotkey v2 script for the shop PC. It listens to the keyboard WITHOUT blocking it
 * (the billing program still receives every key), recognizes scanner bursts (very fast keys ending in
 * Enter/Tab), sends the code to the app, brings the app's browser window to the front and, once the
 * menu is closed, returns to the window that was active before (the billing program).
 */
export function buildRelayScript({ url, token, appTitle }: { url: string; token: string; appTitle: string }): string {
  const q = (value: string) => `"${value.replace(/"/g, '""')}"`;
  return `; Farmacia - lector de la PC
; Necesita AutoHotkey v2 (https://www.autohotkey.com). Doble clic para iniciarlo.
; Para que arranque solo con Windows: Win+R, escribir shell:startup y copiar este archivo ahi.
; La clave de abajo es personal: no compartas este archivo.
#Requires AutoHotkey v2.0
#SingleInstance Force
Persistent
SetTitleMatchMode 2

URL := ${q(url)}
CLAVE := ${q(token)}
TITULO_APP := ${q(appTitle)}
MARCA_MENU := ${q(RELAY_TITLE_MARKER)}
TRAER_NAVEGADOR := true   ; false = no cambia de ventana (si la app esta en otro monitor)
MAX_PAUSA_MS := 60        ; pausa maxima entre teclas del lector
MAX_PROMEDIO_MS := 30     ; un humano escribe bastante mas lento
MIN_LARGO := 6

buffer := ""
inicio := 0
ultima := 0

DllCall("QueryPerformanceFrequency", "Int64*", &frecuencia := 0)
Ahora() {
    global frecuencia
    DllCall("QueryPerformanceCounter", "Int64*", &contador := 0)
    return contador * 1000 / frecuencia
}

ih := InputHook("V L0 I")
ih.KeyOpt("{Enter}{NumpadEnter}{Tab}", "N")
ih.OnChar := AlEscribir
ih.OnKeyDown := AlTerminar
ih.Start()
TrayTip("Lector de la PC activo", "Farmacia")

AlEscribir(hook, caracter) {
    global buffer, inicio, ultima, MAX_PAUSA_MS
    if (Ord(caracter) < 32 && Ord(caracter) != 29)
        return
    t := Ahora()
    if (buffer = "" || t - ultima > MAX_PAUSA_MS) {
        buffer := ""
        inicio := t
    }
    buffer .= caracter
    ultima := t
}

AlTerminar(hook, vk, sc) {
    global buffer, inicio, ultima, MAX_PAUSA_MS, MAX_PROMEDIO_MS, MIN_LARGO, TITULO_APP
    codigo := buffer
    buffer := ""
    largo := StrLen(codigo)
    if (largo < MIN_LARGO || Ahora() - ultima > MAX_PAUSA_MS * 2)
        return
    if ((ultima - inicio) / (largo - 1) > MAX_PROMEDIO_MS)
        return
    ; Si la app ya esta adelante, ella misma recibe el escaneo.
    if WinActive(TITULO_APP)
        return
    anterior := WinExist("A")
    SetTimer(() => Enviar(codigo, anterior), -1)
}

Enviar(codigo, anterior) {
    global URL, CLAVE, TRAER_NAVEGADOR
    try {
        pedido := ComObject("WinHttp.WinHttpRequest.5.1")
        pedido.Open("POST", URL, false)
        pedido.SetTimeouts(3000, 3000, 5000, 5000)
        pedido.SetRequestHeader("Authorization", "Bearer " CLAVE)
        pedido.SetRequestHeader("Content-Type", "application/json")
        limpio := StrReplace(StrReplace(codigo, "\\", ""), '"', "")
        limpio := StrReplace(limpio, Chr(29), "\\u001d")
        pedido.Send('{"code":"' limpio '"}')
        if (pedido.Status = 401) {
            TrayTip("La clave no es valida: genera otra en Configuracion > Lector de la PC", "Farmacia")
            return
        }
    } catch {
        TrayTip("No se pudo avisar a la app (sin internet?)", "Farmacia")
        return
    }
    if TRAER_NAVEGADOR
        TraerApp(anterior)
}

TraerApp(anterior) {
    global TITULO_APP, MARCA_MENU
    if !WinExist(TITULO_APP)
        return
    WinActivate(TITULO_APP)
    ; Espera a que la app muestre el menu y despues a que se cierre; ahi vuelve a la ventana anterior.
    apertura := A_TickCount
    while !WinExist(MARCA_MENU) {
        if (A_TickCount - apertura > 4000)
            return
        Sleep 150
    }
    while WinExist(MARCA_MENU) {
        if (A_TickCount - apertura > 600000)
            return
        Sleep 200
    }
    if (anterior && WinExist("ahk_id " anterior))
        WinActivate("ahk_id " anterior)
}
`;
}
