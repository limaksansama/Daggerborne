#!/usr/bin/env node
/* Prépare le projet Android généré par Capacitor pour une release signée.

   `android/` est gitignoré et régénéré à chaque build (npx cap add android) :
   la configuration de signature ne peut donc pas vivre dans le dépôt. Ce script
   la réinjecte après génération :

   - versionName  <- package.json (source de vérité unique)
   - versionCode  <- numéro de run GitHub (toujours croissant), sinon semver
   - signingConfig <- keystore et mots de passe lus via System.getenv() par
     Gradle : AUCUN secret n'est écrit dans un fichier du projet, et les valeurs
     ne sont jamais affichées (seulement leur présence).

   Sans keystore (fork, pull request externe), on retombe proprement sur un APK
   de debug non signé au lieu de casser le workflow. Variables exportées via
   GITHUB_ENV : DH_VERSION, DH_APK_TASK, DH_APK_PATH. */
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const GRADLE = 'android/app/build.gradle';
const KTS = 'android/app/build.gradle.kts';

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const versionName = String(pkg.version || '').trim();
if (!versionName) fail('package.json ne définit aucune version.');

/* versionCode : entier 32 bits, strictement croissant entre deux publications.
   Le numéro de run GitHub est la source la plus fiable ; à défaut on dérive
   un entier du semver (0.8.0 -> 800). */
function computeVersionCode() {
  const run = Number(process.env.GITHUB_RUN_NUMBER);
  if (Number.isInteger(run) && run > 0 && run < 2100000000) return run;
  const m = versionName.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return 1;
  return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
}

if (!existsSync(GRADLE)) {
  fail(`${GRADLE} introuvable. Lancez « npx cap add android » avant ce script${existsSync(KTS) ? ' (projet Gradle Kotlin DSL : ce script ne gère que build.gradle)' : ''}.`);
}

let gradle = readFileSync(GRADLE, 'utf8');
const versionCode = computeVersionCode();

/* Chaque remplacement doit toucher exactement une occurrence : si le gabarit
   Capacitor change, on veut un échec explicite plutôt qu'un APK muet. */
function setOnce(pattern, replacement, label) {
  const matches = gradle.match(new RegExp(pattern, 'g')) || [];
  if (matches.length !== 1) {
    fail(`${label} : ${matches.length} occurrence(s) dans ${GRADLE} (1 attendue). Le gabarit Capacitor a peut-être changé.`);
  }
  gradle = gradle.replace(new RegExp(pattern), replacement);
}

setOnce('versionCode\\s+\\d+', `versionCode ${versionCode}`, 'versionCode');
setOnce('versionName\\s+"[^"]*"', `versionName "${versionName}"`, 'versionName');

const KEYSTORE_ENV = ['ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD'];
const keystoreB64 = String(process.env.ANDROID_KEYSTORE_BASE64 || '').trim();
const missingEnv = KEYSTORE_ENV.filter((key) => !String(process.env[key] || '').trim());
let signed = false;

if (keystoreB64 && missingEnv.length === 0) {
  const dir = process.env.RUNNER_TEMP || os.tmpdir();
  const keystorePath = path.join(dir, 'daggerborne-release.keystore');
  writeFileSync(keystorePath, Buffer.from(keystoreB64, 'base64'));

  /* Contrôle du keystore avant de lancer Gradle : un base64 tronqué ou un mot
     de passe erroné doit échouer ici, pas au milieu de la compilation. */
  try {
    execFileSync('keytool', [
      '-list', '-keystore', keystorePath,
      '-storepass', String(process.env.ANDROID_KEYSTORE_PASSWORD),
    ], { stdio: 'pipe' });
  } catch (err) {
    if (err.code === 'ENOENT') {
      console.warn('! keytool absent : contrôle du keystore ignoré.');
    } else {
      const detail = `${(err.stderr || err.message || '').toString()}`.split('\n')[0];
      fail(`keystore illisible (base64 tronqué ou mot de passe incorrect) : ${detail}`);
    }
  }

  if (!/signingConfigs\s*\{/.test(gradle)) {
    const block = `    signingConfigs {
        release {
            storeFile file(System.getenv("DH_KEYSTORE_PATH"))
            storePassword System.getenv("DH_KEYSTORE_PASSWORD")
            keyAlias System.getenv("DH_KEY_ALIAS")
            keyPassword System.getenv("DH_KEY_PASSWORD")
        }
    }
`;
    const anchor = gradle.match(/\nandroid\s*\{\n/);
    if (!anchor) fail(`bloc « android { » introuvable dans ${GRADLE}.`);
    gradle = gradle.replace(/\nandroid\s*\{\n/, `\nandroid {\n${block}`);
  }

  if (!/signingConfig\s+signingConfigs\.release/.test(gradle)) {
    const typesIdx = gradle.indexOf('buildTypes');
    if (typesIdx < 0) fail(`bloc « buildTypes » introuvable dans ${GRADLE}.`);
    const head = gradle.slice(0, typesIdx);
    const tail = gradle.slice(typesIdx);
    const release = tail.match(/\n(\s*)release\s*\{\n/);
    if (!release) fail(`type de build « release » introuvable dans ${GRADLE}.`);
    const indent = `${release[1]}    `;
    const patchedTail = tail.replace(/\n(\s*)release\s*\{\n/, `\n${release[1]}release {\n${indent}signingConfig signingConfigs.release\n`);
    gradle = head + patchedTail;
  }

  signed = true;
  setExport('DH_KEYSTORE_PATH', keystorePath);
} else if (keystoreB64 || missingEnv.length !== KEYSTORE_ENV.length) {
  /* Configuration partielle : ni keystore complet, ni absence totale. */
  fail(`secrets de signature incomplets. Manquant : ${missingEnv.join(', ') || 'ANDROID_KEYSTORE_BASE64'}.`);
}

writeFileSync(GRADLE, gradle);

setExport('DH_VERSION', versionName);
setExport('DH_APK_TASK', signed ? 'assembleRelease' : 'assembleDebug');
setExport('DH_APK_PATH', signed
  ? 'android/app/build/outputs/apk/release/app-release.apk'
  : 'android/app/build/outputs/apk/debug/app-debug.apk');

console.log(`• versionName  : ${versionName}`);
console.log(`• versionCode  : ${versionCode}`);
console.log(`• signature    : ${signed ? 'release signée (keystore depuis les secrets)' : 'aucun keystore fourni → APK de debug'}`);
console.log(`• tâche Gradle : ${signed ? 'assembleRelease' : 'assembleDebug'}`);

function setExport(name, value) {
  if (process.env.GITHUB_ENV) {
    appendFileSync(process.env.GITHUB_ENV, `${name}=${value}\n`);
  }
  console.log(`  ${name}=${value}`);
}
