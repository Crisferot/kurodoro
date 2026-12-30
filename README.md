# Kurodoro

Widget flotante de escritorio para temporizador Pomodoro con un gatito negro artesanal dibujado a línea temblorosa sobre papel de algodón.

Inspirado en **Pomo Bunny**, creado por [@pattyteaa](https://www.instagram.com/pattyteaa/) en Instagram.

## Características

- Cinco estados animados a 6 fps: reposo, enfoque tras el portátil, modo Flow en llamas, descanso con café y alarma.
- Modo completo y mini-widget arrastrable, con estilos papel o simple y tema claro u oscuro.
- Sin cuentas, sin telemetría y sin escritura en disco.
- Opción integrada en la bandeja del sistema para abrir al iniciar sesión (Windows y macOS).

## Descarga (1 clic)

Los instaladores oficiales se publican automáticamente en [GitHub Releases](https://github.com/Crisferot/kurodoro/releases/latest):

- **Windows (x64)**: `Kurodoro-Windows-x64.exe`
- **Windows ARM64**: `Kurodoro-Windows-arm64.exe`
- **Windows Universal (x64 + ARM64)**: `Kurodoro-Windows.exe`
- **macOS Universal (Apple Silicon e Intel)**: `Kurodoro-macOS-Universal.dmg`

### Primera apertura en Windows y macOS

Al ser un proyecto independiente sin certificado comercial de Microsoft ni Apple:

- **Windows**: si aparece el aviso de SmartScreen, pulsa **Más información** y luego **Ejecutar de todas formas**.
- **macOS**: arrastra `Kurodoro.app` a **Aplicaciones**. Si el sistema bloquea el primer arranque, abre **Ajustes del Sistema > Privacidad y seguridad** y pulsa **Abrir igualmente**. En macOS Sequoia o posterior, si muestra el aviso de archivo dañado por la cuarentena de descarga, ejecuta una sola vez en **Terminal**:

```bash
xattr -cr /Applications/Kurodoro.app
```

## Desarrollo y compilación local

```powershell
npm install
npm start
```

Re-hornear texturas de papel y tiras de sprites WebP a partir de `source-assets/`:

```powershell
npm run bake
```

Generar instaladores de Windows (x64, ARM64 y Universal) en `dist/`:

```powershell
npm run dist:win
```

Para publicar una nueva release con instaladores automáticos de Windows y macOS Universal en GitHub Actions:

```powershell
git tag v1.0.0
git push origin main --tags
```
