# BUGLOG - Pomo Gatito

Registro de incidencias, causas raíz y soluciones aplicadas en el widget de escritorio `pomo-gatito` (Windows 11 ARM64 + Electron).

---

## BUG-001: Fallo de `pywebview` en Windows 11 ARM64 (`ClrLoader.dll`)
- **Síntoma**: Al arrancar el widget con `pywebview`, Python fallaba con `OSError: cannot load library '...\amd64\ClrLoader.dll': error 0xc1`.
- **Causa raíz**: `pythonnet` / `clr_loader` solo distribuye binarios `amd64` incompatibles con Python ARM64 nativo en Windows 11 ARM64.
- **Solución**: Sustituir el contenedor por Electron nativo ARM64 (`electron` 35.x) con ventana frameless transparente y bandeja del sistema (`Tray`).

---

## BUG-002: Electron arrancaba en modo Node (`requestSingleInstanceLock` undefined)
- **Síntoma**: Al lanzar Electron desde ciertas consolas o agentes aparecía `TypeError: Cannot read properties of undefined (reading 'requestSingleInstanceLock')`.
- **Causa raíz**: La variable de entorno `ELECTRON_RUN_AS_NODE=1` heredada forzaba al binario de Electron a ejecutarse como Node puro en lugar del runtime de navegador.
- **Solución**: Limpiar explícitamente `ELECTRON_RUN_AS_NODE` antes de ejecutar Electron en `scripts/launch_widget.ps1` y en todos los lanzamientos de prueba.

---

## BUG-003: Esquinas cuadradas visibles alrededor de la tarjeta redondeada en Windows
- **Síntoma**: Aunque la tarjeta tenía `border-radius: 14px 14px 30px 30px` y la ventana Electron tenía `transparent: true`, aparecía un rectángulo de color sólido detrás de las cuatro esquinas.
- **Causa raíz**: En `index.html`, la regla `html, body { background: var(--surface); }` pintaba el fondo en `<html>`, y solo se estaba limpiando `background: transparent` sobre `body.is-native-widget` (dejando `<html>` opaco).
- **Solución**: Marcar `document.documentElement.classList.add("is-native-widget")` desde `<head>` antes del primer pintado, forzar `:root.is-native-widget, :root.is-native-widget body { background: transparent !important; }` y configurar `frame: false, thickFrame: false, transparent: true, hasShadow: false, backgroundColor: "#00000000"` en `main.js`. Verificado con canal alfa `0` en las 4 esquinas exteriores.

---

## BUG-004: Doble icono de sonido visible en la barra superior
- **Síntoma**: Los dos SVG de sonido (activado y silenciado) se mostraban simultáneamente uno al lado del otro.
- **Causa raíz**: El atributo HTML `hidden` no garantiza `display: none` en elementos del espacio de nombres SVG en Chromium si no hay una regla CSS explícita.
- **Solución**: Añadir `[hidden] { display: none !important; }` en la hoja de estilos principal.

---

## BUG-005: Desaparición total de bordes `ChalkFrame` al ampliar `<mask>`
- **Síntoma**: Al intentar expandir el `<mask>` SVG para contornos exteriores con `x="-12" y="-12"`, todos los marcos dibujados desaparecieron.
- **Causa raíz**: `<mask>` usa `maskUnits="objectBoundingBox"` por defecto, por lo que `-12` equivalía a `-1200%` y desplazaba toda la máscara fuera del área visible.
- **Solución**: Establecer `maskUnits="userSpaceOnUse" x="-16" y="-16" width="1000" height="1000"` con `<rect>` en las mismas unidades de usuario.

---

## BUG-006: Círculos minúsculos desplazados en los botones de icono con `ChalkFrame`
- **Síntoma**: En los botones circulares (`skip`, `flow`, `reset`), el borde tembloroso se renderizaba como un círculo de `16 x 16 px` en la esquina superior izquierda del botón.
- **Causa raíz**: El selector CSS `.pill-icon-btn svg { width: 16px; height: 16px; }` coincidía también con el `<svg class="chalk-svg">` insertado dinámicamente como hijo del botón, pisando su tamaño `100% x 100%`.
- **Solución**: Restringir la regla del icono a `.pill-icon-btn > svg:not(.chalk-svg)`.

---

## BUG-007: El widget crecía progresivamente al dejarlo pulsado o arrastrarlo en Windows (DPI 150%)
- **Síntoma**: Al mantener pulsado o mover ligeramente el widget flotante en pantalla, la ventana aumentaba de tamaño poco a poco (en prueba reproducible sobre esta máquina con `scaleFactor = 1.5`: 60 llamadas consecutivas a `setPosition` hacían crecer la ventana de `356 x 428` hasta `416 x 428`, `+1 px` por movimiento).
- **Causa raíz**: En Windows con escalado fraccional (`125%`, `150%`, `175%`), mover una ventana Electron `transparent: true` y `resizable: false` a coordenadas DIP no alineadas a píxeles físicos enteros (por ejemplo `x` impar en `1.5x` -> `.5 px` físicos) hace que Chromium redondee por separado borde izquierdo y derecho (`floor` vs `ceil`), ensanchando la ventana `+1 px` cada vez que se dispara `setPosition` o el arrastre nativo `-webkit-app-region: drag`. Además, `widget:set-position` releía `cur.width` y `cur.height` de `getBounds()`.
- **Solución**:
  1. Eliminar `-webkit-app-region: drag` y gestionar todo el arrastre (modo completo y mini-widget) desde el proceso principal (`widget:drag-start`, `widget:drag-move`, `widget:drag-end`) usando `screen.getCursorScreenPoint()`.
  2. Alinear las coordenadas DIP `(x, y)` al paso exacto del `scaleFactor` del monitor (`dipSnapStep`: paso `2` en `150%`, `4` en `125%`/`175%`, `1` en `100%`/`200%`) para que siempre caigan en píxeles físicos enteros.
  3. Bloquear `minWidth`/`minHeight`/`maxWidth`/`maxHeight` al tamaño constante (`FULL_SIZE` `356 x 428` o `MINI_SIZE` `264 x 112`), interceptar `will-resize` y llamar siempre a `setBounds({ x, y, width, height }, false)` con dimensiones fijas. Verificado con 60 movimientos consecutivos y `0 px` de deriva tanto en modo completo como en mini-widget.

---

## BUG-008: Barra de título clásica semitransparente detrás del widget al perder foco
- **Síntoma**: En Windows 11, al cambiar de ventana (perder foco `blur`) aparecía detrás de la tarjeta redondeada del widget (especialmente visible sobresaliendo por arriba en el mini-widget rectangular) una barra de título clásica azulada y semitransparente mostrando un `document.title` congelado (por ejemplo `02:19 - Pomo Gatito`).
- **Causa raíz**: Regresión upstream de Electron/Chromium en Windows presente en Electron `35.7.5` (issues `#46882`, `#47021`, `#47440`, corregida a partir de PR `#47386`). En esa versión la ventana `frame: false` + `transparent: true` carecía de `WS_EX_NOREDIRECTIONBITMAP` (`Ex=0x8`), de modo que al recibir `WM_NCACTIVATE` (pérdida de foco) Windows pintaba una barra de título Aero Basic sobre el bitmap de redirección GDI por detrás de la superficie transparente de Chromium.
- **Solución**: Actualizar `electron` en `package.json` de `^35.0.0` (`35.7.5`) a `^45.8.2` (`45.8.2`). Con Electron `45.8.2` la ventana se crea con `WS_EX_NOREDIRECTIONBITMAP` (`Ex=0x200008`), eliminando por completo el bitmap GDI de respaldo. Verificado visualmente tras pérdida real de foco (`SetForegroundWindow`), cambios de `document.title` en segundo plano, transiciones completo/mini y 60 arrastres consecutivos con `0 px` de deriva DPI y cero artefactos.
