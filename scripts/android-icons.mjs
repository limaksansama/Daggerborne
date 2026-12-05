#!/usr/bin/env node
/* Génère l'icône de l'application Android depuis assets/icons/.

   `android/` est gitignoré et régénéré à chaque build (npx cap add android) : le
   gabarit Capacitor revient donc à chaque fois avec son logo par défaut. Ce script
   le remplace par l'icône du dépôt :

   - icon-only.png      -> icônes classiques et rondes (mipmap-<densité>)
   - icon-foreground.png -> couche avant de l'icône adaptative (Android 8+)
   - icon-background.png -> couche de fond de l'icône adaptative

   Les densités sont produites par @capacitor/assets (outil officiel, appelé à la
   volée pour ne pas ajouter de dépendance au projet). Son gabarit XML encadre en
   revanche les deux couches d'un inset de 16,7 %, ce qui laisse le fond en retrait
   du masque du lanceur : l'icône adaptative est donc réécrite dans la forme
   standard d'Android Studio (fond plein + premier plan dans la zone sûre).

   Le script échoue explicitement si le gabarit Capacitor change, plutôt que de
   produire un APK resté sur l'icône par défaut. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const ASSETS = 'assets/icons';
const RES = 'android/app/src/main/res';
const ANYDPI = path.join(RES, 'mipmap-anydpi-v26');
const DENSITIES = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
const SOURCES = ['icon-only.png', 'icon-foreground.png', 'icon-background.png'];
const GENERATED = ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png', 'ic_launcher_background.png'];
const GENERATOR = '@capacitor/assets@3.0.5';

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

if (!existsSync(RES)) {
  fail(`${RES} introuvable. Lancez « npx cap add android » avant ce script.`);
}
for (const name of SOURCES) {
  if (!existsSync(path.join(ASSETS, name))) {
    fail(`${ASSETS}/${name} manquant : impossible de générer l'icône.`);
  }
}

execFileSync('npx', ['--yes', GENERATOR, 'generate', '--android', '--assetPath', ASSETS], { stdio: 'inherit' });

for (const density of DENSITIES) {
  for (const file of GENERATED) {
    if (!existsSync(path.join(RES, `mipmap-${density}`, file))) {
      fail(`mipmap-${density}/${file} n'a pas été généré : le gabarit a peut-être changé.`);
    }
  }
}

const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`;
for (const file of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
  writeFileSync(path.join(ANYDPI, file), adaptive);
}

const manifest = readFileSync('android/app/src/main/AndroidManifest.xml', 'utf8');
if (!/android:icon="@mipmap\/ic_launcher"/.test(manifest)) {
  fail('AndroidManifest.xml ne référence pas @mipmap/ic_launcher.');
}

console.log(`• icône appliquée : mipmap-{${DENSITIES.join(',')}} + anydpi-v26 (adaptative)`);
