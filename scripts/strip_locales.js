/**
 * Hook afterPack de electron-builder:
 * - Elimina paquetes de idioma no usados de Chromium (mantiene es, es-419 y en-US)
 *   para ahorrar ~30 MB y acelerar la instalacion.
 * - En macOS sin certificado de pago, re-firma ad-hoc el bundle final (.app) para que
 *   Apple Silicon (M1/M2/M3/M4) acepte la app al abrirla con clic derecho -> Abrir
 *   en lugar de mostrarla como danada.
 */

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const KEEP_PAK = new Set(["es.pak", "es-419.pak", "en-US.pak"]);
const KEEP_LPROJ = new Set(["es.lproj", "es_419.lproj", "en.lproj", "en_US.lproj", "Base.lproj"]);

exports.default = async function afterPack(context) {
  const { appOutDir, electronPlatformName } = context;

  if (electronPlatformName === "win32" || electronPlatformName === "linux") {
    const localesDir = path.join(appOutDir, "locales");
    if (fs.existsSync(localesDir)) {
      let removed = 0;
      for (const file of fs.readdirSync(localesDir)) {
        if (!KEEP_PAK.has(file)) {
          fs.unlinkSync(path.join(localesDir, file));
          removed += 1;
        }
      }
      console.log(`[afterPack] Eliminados ${removed} locales innecesarios en ${localesDir}`);
    }
  } else if (electronPlatformName === "darwin") {
    const appName = `${context.packager.appInfo.productFilename}.app`;
    const appPath = path.join(appOutDir, appName);
    const fwRes = path.join(
      appPath,
      "Contents",
      "Frameworks",
      "Electron Framework.framework",
      "Versions",
      "A",
      "Resources"
    );
    if (fs.existsSync(fwRes)) {
      let removed = 0;
      for (const entry of fs.readdirSync(fwRes)) {
        if (entry.endsWith(".lproj") && !KEEP_LPROJ.has(entry)) {
          fs.rmSync(path.join(fwRes, entry), { recursive: true, force: true });
          removed += 1;
        }
      }
      console.log(`[afterPack] Eliminados ${removed} .lproj innecesarios en macOS`);
    }

    if (process.platform === "darwin" && !process.env.CSC_LINK && fs.existsSync(appPath)) {
      console.log(`[afterPack] Aplicando firma ad-hoc en ${appPath} para Apple Silicon`);
      execFileSync("codesign", ["--force", "--deep", "--sign", "-", appPath], { stdio: "inherit" });
    }
  }
};
