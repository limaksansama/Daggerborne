/* Fiche de personnage — placement calqué sur la feuille officielle Daggerheart :
   en-tête identité + badge Niveau · bande Évasion/Armure + 6 cartes de traits ·
   2 colonnes (Dégâts&Santé/Espoir/Expériences/Or/Aptitude || Armes/Armure/Inventaire).
   Thème sombre conservé, mobile = onglets Combat / Stats / Équipement / Plus. */
import { $, $$, el, esc, go, T, data, toast, confirmModal, getChar, saveChar, getState, setState, uid, exportJsonFile, importCharacterFromText, MAX_CHAR_IMPORT_BYTES } from '../core.js';
import { rollDuality, rollDice, rollAttack, rollDamage, rollCustomDamage, isRolling } from '../dice3d.js';
import {
  computeDamageApplication, calcDamageSpec, tierOf, nextDieStep,
  armorBonusForChar, calcThresholdsDetail, calcArmorScore, hasAncestryAbility, unlockedSubclassFeatures,
  isPermanentVaultCard, isUnarmored, hasBareBonesActive,
  computeEquipmentModifiers, resolveWeaponCombatStats, calcMaxLoadout,
  calcCompanionStats, COMPANION_UPGRADES, resolveBeastform, hasSpellcast,
} from '../rules.js';
import { openLevelUp } from './levelup.js';
import { migrate } from '../character-migrate.js';

import { t, getLang, L } from '../i18n.js';
import { domainIcon, uiIcon } from '../icons.js';
import { featParse } from '../feat-parse.js';
const TRAIT_KEYS = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'];
const DICE = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'];
const CONDITIONS = ['Vulnérable', 'Entravé', 'Caché', 'Empoisonné', 'Inconscient'];
const DRUID_CLASS_ID = 'ZNwUTCyGCEcidZFv';
/* Fonction et non constante : figée au chargement du module, la liste gardait la
   langue du démarrage après une bascule FR/EN. */
const moreTabs = () => [
  { id: 'cards', label: t('sheetMoreCards') },
  { id: 'features', label: t('sheetMoreFeatures') },
  { id: 'background', label: t('sheetMoreBackground') },
  { id: 'journal', label: t('sheetMoreJournal') },
];
const MTABS = () => [
  { id: 'combat', label: t('sheetTabCombat') },
  { id: 'traits', label: t('sheetTabTraitsExp') },
  { id: 'cards', label: t('sheetTabCards') },
  { id: 'bag', label: t('sheetTabBagGold') },
];
let ui = { mtab: 'combat', more: 'cards', atkAdv: false, atkDis: false, atkCrit: false };
const MAX_SHEET_UNDO = 12;
const sheetUndo = new Map();
function pushSheetUndo(c, labelKey) {
  if (!c?.id) return;
  const list = sheetUndo.get(c.id) || [];
  list.push({
    labelKey,
    snap: {
      hp: { ...c.hp },
      stress: { ...c.stress },
      armorSlots: { ...c.armorSlots },
      hope: { ...c.hope },
      scars: c.scars || 0,
      goldTrack: { ...c.goldTrack },
    },
  });
  if (list.length > MAX_SHEET_UNDO) list.shift();
  sheetUndo.set(c.id, list);
}
function popSheetUndo(c) {
  const list = sheetUndo.get(c?.id);
  if (!list?.length) return null;
  const entry = list.pop();
  if (entry.snap.hp) c.hp = { ...entry.snap.hp };
  if (entry.snap.stress) c.stress = { ...entry.snap.stress };
  if (entry.snap.armorSlots) c.armorSlots = { ...entry.snap.armorSlots };
  if (entry.snap.hope) c.hope = { ...entry.snap.hope };
  c.scars = entry.snap.scars || 0;
  if (entry.snap.goldTrack) c.goldTrack = { ...entry.snap.goldTrack };
  return entry;
}
function peekSheetUndo(c) {
  const list = sheetUndo.get(c?.id);
  return list?.length ? list[list.length - 1] : null;
}
const CAMPAIGN_LABELS = { everyday: 'Quotidien', western: 'Western', monster: 'Chasse' };
const fmtBonus = (b) => {
  const n = parseInt(b, 10) || 0;
  return n ? (n > 0 ? `+${n}` : `${n}`) : '';
};


/* Seuils de dégâts = base d'armure + niveau + bonus manuel (aptitudes)
   + bonus automatique de la feature d'armure (Enchantée, Éclatante, Harmonisée, Renforcée).
   ctx fournit les dépendances dynamiques : trait d'Incantation, palier, emplacements. */
function armorBonus(c, ctx) {
  return armorBonusForChar(c, {
    subclasses: ctx?.subclasses,
    effTrait: ctx?.effTrait,
    weapons: ctx?.weapons,
    armors: ctx?.armors,
    equipMods: ctx?.equipMods,
  });
}

function thresholds(c, ctx) {
  return calcThresholdsDetail(c, {
    subclasses: ctx?.subclasses,
    effTrait: ctx?.effTrait,
    weapons: ctx?.weapons,
    armors: ctx?.armors,
    equipMods: ctx?.equipMods,
  });
}
const signed = (n) => (n >= 0 ? `+${n}` : `${n}`);
const syncMaxes = (c) => {
  c.hp.max = c.hp.active + c.hp.unlocked;
  c.hp.current = Math.max(0, Math.min(c.hp.current, c.hp.max));
  c.stress.max = c.stress.active + c.stress.unlocked;
  c.stress.current = Math.max(0, Math.min(c.stress.current, c.stress.max));
};

/* ============================ RENDER ============================ */
export async function render(main, params) {
  main.classList.add('wide');
  const c = getChar(params);
  if (!c) { toast('Personnage introuvable'); go('chars'); return; }
  /* B15 : préserve le focus et la position de saisie à travers le re-render */
  const active = document.activeElement;
  const focusKey = active?.dataset?.f || active?.dataset?.ef || active?.dataset?.wf || active?.dataset?.af || null;
  const focusSel = focusKey ? `[data-f="${focusKey}"],[data-ef="${focusKey}"],[data-wf="${focusKey}"],[data-af="${focusKey}"]` : null;
  const scrollY = window.scrollY;
  const [classes, subclasses, weapons, armors, cards, domains, generalItems, transformations, beastforms, ancestries, communities, classesFr, classesEn, subclassesFr, subclassesEn, ancestriesFr, ancestriesEn, generalItemsFr, transformationsFr] = await Promise.all([
    data('classes'), data('subclasses'), data('weapons'), data('armors'), data('domainCards'), data('domains'), data('generalItems'), data('transformations'), data('beastforms'), data('ancestries'), data('communities'), data('classes', 'fr'), data('classes', 'en'), data('subclasses', 'fr'), data('subclasses', 'en'), data('ancestries', 'fr'), data('ancestries', 'en'), data('generalItems', 'fr'), data('transformations', 'fr'),
  ]);
  migrate(c, weapons, armors, subclasses, classes, generalItems, ancestries, communities, classesFr, classesEn, subclassesFr, subclassesEn, ancestriesFr, ancestriesEn, generalItemsFr, transformations, transformationsFr);
  const cl = classes.find(x => x.id === c.classId);
  const sub = subclasses.find(x => x.id === c.subclassId);
  const bfMeta = c.beastform?.id ? beastforms.find(b => b.id === c.beastform.id) : null;
  const activeBf = resolveBeastform(bfMeta, c.beastform, beastforms, c.traits);
  const traitBonusOf = (k) => (activeBf && activeBf.trait === k ? (activeBf.traitBonus || 0) : 0);
  /* Modificateurs passifs structurés de l'équipement porté (armure + armes) */
  const equipMods = computeEquipmentModifiers(c, { weapons, armors });
  const effTrait = (k) => (c.traits[k] || 0) + traitBonusOf(k) + (equipMods.traits?.[k] || 0);
  const effEvasion = Math.max(0, (c.evasion || 0) + (activeBf?.evasionBonus || 0) + (equipMods.evasion || 0));
  const armMax = calcArmorScore(c, { weapons, armors, equipMods, effTrait });
  const compStats = calcCompanionStats(c);
  const totalHopePips = 6 + (compStats?.hopeBonus || 0);
  const effHopeMax = Math.max(0, totalHopePips - (c.scars || 0));
  const bareBonesActive = isUnarmored(c) && hasBareBonesActive(c);
  const thr = thresholds(c, { subclasses, effTrait, weapons, armors, equipMods });
  const gt = c.goldTrack;
  const goldTotal = gt.handfuls + gt.bags * 10 + gt.chests * 100;

  if (!['combat', 'traits', 'cards', 'bag'].includes(ui.mtab)) ui.mtab = 'combat';

  main.innerHTML = `
  <div class="view dh-sheet" data-mtab="${ui.mtab}">
    <!-- dégradés partagés des boucliers SVG -->
    <svg class="dh-svgdefs" aria-hidden="true">
      <defs>
        <linearGradient id="dhShieldGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#2b2440"/><stop offset="1" stop-color="#1a1628"/>
        </linearGradient>
        <linearGradient id="dhAspipOff" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#26223a"/><stop offset="1" stop-color="#1c192b"/>
        </linearGradient>
        <linearGradient id="dhAspipOn" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#cdd9e6"/><stop offset="1" stop-color="#67788c"/>
        </linearGradient>
      </defs>
    </svg>

    <!-- ===== EN-TÊTE : portrait + identité + classe/niveau ===== -->
    <header class="dh-header">
      <div class="dh-portrait ${c.portrait ? 'has-img' : ''}" id="dh-portrait" role="button" tabindex="0" title="${c.portrait ? 'Changer le portrait du personnage' : 'Ajouter un portrait'}">
        ${c.portrait
          ? `<img src="${esc(c.portrait)}" alt="${esc(c.name || 'Portrait')}" class="dh-portrait-img">
             <button type="button" class="dh-portrait-del" id="dh-portrait-del" title="Retirer le portrait" aria-label="Retirer le portrait">×</button>
             <span class="dh-portrait-edit" aria-hidden="true">${uiIcon('edit')}</span>`
          : `<svg class="dh-portrait-ph" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c.6-4.2 3.7-6.5 7.5-6.5s6.9 2.3 7.5 6.5"/></svg>
             <span class="dh-portrait-lbl">Portrait</span>
             <span class="dh-portrait-add">＋ Photo</span>`}
        <input type="file" id="portrait-file" accept="image/*" style="display:none">
      </div>
      <div class="dh-idfields">
        <label class="dh-idf w2"><span>Nom</span><input data-f="name" value="${esc(c.name)}" placeholder="Nom du personnage"></label>
        <label class="dh-idf"><span>${t('createPronouns')}</span><input data-f="pronouns" value="${esc(c.pronouns)}" placeholder="iel · elle · il"></label>
        <label class="dh-idf w2"><span>${t('sheetHeritage')}</span><input data-f="heritage" value="${esc(c.heritage)}" placeholder="Ascendance / peuple"></label>
        <label class="dh-idf"><span>${t('sheetSubclass')}</span><input data-f="subclassText" value="${esc(c.subclassText)}" placeholder="${esc(sub?.fr || 'Sous-classe')}"></label>
        <label class="dh-idf w2"><span>${t('sheetTransformationOpt')}</span><input data-f="transformation" value="${esc(c.transformation || '')}" placeholder="Aucune · ex. Loup-garou, Vampire…" list="transf-list"></label>
        <datalist id="transf-list">${transformations.map(t => `<option value="${esc(t.fr)}">`).join('')}</datalist>
      </div>
      <div class="dh-level" title="Niveau ${c.level} — les seuils de dégâts l'utilisent">
        <div class="dh-class-top" title="Classe principale">${esc(c.className || 'Classe')}</div>
        <span class="dh-lv-shield">
          <svg viewBox="0 0 64 74" preserveAspectRatio="none" aria-hidden="true"><polygon points="1,1 63,1 63,50 32,73 1,50"/></svg>
          <span class="dh-lv-num">${c.level}</span>
          <span class="dh-lv-lbl">${t('sheetLevel')}</span>
        </span>
        <span class="dh-lv-btns">
          <button data-lvl="-1" title="Baisser le niveau (ajustement manuel)">−</button>
          <button id="dh-levelup" title="Montée de niveau guidée (règles p. 109-111) : récompense, 2 améliorations, carte de domaine">★ Monter</button>
        </span>
      </div>
    </header>

    <!-- ===== Barre d'outils ===== -->
    <div class="dh-actions">
      ${(() => {
        const lastUndo = peekSheetUndo(c);
        return lastUndo
          ? `<button class="btn ghost small" id="btn-undo" title="${esc(t('sheetUndoTitle', { label: t(lastUndo.labelKey) }))}">${t('sheetUndoBtn')}</button>`
          : '';
      })()}
      <span class="dh-sp"></span>
      <button class="btn ghost small" id="rest-short" title="${esc(t('restShortTitle'))}">${t('restShortBtn')}</button>
      <button class="btn ghost small" id="rest-long" title="${esc(t('restLongTitle'))}">${t('restLongBtn')}</button>
      <button class="btn ghost small" id="btn-export" title="${esc(t('exportTitle'))}">${uiIcon('upload')}</button>
      <button class="btn ghost small" id="btn-import" title="${esc(t('importTitle'))}">${uiIcon('download')}</button>
      <button class="btn danger small" id="btn-delete" title="${esc(t('deleteTitle'))}">${uiIcon('trash')}</button>
      <input type="file" id="file-import" accept=".json,application/json,text/plain" style="display:none">
    </div>

    <!-- ===== ONGLETS MOBILE (sticky, sous le header) ===== -->
    <div class="dh-mtabs">
      ${MTABS().map(tb => `<button class="mt ${ui.mtab === tb.id ? 'active' : ''}" data-mtab="${tb.id}">${esc(tb.label)}</button>`).join('')}
    </div>

    <!-- ===== BANDE DÉFENSES : Évasion · Armure + 12 cases · 6 TRAITS ===== -->
    <div class="dh-defstrip">
      <div class="dh-shield-block">
        <div class="dh-shield eva" title="Difficulté de base pour vous toucher · base ${c.evasion}${activeBf?.evasionBonus ? ` + ${activeBf.evasionBonus} Forme bestiale` : ''}${equipMods.evasion ? ` ${signed(equipMods.evasion)} équipement (${equipMods.parts.join(' · ')})` : ''}">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points="1,1 99,1 99,72 50,99 1,72"/></svg>
          <span class="dh-sh-lbl">Évasion</span>
          <input type="number" class="dh-sh-val" data-f="evasion" value="${effEvasion}" min="0" max="30">
        </div>
        <div class="dh-shield arm" title="Valeur d'armure + emplacements${bareBonesActive ? ` · ${t('sheetBareBonesBadge')}` : ''}">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polygon points="1,1 99,1 99,72 50,99 1,72"/></svg>
          <span class="dh-sh-lbl">${t('createArmor')}</span>
          <input type="number" class="dh-sh-val" data-f="armorScore" value="${armMax}" min="0" max="12">
        </div>
        <div class="dh-aspots" title="Emplacements d'armure actifs (${armMax}/12) — cliquez pour marquer les dégâts absorbés">
          ${Array.from({ length: 12 }, (_, i) => {
            const locked = i >= armMax && i >= c.armorSlots.used;
            return `<button class="dh-aspip ${i < c.armorSlots.used ? 'on' : ''}${locked ? ' locked' : ''}" data-apip="${i}" aria-label="Emplacement d'armure ${i + 1}" aria-pressed="${i < c.armorSlots.used}" ${locked ? `aria-disabled="true" title="Verrouillé — dépasse votre valeur d'armure (${armMax})"` : ''}><svg viewBox="0 0 22 26" preserveAspectRatio="none" aria-hidden="true"><polygon points="1,1 21,1 21,18 11,25 1,18"/></svg></button>`;
          }).join('')}
        </div>
      </div>
      <div class="dh-traitrow">
        ${TRAIT_KEYS.map(k => {
          const bfB = traitBonusOf(k);
          const eqB = equipMods.traits?.[k] || 0;
          return `
        <button class="dh-trait ${c.traitMarks?.includes(k) ? 'marked' : ''}" data-troll="${k}" title="Jet de ${T.traits[k]} — Dés de Dualité (2d12)${bfB ? ` (inclut +${bfB} Forme bestiale)` : ''}${eqB ? ` (${signed(eqB)} équipement)` : ''}${c.traitMarks?.includes(k) ? ' · trait amélioré ce palier' : ''}">
          <span class="dh-tr-head"><span class="dh-tr-name">${T.traits[k]}${bfB ? ` <em style="color:#9fe0b0">+${bfB}</em>` : ''}</span><span class="dh-tr-mark ${c.traitMarks?.includes(k) ? 'on' : ''}" title="${c.traitMarks?.includes(k) ? 'Trait amélioré ce palier' : 'Améliorable à la prochaine montée de niveau'}">${c.traitMarks?.includes(k) ? '✓' : '·'}</span></span>
          <span class="dh-tr-body">${signed(effTrait(k))}</span>
          <span class="dh-tr-verbs">${T.traitVerbs[k].split(' · ').join('<br>')}</span>
        </button>`;
        }).join('')}
      </div>
    </div>

    <!-- ===== 2 COLONNES ===== -->
    <div class="dh-main">

      <!-- ---- COLONNE GAUCHE ---- -->
      <div class="dh-col">

        <!-- DÉGÂTS & SANTÉ -->
        <section class="dh-panel s-combat">
          <div class="dh-banner"><i></i><span>${t('sheetDamageHealth')}</span><i></i></div>
          <div class="dh-thrrow">
            <div class="dh-thrbar minor"><span>${t('sheetMinorDmg')}</span><em>Cochez 1 PV</em></div>
            <button class="dh-thrval" data-thr="1" title="Modifier les seuils">${thr.major}</button>
            <div class="dh-thrbar major"><span>${t('sheetMajorDmg')}</span><em>Cochez 2 PV</em></div>
            <button class="dh-thrval" data-thr="2" title="Modifier les seuils">${thr.severe}</button>
            <div class="dh-thrbar severe"><span>${t('sheetSevereDmg')}</span><em>Cochez 3 PV</em></div>
          </div>
          <p class="dh-help">Seuils = ${bareBonesActive ? `${t('sheetBareBonesBadge')} ` : "base d'armure "}${thr.baseMajor}/${thr.baseSevere} + Niveau ${c.level}${c.thresholds.bonus ? ` ${signed(c.thresholds.bonus)} (aptitudes)` : ''}${thr.autoBonus ? ` ${signed(thr.autoBonus)} (${thr.autoParts.join(' + ')})` : ''}. Comparez les dégâts reçus aux seuils.</p>

          <div class="dh-gauge">
            <div class="dh-g-head"><span class="dh-g-lbl">PV</span>
              <span class="dh-g-nums"><b>${c.hp.current}</b>/${c.hp.max}</span>
              <span class="dh-g-tools">
                <button class="dh-g-lock" data-hp-slot="-1" title="Retirer 1 case débloquée" ${c.hp.unlocked <= 0 ? 'disabled' : ''}>−</button>
                <button class="dh-g-lock" data-hp-slot="1" title="Débloquer 1 case bonus" ${c.hp.max >= 12 ? 'disabled' : ''}>+</button>
                <button class="dh-g-lock" data-hlock title="Masquer les cases déblocables vides">⟲</button>
              </span>
            </div>
            <div class="dh-boxrow">
              ${Array.from({ length: Math.max(12, c.hp.max) }, (_, i) => {
                const avail = i < c.hp.active;
                const extraOn = !avail && i < c.hp.max;
                const locked = i >= c.hp.max;
                const filled = i < c.hp.current;
                return `<button class="dh-box${avail ? '' : ' dash'}${extraOn ? ' xtra' : ''}${locked ? ' locked' : ''}${filled ? ' on' : ''}" data-hpbox="${i}" ${locked ? 'aria-disabled="true" title="Emplacement verrouillé — utilisez + ou la montée de niveau"' : ''}></button>`;
              }).join('')}
            </div>
          </div>

          <div class="dh-gauge">
            <div class="dh-g-head"><span class="dh-g-lbl">Stress</span>
              <span class="dh-g-nums"><b>${c.stress.current}</b>/${c.stress.max}</span>
              <span class="dh-g-tools">
                <button class="dh-g-lock" data-st-slot="-1" title="Retirer 1 case débloquée" ${c.stress.unlocked <= 0 ? 'disabled' : ''}>−</button>
                <button class="dh-g-lock" data-st-slot="1" title="Débloquer 1 case bonus" ${c.stress.max >= 12 ? 'disabled' : ''}>+</button>
                <button class="dh-g-lock" data-slock title="Masquer les cases déblocables vides">⟲</button>
              </span>
            </div>
            <div class="dh-boxrow">
              ${Array.from({ length: Math.max(12, c.stress.max) }, (_, i) => {
                const avail = i < c.stress.active;
                const extraOn = !avail && i < c.stress.max;
                const locked = i >= c.stress.max;
                const filled = i < c.stress.current;
                return `<button class="dh-box stress${avail ? '' : ' dash'}${extraOn ? ' xtra' : ''}${locked ? ' locked' : ''}${filled ? ' on' : ''}" data-stbox="${i}" ${locked ? 'aria-disabled="true" title="Emplacement verrouillé — utilisez + ou la montée de niveau"' : ''}></button>`;
              }).join('')}
            </div>
          </div>
          <div class="dh-dmg-bar">
            <button class="btn small" id="btn-take-dmg" title="${esc(t('takeDamageTitle'))}">${t('sheetTakeDamageBtn')}</button>
            <button class="btn ${c.hp.current === 0 ? 'danger' : 'ghost'} small" id="btn-death-move" title="${esc(t('deathMoveBtn'))}">${t('deathMoveBtn')}${c.hp.current === 0 ? ' !' : ''}</button>
          </div>
          <div class="dh-conds">
            <span class="dh-cond-lbl">${t('sheetStates')}</span>
            ${CONDITIONS.map(cond => `<button class="dh-cond ${c.conditions?.includes(cond) ? 'on' : ''}" data-cond="${esc(cond)}">${esc(cond)}</button>`).join('')}
          </div>
        </section>

        <!-- ESPOIR -->
        <section class="dh-panel s-traits">
          <div class="dh-banner"><i></i><span>Espoir</span><i></i></div>
          <div class="dh-hope-head">
            <span>Espoir : <b>${c.hope.current}</b>/${effHopeMax}</span>
            <span>Cicatrices : <b>${c.scars || 0}</b>
              <button class="dh-g-lock" data-scar="-1" title="Retirer 1 cicatrice" ${(c.scars || 0) <= 0 ? 'disabled' : ''}>−</button>
              <button class="dh-g-lock" data-scar="1" title="Ajouter 1 cicatrice (barre 1 losange d'Espoir)" ${(c.scars || 0) >= totalHopePips ? 'disabled' : ''}>+</button>
            </span>
          </div>
          <div class="dh-hopetrack" title="Espoir — cliquez un losange">
            ${Array.from({ length: totalHopePips }, (_, i) => {
              const scarred = i >= effHopeMax;
              const on = i < c.hope.current && !scarred;
              return `<button class="dh-diamond ${on ? 'on' : ''}${scarred ? ' scarred' : ''}" data-hoped="${i}" ${scarred ? 'aria-disabled="true" title="Emplacement condamné par une cicatrice"' : ''}></button>`;
            }).join('')}
          </div>
          <p class="dh-help">${t('sheetHopeHint')}</p>
          <label class="dh-fl dh-fl-hope"><span>${t('sheetHopeFeature')}</span>
            <textarea data-f="hopeFeature" rows="4" placeholder="${t('sheetFeatureHope')}">${esc(c.hopeFeature)}</textarea></label>
        </section>

        <!-- EXPÉRIENCES -->
        <section class="dh-panel s-traits">
          <div class="dh-banner"><i></i><span>${t('sheetExperiences')}</span><i></i></div>
          ${c.experiences.map((e, i) => `
          <div class="dh-exprow">
            <input class="dh-exp-name" data-ef="${i}:name" value="${esc(e.name)}" placeholder="Expérience ${i + 1}…">
            <input type="number" class="dh-ribbon" data-ef="${i}:mod" value="${e.mod}" min="-9" max="9" title="Modificateur — cliquez le dé pour l'ajouter à un jet">
            <button class="dh-exp-roll" data-eroll="${i}" title="Utiliser cette Expérience (dépense 1 Espoir)">${uiIcon('dice')}</button>
          </div>`).join('')}
        </section>

        <!-- OR -->
        <section class="dh-panel s-bag">
          <div class="dh-banner"><i></i><span>Or</span><i></i></div>
          <div class="dh-gold">
            <div class="dh-goldgrp">
              <div class="dh-gpips" title="Poignées — cliquez la ${gt.handfuls}e pastille pour ajuster">${Array.from({ length: 10 }, (_, i) => `<button class="gpip g1 ${i < gt.handfuls ? 'on' : ''}" data-goldpip="handfuls:${i}"></button>`).join('')}</div>
              <div class="dh-gold-lbl"><span>${t('sheetHandfuls')}</span><b class="dh-gold-n">${gt.handfuls}/10</b>
                <span class="dh-gold-btns"><button data-goldbtn="handfuls:-1" title="−1 poignée">−</button><button data-goldbtn="handfuls:1" title="+1 poignée">+</button></span></div>
            </div>
            <div class="dh-goldgrp">
              <div class="dh-gpips" title="Sacs — 1 sac = 10 poignées">${Array.from({ length: 10 }, (_, i) => `<button class="gpip g2 ${i < gt.bags ? 'on' : ''}" data-goldpip="bags:${i}"></button>`).join('')}</div>
              <div class="dh-gold-lbl"><span>${t('sheetBags')}</span><b class="dh-gold-n">${gt.bags}/10</b>
                <span class="dh-gold-btns"><button data-goldbtn="bags:-1" title="−1 sac">−</button><button data-goldbtn="bags:1" title="+1 sac">+</button></span></div>
            </div>
            <div class="dh-goldgrp chest">
              <div class="dh-gpips" title="Coffre — 1 coffre = 10 sacs">${Array.from({ length: 1 }, (_, i) => `<button class="gpip g3 ${i < gt.chests ? 'on' : ''}" data-goldpip="chests:${i}"></button>`).join('')}</div>
              <div class="dh-gold-lbl"><span>Coffres</span><b class="dh-gold-n">${gt.chests}/1</b>
                <span class="dh-gold-btns"><button data-goldbtn="chests:-1" title="−1 coffre">−</button><button data-goldbtn="chests:1" title="+1 coffre">+</button></span></div>
            </div>
          </div>
          <div class="dh-gold-foot">
            <span>Total : <b>${goldTotal}</b> poignées · 10 poignées = 1 sac · 10 sacs = 1 coffre</span>
            <button class="btn ghost small" data-goldconv title="${esc(t('convertTitle'))}">${t('convert')}</button>
          </div>
        </section>

        <!-- APTITUDE DE CLASSE -->
        <section class="dh-panel s-traits">
          <div class="dh-banner"><i></i><span>${t('sheetClassAbility')}</span><i></i></div>
          <div class="dh-cf">
            <textarea data-f="classFeature" rows="6" placeholder="${t('sheetClassFeatures')}">${esc(c.classFeature)}</textarea>
          </div>
        </section>
      </div>

      <!-- ---- COLONNE DROITE ---- -->
      <div class="dh-col">

        <!-- ARMES -->
        <section class="dh-panel s-combat">
          <div class="dh-banner"><i></i><span>Armes</span><i></i></div>

          <!-- ===== ACTIONS & ATTAQUES : tableau tactique rapide (style D&D Beyond) ===== -->
          <div class="dha-block" id="dh-actions">
            <div class="dha-head">
              <span class="dha-t">${t('sheetActions')}</span>
              <span class="dha-toggles">
                <button class="dha-tbtn ${ui.atkAdv ? 'on' : ''}" id="dha-adv" title="Appliquer Avantage (+1d6) aux attaques rapides">${t('sheetAdv')}</button>
                <button class="dha-tbtn ${ui.atkDis ? 'on' : ''}" id="dha-dis" title="Appliquer Désavantage (−1d6) aux attaques rapides">${t('sheetDisadv')}</button>
                <button class="dha-tbtn crit ${ui.atkCrit ? 'on' : ''}" id="dha-crit" title="Dégâts critiques : max des dés (Maîtrise × faces) + jet normal + bonus fixe">${uiIcon('crit')} Critique</button>
              </span>
            </div>
            ${activeBf ? (() => {
              const bfSpec = calcDamageSpec(c.proficiency, activeBf.dmgDice, activeBf.dmgBonus, { crit: ui.atkCrit });
              const bfLabel = ui.atkCrit ? `${uiIcon('crit')} ${bfSpec.critMax}+${bfSpec.normalNotation}` : bfSpec.normalNotation;
              return `
            <div class="dh-bf-banner">
              <span>${uiIcon('paw')} <b>Forme bestiale : ${esc(activeBf.fr)}</b> (${T.traits[activeBf.trait] || activeBf.trait} +${activeBf.traitBonus}, Évasion +${activeBf.evasionBonus}${activeBf.advantages?.length ? ` · Avantages : ${esc(activeBf.advantages.join(', '))}` : ''})</span>
              <button class="btn ghost small" id="bf-exit-fast">${t('quit')}</button>
            </div>
            <div class="dha-row">
              <span class="dha-icon" title="Forme bestiale">${uiIcon('paw')}</span>
              <span class="dha-name">
                <b>${esc(activeBf.fr)} (naturel)</b>
                <small>${T.traits[activeBf.trait] || ''} · ${esc(L(activeBf.range))}</small>
              </span>
              <span class="dha-range">${esc(L(activeBf.range))}</span>
              <button class="dha-btn atk" data-bf-atk title="Jet d'attaque en Forme bestiale">${signed(effTrait(activeBf.trait))}</button>
              <button class="dha-btn dmg" data-bf-dmg title="${ui.atkCrit ? `Dégâts critiques : ${bfSpec.critMax} + ${bfSpec.normalNotation}` : 'Dégâts naturels en Forme bestiale'}">${bfLabel}</button>
            </div>`;
            })() : ''}
            ${(c.weapons.filter(w => w.primary || w.secondary).length ? c.weapons.filter(w => w.primary || w.secondary) : c.weapons.filter(w => w.state === 'active')).map(w => {
              const wStats = resolveWeaponCombatStats(c, w, { weapons, armors, equipMods, effTrait, activeBf });
              const mod = wStats.totalAtkMod;
              const spec = calcDamageSpec(c.proficiency, w.dice, wStats.totalDmgBonus, { crit: ui.atkCrit });
              const dmgLabel = ui.atkCrit ? `${uiIcon('crit')} ${spec.critMax}+${spec.normalNotation}` : esc(spec.normalNotation);
              return `<div class="dha-row">
                <span class="dha-icon" title="${w.dmgType === 'mag' ? 'Magique' : 'Physique'}">${w.dmgType === 'mag' ? uiIcon('magic') : uiIcon('crossedSwords')}</span>
                <span class="dha-name">
                  <b>${esc(w.name || 'Arme')}</b>
                  <small>${T.traits[w.trait] || ''} · ${w.hands === 'two' ? t('sheet2Hands') : t('sheet1Hand')} · ${esc(L(w.range || ''))}</small>
                  ${wStats.pompousBlocked ? `<small style="color:#ffb4b4;display:block">${t('sheetPompousBlocked')}</small>` : ''}
                </span>
                <span class="dha-range">${esc(L(w.range || '—'))}</span>
                <button class="dha-btn atk" data-dha-atk="${esc(w.uid)}" title="Jet de Dualité + ${esc(T.traits[w.trait] || '')}${wStats.atkBonus ? ` (${signed(wStats.atkBonus)} arme)` : ''}">${signed(mod)}</button>
                <button class="dha-btn dmg" data-dha-dmg="${esc(w.uid)}" title="${ui.atkCrit ? `Dégâts critiques : ${spec.critMax} + ${spec.normalNotation}` : `Dégâts : ${spec.qty} × ${esc(w.dice)}${spec.flatBonus ? ' ' + fmtBonus(spec.flatBonus) : ''}`}">${dmgLabel}</button>
              </div>`;
            }).join('') || (!activeBf ? '<div class="dh-help">' + t('sheetEquipHint') + '</div>' : '')}
            ${c.companion && compStats ? (() => {
              const compSpec = calcDamageSpec(compStats.diceCount, compStats.dice, compStats.dmgBonus, { crit: ui.atkCrit });
              const compLabel = ui.atkCrit ? `${uiIcon('crit')} ${compSpec.critMax}+${compSpec.normalNotation}` : esc(compSpec.normalNotation);
              return `
            <div class="dha-row">
              <span class="dha-icon" title="${t('sheetCompanion')}">${uiIcon('wolf')}</span>
              <span class="dha-name">
                <b>${esc(c.companion.name || 'Compagnon')}</b>
                <small>${esc(c.companion.attackName || t('sheetAttack'))} · ${esc(L(compStats.range))} · Éva ${esc(compStats.evasion)}</small>
              </span>
              <span class="dha-range">${esc(L(compStats.range))}</span>
              <button class="dha-btn atk" data-comp-atk title="Jet d'attaque du compagnon (Instinct)">${signed(effTrait('instinct'))}</button>
              <button class="dha-btn dmg" data-comp-dmg title="${ui.atkCrit ? `Dégâts critiques : ${compSpec.critMax} + ${compSpec.normalNotation}` : 'Dégâts du compagnon'}">${compLabel}</button>
            </div>`;
            })() : ''}
          </div>

          <div class="dh-prof" title="Maîtrise — nombre de dés de dégâts lancés">
            <span class="dh-g-lbl">${t('sheetProficiency')}</span>
            <span class="dh-prof-pips">
              ${Array.from({ length: 6 }, (_, i) => `<button class="dh-profpip ${i < c.proficiency ? 'on' : ''}" data-prof="${i}"></button>`).join('')}
            </span>
            <span class="dh-g-nums">×${c.proficiency} dé${c.proficiency > 1 ? 's' : ''}</span>
          </div>
          <div id="dh-wlist">
            ${c.weapons.map((w, i) => weaponCardHTML(w, i, c, { weapons, armors, equipMods, effTrait, activeBf })).join('')}
            ${c.weapons.length < 4 ? `<button class="dh-wadd" data-wadd>＋ Ajouter une arme</button>` : ''}
          </div>
        </section>

        <!-- ARMURE ACTIVE -->
        <section class="dh-panel s-combat">
          <div class="dh-banner"><i></i><span>${t('sheetActiveArmor')}</span><i></i></div>
          <div class="dh-wgrid armor">
            <label class="dh-fl w2"><span>Nom</span><input data-af="name" value="${esc(c.armorCard.name)}" placeholder="Ex. : Cotte de mailles"></label>
            <label class="dh-fl"><span>${t('sheetBaseScore')}</span><input type="number" data-af="baseScore" value="${c.armorCard.baseScore}" min="0" max="12"></label>
            <label class="dh-fl"><span>${t('sheetBaseMajor')}</span><input type="number" data-af="baseMajor" value="${c.armorCard.baseMajor}" min="0" max="40"></label>
            <label class="dh-fl"><span>${t('sheetBaseSevere')}</span><input type="number" data-af="baseSevere" value="${c.armorCard.baseSevere}" min="0" max="60"></label>
          </div>
          <p class="dh-help">${t('sheetArmorFeedHint')}</p>
          <label class="dh-fl"><span>${t('sheetFeature')}</span><input data-af="feature" value="${esc(c.armorCard.feature)}" placeholder="${t('sheetFeatureArmor')}"></label>
          <button class="dh-wadd" data-aadd>${t('sheetAddArmor')}</button>
        </section>

        <!-- INVENTAIRE -->
        <section class="dh-panel s-bag">
          <div class="dh-banner"><i></i><span>${t('sheetInventory')}</span><i></i></div>
          <div class="dh-inv-tools">
            <div class="search-bar">
              <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
              <input type="text" id="inv-q" placeholder="Rechercher un objet à ajouter…" autocomplete="off">
            </div>
            <button class="btn ghost small dh-inv-catbtn" id="inv-catalog" title="${esc(t('sheetCatalogTitle'))}">${t('sheetCatalog')}</button>
          </div>
          <div id="inv-suggest"></div>
          <div id="inv-list">
            ${c.inventory.map((it, i) => {
              /* détection équipement : armure (itemId → armors) ou arme (itemId → weapons) */
              const armorDef = it.itemId ? armors.find(a => a.id === it.itemId) : null;
              const weaponDef = it.itemId ? weapons.find(w => w.id === it.itemId) : null;
              if (armorDef) {
                const equipped = c.armorCard?.compendiumId === armorDef.id;
                const desc = it.desc || armorDef.desc || '';
                return `<div class="inv-item ${equipped ? 'equipped' : ''}">
                  <span class="ii-name">${esc(it.name)} <span class="tag" style="margin-left:4px">Armure</span></span>
                  ${desc ? `<span class="ii-desc" title="${esc(desc)}">${esc(desc)}</span>` : ''}
                  <span class="ii-sub">Score ${armorDef.armorScore} · Seuils ${armorDef.major}/${armorDef.severe}${armorDef.heavy ? ' · Lourd' : ''}</span>
                  <div class="ii-actions">
                    <button class="btn small ${equipped ? 'ghost' : ''}" data-inv-eq-armor="${armorDef.id}">${equipped ? t('sheetStow') : t('sheetEquip')}</button>
                    <div class="ii-qty">
                      <button class="qbtn" data-qty="${i}:-1">−</button>
                      <span class="qval">${it.qty ?? 1}</span>
                      <button class="qbtn" data-qty="${i}:1">+</button>
                    </div>
                    <button class="icon-btn ii-del" data-del-inv="${i}" title="Retirer">
                      <svg viewBox="0 0 24 24"><path d="M5 7h14"/><path d="M9 7V5h6v2"/><path d="M7 7l1 13h8l1-13"/></svg>
                    </button>
                  </div>
                </div>`;
              }
              if (weaponDef) {
                const owned = c.weapons.find(w => w.compendiumId === weaponDef.id);
                const equipped = owned && (owned.primary || owned.secondary);
                const desc = it.desc || weaponDef.desc || '';
                return `<div class="inv-item ${equipped ? 'equipped' : ''}">
                  <span class="ii-name">${esc(it.name)} <span class="tag" style="margin-left:4px">Arme</span></span>
                  ${desc ? `<span class="ii-desc" title="${esc(desc)}">${esc(desc)}</span>` : ''}
                  <span class="ii-sub">${T.traits[weaponDef.trait] || ''} · ${esc(L(weaponDef.range))} · ${weaponDef.dice}${fmtBonus(weaponDef.dmgBonus)}${weaponDef.burden === 'twoHanded' ? ' · 2 mains' : ''}</span>
                  <div class="ii-actions">
                    ${owned
                      ? `<button class="btn small ghost" data-inv-eq-weapon="${esc(weaponDef.id)}" data-owned-uid="${esc(owned.uid)}">${equipped ? t('sheetStow') : t('sheetEquip')}</button>`
                      : `<button class="btn small" data-inv-eq-weapon="${esc(weaponDef.id)}">${t('sheetEquip')}</button>`}
                    <div class="ii-qty">
                      <button class="qbtn" data-qty="${i}:-1">−</button>
                      <span class="qval">${it.qty ?? 1}</span>
                      <button class="qbtn" data-qty="${i}:1">+</button>
                    </div>
                    <button class="icon-btn ii-del" data-del-inv="${i}" title="Retirer">
                      <svg viewBox="0 0 24 24"><path d="M5 7h14"/><path d="M9 7V5h6v2"/><path d="M7 7l1 13h8l1-13"/></svg>
                    </button>
                  </div>
                </div>`;
              }
              const itemDef = it.itemId
                ? generalItems.find(g => g.id === it.itemId)
                : generalItems.find(g => g.fr === it.name || g.en === it.name);
              const isConsumable = it.type === 'consumable' || itemDef?.type === 'consumable';
              const defDesc = getLang() === 'en'
                ? (itemDef?.descEn || itemDef?.desc || itemDef?.descFr || '')
                : (itemDef?.descFr || itemDef?.desc || itemDef?.descEn || '');
              const fullDesc = (defDesc && (!it.desc || it.desc.length < defDesc.length || getLang() === 'en'))
                ? defDesc
                : (it.desc || defDesc);
              return `<div class="inv-item">
              <span class="ii-name" title="${esc(fullDesc)}">${esc(it.name)}${isConsumable ? ' <span class="tag" style="margin-left:4px">' + t('sheetConsumable') + '</span>' : ''}</span>
              ${fullDesc ? `<span class="ii-desc" title="${esc(fullDesc)}">${esc(fullDesc)}</span>` : ''}
              <div class="ii-actions">
                ${isConsumable ? `<button class="btn small btn-use-item" data-use-inv="${i}" title="${esc(t('useItemTitle'))}">${uiIcon('potion')} ${t('useItem')}</button>` : ''}
                <div class="ii-qty">
                  <button class="qbtn" data-qty="${i}:-1">−</button>
                  <span class="qval">${it.qty ?? 1}</span>
                  <button class="qbtn" data-qty="${i}:1">+</button>
                </div>
                <button class="icon-btn ii-del" data-del-inv="${i}" title="Retirer">
                  <svg viewBox="0 0 24 24"><path d="M5 7h14"/><path d="M9 7V5h6v2"/><path d="M7 7l1 13h8l1-13"/></svg>
                </button>
              </div>
            </div>`;
            }).join('') || '<div class="dh-help">' + t('sheetInvEmpty') + '</div>'}
          </div>
          <div class="dh-invadd">
            <input type="text" id="inv-new" placeholder="Ajouter un objet perso…">
            <button class="btn small" id="inv-add">${t('addItem')}</button>
          </div>
        </section>
      </div>
    </div>

    <!-- ===== PLUS : cartes · aptitudes · background · journal ===== -->
    <div class="dh-morewrap s-more">
      <div class="tabbar">
        ${moreTabs().map(tb => `<button class="tb ${ui.more === tb.id ? 'active' : ''}" data-stab="${tb.id}">${esc(tb.label)}</button>`).join('')}
      </div>
      <div id="stab-body"></div>
    </div>

    <!-- pied de licence DPCGL 2.0 (discret) -->
    <footer class="dpcgl-mini">
      <img src="assets/dpcgl-community-logo.png" alt="Daggerheart Compatible">
      <span>Daggerheart™ Compatible. Terms at Daggerheart.com</span>
    </footer>
  </div>`;

  const body = $('#stab-body', main);
  if (ui.more === 'cards') await tabCards(body, c, { cards, domains, armors, weapons, equipMods, main, params });
  else if (ui.more === 'features') tabFeatures(body, c, { cl, sub, classes, subclasses, transformations, beastforms, compStats, main, params });
  else if (ui.more === 'background') tabBackground(body, c, { main });
  else if (ui.more === 'journal') tabJournal(body, c, { main });

  bindAll(main, c, { main, params, weapons, armors, cards, generalItems, thr, activeBf, traitBonusOf, effTrait, effEvasion, equipMods, compStats, armMax, effHopeMax, subclasses, transformations, transformationsFr });

  /* B15 : restitue le focus et le scroll après re-render */
  if (focusSel) {
    const target = main.querySelector(focusSel);
    if (target && document.activeElement !== target) {
      try { target.focus({ preventScroll: true }); } catch (e) { /* noop */ }
    }
  }
  window.scrollTo({ top: scrollY });
}

/* ============ carte d'arme ============ */
function weaponCardHTML(w, i, c, ctx = {}) {
  /* règles P/S : mutuellement exclusives sur une même arme ;
     si l'arme principale équipée est à 2 mains, aucune arme secondaire possible */
  const twoHandedPrimary = c.weapons.some((x, j) => j !== i && x.primary && x.hands === 'two' && x.state === 'active');
  const wStats = resolveWeaponCombatStats(c, w, ctx);
  return `
  <div class="dh-wcard ${w.state === 'inventory' ? 'inv' : ''}">
    <div class="dh-wtop">
      <span class="dh-wswitch">
        <button class="ws ${w.state === 'active' ? 'on' : ''}" data-wstate="${i}:active" title="Arme portée / en main">${t('sheetRangeIcon')}</button>
        <button class="ws ${w.state === 'inventory' ? 'on' : ''}" data-wstate="${i}:inventory" title="Arme rangée dans le sac">${t('sheetBag')}</button>
      </span>
      <span class="dh-whands" title="Nombre de mains">
        <button class="wh ${w.hands === 'one' ? 'on' : ''}" data-whands="${i}:one">${t('sheet1Hand')}</button>
        <button class="wh ${w.hands === 'two' ? 'on' : ''}" data-whands="${i}:two">${t('sheet2Hands')}</button>
      </span>
      <span class="dh-wrole">
        <label title="Arme principale (exclusif avec S sur la même arme)"><input type="checkbox" data-wrole="${i}:primary" ${w.primary ? 'checked' : ''} ${w.secondary ? 'disabled' : ''}>P</label>
        <label title="${twoHandedPrimary || (w.primary && w.hands === 'two') ? 'Indisponible : arme principale à deux mains' : 'Arme secondaire (exclusif avec P sur la même arme)'}"><input type="checkbox" data-wrole="${i}:secondary" ${w.secondary ? 'checked' : ''} ${(w.primary || twoHandedPrimary) ? 'disabled' : ''}>S</label>
      </span>
      <button class="icon-btn dh-wdel" data-wdel="${i}" title="Retirer cette arme">
        <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
    </div>
    <div class="dh-wgrid">
      <label class="dh-fl w2"><span>Nom</span><input data-wf="${i}:name" value="${esc(w.name)}" placeholder="Nom de l'arme"></label>
      <label class="dh-fl"><span>${t('sheetTrait')}</span>
        <select data-wf="${i}:trait">${TRAIT_KEYS.map(k => `<option value="${k}" ${w.trait === k ? 'selected' : ''}>${T.traits[k]}</option>`).join('')}</select></label>
      <label class="dh-fl"><span>${t('sheetRange')}</span><input data-wf="${i}:range" value="${esc(L(w.range))}" placeholder="Mêlée · Distance…"></label>
      <label class="dh-fl"><span>${t('sheetDiceBonus')}</span>
        <div class="dh-wdice-row">
          <select data-wf="${i}:dice">${DICE.map(d => `<option ${w.dice === d ? 'selected' : ''}>${d}</option>`).join('')}</select>
          <input type="number" data-wf="${i}:dmgBonus" value="${parseInt(w.dmgBonus, 10) || 0}" min="-10" max="30" title="Bonus fixe de dégâts (+N)">
        </div>
      </label>
      <label class="dh-fl"><span>Type</span>
        <select data-wf="${i}:dmgType">
          <option value="phy" ${w.dmgType === 'phy' ? 'selected' : ''}>${t('sheetPhysical')}</option>
          <option value="mag" ${w.dmgType === 'mag' ? 'selected' : ''}>${t('sheetMagic')}</option>
        </select></label>
      ${(() => {
        const wSpec = calcDamageSpec(c.proficiency, w.dice, wStats.totalDmgBonus, { crit: ui.atkCrit });
        return `<button class="btn small dh-wdmg" data-wroll="${i}" title="${ui.atkCrit ? esc(t('sheetCritDmgTitle', { formula: `${wSpec.critMax} + ${wSpec.normalNotation}` })) : esc(t('sheetRollDmgTitle', { formula: `${wSpec.qty} × ${w.dice}${wSpec.flatBonus ? ' ' + fmtBonus(wSpec.flatBonus) : ''}` }))}">${ui.atkCrit ? `${uiIcon('crit')} ${wSpec.critMax}+${wSpec.normalNotation}` : `${uiIcon('dice')} ${wSpec.normalNotation}`}</button>`;
      })()}
    </div>
    <label class="dh-fl"><span>${t('sheetFeature')}</span><input data-wf="${i}:feature" value="${esc(w.feature)}" placeholder="${t('sheetFeatureWeapon')}"></label>
    ${wStats.pompousBlocked ? `<div class="dh-help" style="color:#ffb4b4;margin:.3rem 0 0">${t('sheetPompousBlocked')}</div>` : ''}
  </div>`;
}

/* ============ interactions ============ */
function bindAll(root, c, ctx) {
  const { main, params } = ctx;
  const refresh = () => { saveChar(c); render(main, params); };

  $('#btn-undo', root)?.addEventListener('click', () => {
    const entry = popSheetUndo(c);
    if (!entry) return;
    toast(t('sheetUndone', { label: t(entry.labelKey) }));
    refresh();
  });

  /* --- portrait du personnage (redimensionné côté client pour localStorage) --- */
  const portBox = $('#dh-portrait', root);
  const portIn = $('#portrait-file', root);
  if (portBox && portIn) {
    portBox.addEventListener('click', (e) => {
      if (e.target.closest('#dh-portrait-del') || e.target === portIn) return;
      portIn.click();
    });
    portBox.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); portIn.click(); }
    });
    $('#dh-portrait-del', root)?.addEventListener('click', (e) => {
      e.stopPropagation();
      c.portrait = '';
      refresh();
      toast('Portrait retiré.');
    });
    portIn.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (!f) return;
      if (!f.type.startsWith('image/')) { toast('Fichier image invalide.'); return; }
      if (f.size > 15 * 1024 * 1024) { toast(getLang() === 'en' ? 'Image too large (max 15 MB).' : 'Image trop volumineuse (max 15 Mo).'); return; }
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onload = () => {
        try {
          const maxSide = 360;
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          const c2d = canvas.getContext('2d');
          c2d.fillStyle = '#141122';
          c2d.fillRect(0, 0, w, h);
          c2d.drawImage(img, 0, 0, w, h);
          c.portrait = canvas.toDataURL('image/jpeg', 0.84);
          refresh();
          toast('Portrait mis à jour.');
        } catch (err) {
          toast('Impossible de charger ce portrait (stockage plein ou image invalide).');
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        toast('Fichier image invalide.');
      };
      img.src = url;
    });
  }

  /* --- niveau --- */
  $('[data-lvl="-1"]', root)?.addEventListener('click', async () => {
    if (c.level <= 1) return;
    if (!await confirmModal(t('sheetLevelDownConfirm', { from: c.level, to: c.level - 1 }), { danger: true })) return;
    c.level = Math.max(1, c.level - 1);
    refresh();
    toast(`Niveau ${c.level} (ajustement manuel) — seuils recalculés.`);
  });
  $('#dh-levelup', root)?.addEventListener('click', async () => {
    if (c.level >= 10) { toast('Niveau maximum (10) atteint.'); return; }
    openLevelUp(c, { onDone: () => render(main, params) });
  });

  /* --- champs texte/nombre génériques --- */
  $$('[data-f]', root).forEach(inp => inp.addEventListener('change', () => {
    const k = inp.dataset.f;
    if (k === 'evasion') {
      const bfB = ctx?.activeBf?.evasionBonus || 0;
      const gearB = ctx?.equipMods?.evasion || 0;
      const parsed = parseInt(inp.value, 10);
      if (!Number.isFinite(parsed)) { inp.value = String(ctx?.effEvasion ?? c.evasion); return; }
      c.evasion = Math.max(0, Math.min(30, parsed - bfB - gearB));
    }
    else if (k === 'armorScore') {
      const stoneskin = hasAncestryAbility(c, 'Stoneskin', 'Peau de pierre') ? 1 : 0;
      const wArmor = ctx?.equipMods?.armorScore || 0;
      const presArmor = ctx?.equipMods?.armorScorePresence ? Math.max(0, ctx?.effTrait?.('presence') || 0) : 0;
      const nextBase = Math.max(0, Math.min(12, (parseInt(inp.value, 10) || 0) - stoneskin - wArmor - presArmor));
      if (hasBareBonesActive(c, { weapons: ctx?.weapons, armors: ctx?.armors }) && nextBase > 0) {
        inp.value = String(ctx?.armMax ?? 0);
        toast(getLang() === 'en'
          ? 'Bare Bones is active: equip armor via the picker to replace it.'
          : 'Os nus actif : équipez une armure via le sélecteur pour la remplacer.');
        return;
      }
      c.armorCard.baseScore = nextBase;
      refresh();
      return;
    }
    else if (k === 'transformation') {
      const raw = inp.value.trim();
      const rawL = raw.toLowerCase();
      const trDef = rawL ? ((ctx?.transformations || []).find(tr =>
        tr.fr.toLowerCase() === rawL || tr.en.toLowerCase() === rawL || tr.id.toLowerCase() === rawL
      ) || (() => {
        const frM = (ctx?.transformationsFr || []).find(tr => tr.fr.toLowerCase() === rawL || tr.en.toLowerCase() === rawL);
        return frM ? (ctx?.transformations || []).find(tr => tr.id === frM.id) : null;
      })()) : null;
      c.transformationId = trDef ? trDef.id : '';
      c.transformation = trDef ? trDef.fr : inp.value;
      refresh();
      return;
    }
    else if (k === 'classFeature') {
      c.customClassFeature = true;
      c.classFeature = inp.value;
    }
    else c[k] = inp.value;
    saveChar(c);
  }));

  /* --- emplacements d'armure (12, verrouillés au-delà du score d'armure) --- */
  $$('[data-apip]', root).forEach(p => p.addEventListener('click', () => {
    const i = +p.dataset.apip;
    if (i >= ctx.armMax && i >= c.armorSlots.used) {
      toast(`Emplacement verrouillé — dépasse votre valeur d'armure active (${ctx.armMax}).`);
      return;
    }
    pushSheetUndo(c, 'sheetUndoArmor');
    c.armorSlots.used = (i < c.armorSlots.used) ? i : i + 1;
    refresh();
  }));

  /* --- jets de trait (overlay) --- */
  $$('[data-troll]', root).forEach(t => t.addEventListener('click', (e) => {
    if (e.target.closest('input')) return;
    openRoller(c, { trait: t.dataset.troll }, ctx);
  }));

  /* --- PV / Stress : cases actives + déblocage explicite (+ / − / ⟲) --- */
  $$('[data-hpbox]', root).forEach(b => b.addEventListener('click', () => {
    const i = +b.dataset.hpbox;
    if (i >= c.hp.max) {
      toast('Emplacement verrouillé — débloquez une case avec + ou lors de la montée de niveau.');
      return;
    }
    pushSheetUndo(c, 'sheetUndoHp');
    c.hp.current = (i < c.hp.current) ? i : i + 1;
    syncMaxes(c); refresh();
  }));
  $$('[data-stbox]', root).forEach(b => b.addEventListener('click', () => {
    const i = +b.dataset.stbox;
    if (i >= c.stress.max) {
      toast('Emplacement verrouillé — débloquez une case avec + ou lors de la montée de niveau.');
      return;
    }
    pushSheetUndo(c, 'sheetUndoStress');
    c.stress.current = (i < c.stress.current) ? i : i + 1;
    syncMaxes(c); refresh();
  }));
  $$('[data-hp-slot]', root).forEach(b => b.addEventListener('click', () => {
    const d = +b.dataset.hpSlot;
    pushSheetUndo(c, 'sheetUndoHp');
    c.hp.unlocked = Math.max(0, Math.min(12 - c.hp.active, (c.hp.unlocked || 0) + d));
    syncMaxes(c); refresh();
  }));
  $$('[data-st-slot]', root).forEach(b => b.addEventListener('click', () => {
    const d = +b.dataset.stSlot;
    pushSheetUndo(c, 'sheetUndoStress');
    c.stress.unlocked = Math.max(0, Math.min(12 - c.stress.active, (c.stress.unlocked || 0) + d));
    syncMaxes(c); refresh();
  }));
  $('[data-hlock]', root)?.addEventListener('click', () => {
    pushSheetUndo(c, 'sheetUndoHp');
    c.hp.unlocked = Math.max(0, Math.min(c.hp.unlocked, c.hp.current - c.hp.active));
    syncMaxes(c); refresh();
  });
  $('[data-slock]', root)?.addEventListener('click', () => {
    pushSheetUndo(c, 'sheetUndoStress');
    c.stress.unlocked = Math.max(0, Math.min(c.stress.unlocked, c.stress.current - c.stress.active));
    syncMaxes(c); refresh();
  });

  /* --- dégâts & mouvement de mort & états --- */
  $('#btn-take-dmg', root)?.addEventListener('click', () => openDamageModal(c, ctx.thr, ctx.activeBf, () => render(main, params), ctx.armMax));
  $('#btn-death-move', root)?.addEventListener('click', () => openDeathMoveModal(c, () => render(main, params)));
  $$('[data-cond]', root).forEach(b => b.addEventListener('click', () => {
    const cond = b.dataset.cond;
    c.conditions = c.conditions || [];
    if (c.conditions.includes(cond)) c.conditions = c.conditions.filter(x => x !== cond);
    else c.conditions.push(cond);
    refresh();
  }));

  /* --- Espoir & Cicatrices --- */
  $$('[data-hoped]', root).forEach(d => d.addEventListener('click', () => {
    const i = +d.dataset.hoped;
    if (i >= ctx.effHopeMax) {
      toast('Emplacement condamné par une cicatrice.');
      return;
    }
    pushSheetUndo(c, 'sheetUndoHope');
    c.hope.current = (i < c.hope.current) ? i : i + 1;
    refresh();
  }));
  $$('[data-scar]', root).forEach(b => b.addEventListener('click', () => {
    const d = +b.dataset.scar;
    const totalPips = 6 + (ctx?.compStats?.hopeBonus || 0);
    pushSheetUndo(c, 'sheetUndoScars');
    c.scars = Math.max(0, Math.min(totalPips, (c.scars || 0) + d));
    c.hope.current = Math.min(c.hope.current, Math.max(0, totalPips - c.scars));
    refresh();
  }));

  /* --- seuils : modal --- */
  $$('[data-thr]', root).forEach(b => b.addEventListener('click', () => editThresholds(c, ctx, () => render(main, params))));

  /* --- expériences --- */
  $$('[data-ef]', root).forEach(inp => inp.addEventListener('change', () => {
    const [i, k] = inp.dataset.ef.split(':');
    if (k === 'mod') c.experiences[+i].mod = Math.max(-9, Math.min(9, parseInt(inp.value, 10) || 0));
    else c.experiences[+i].name = inp.value;
    saveChar(c);
  }));
  $$('[data-eroll]', root).forEach(b => b.addEventListener('click', () => openRoller(c, { expIdx: +b.dataset.eroll }, ctx)));

  /* --- or : clic pastille = remplir jusqu'à N ; re-clic dernière = vider ; à 10/10 → report auto --- */
  $$('[data-goldpip]', root).forEach(p => p.addEventListener('click', () => {
    const [g, idx] = p.dataset.goldpip.split(':');
    const i = +idx;
    const cur = c.goldTrack[g];
    pushSheetUndo(c, 'sheetUndoGold');
    c.goldTrack[g] = (i + 1 === cur) ? i : i + 1; // re-clic sur la dernière remplie la vide
    /* remplissage complet d'un palier → conversion immédiate vers le palier supérieur (sans dépasser le plafond) */
    if (g === 'handfuls' && c.goldTrack.handfuls >= 10 && c.goldTrack.bags < 10) { c.goldTrack.handfuls -= 10; c.goldTrack.bags++; toast('10 poignées → 1 sac.'); }
    if (g === 'bags' && c.goldTrack.bags >= 10 && c.goldTrack.chests < 1) { c.goldTrack.bags -= 10; c.goldTrack.chests++; toast('10 sacs → 1 coffre.'); }
    refresh();
  }));
  /* --- or : boutons ± (report auto dès 10 unités, emprunt au palier inférieur) --- */
  $$('[data-goldbtn]', root).forEach(b => b.addEventListener('click', () => {
    const [g, d] = b.dataset.goldbtn.split(':');
    const max = g === 'chests' ? 1 : 10;
    pushSheetUndo(c, 'sheetUndoGold');
    let v = c.goldTrack[g] + (+d);
    if (v > max) { // report automatique au palier supérieur
      if (g === 'handfuls' && c.goldTrack.bags < 10) { c.goldTrack.bags++; v = 1; toast('10 poignées → 1 sac.'); }
      else if (g === 'bags' && c.goldTrack.chests < 1) { c.goldTrack.chests++; v = 1; toast('10 sacs → 1 coffre.'); }
      else v = max;
    }
    if (v === max && max === 10 && g !== 'chests') { // pile 10 : conversion immédiate (10 poignées = 1 sac)
      if (g === 'handfuls' && c.goldTrack.bags < 10) { c.goldTrack.bags++; v = 0; toast('10 poignées → 1 sac.'); }
      else if (g === 'bags' && c.goldTrack.chests < 1) { c.goldTrack.chests++; v = 0; toast('10 sacs → 1 coffre.'); }
    }
    if (v < 0) { // emprunt au palier inférieur : casser 1 unité du palier supérieur
      if (g === 'handfuls' && c.goldTrack.bags >= 1) { c.goldTrack.bags--; v = 9; toast('1 sac brisé en 10 poignées.'); }
      else if (g === 'bags' && c.goldTrack.chests >= 1) { c.goldTrack.chests--; v = 9; toast('1 coffre brisé en 10 sacs.'); }
      else v = 0;
    }
    c.goldTrack[g] = Math.max(0, Math.min(max, v));
    refresh();
  }));
  $('[data-goldconv]', root)?.addEventListener('click', () => {
    const gt = c.goldTrack;
    let moved = false;
    const prev = { ...gt };
    while (gt.handfuls >= 10 && gt.bags < 10) { gt.handfuls -= 10; gt.bags++; moved = true; }
    while (gt.bags >= 10 && gt.chests < 1) { gt.bags -= 10; gt.chests++; moved = true; }
    if (moved) {
      const cur = { ...gt };
      c.goldTrack = prev;
      pushSheetUndo(c, 'sheetUndoGold');
      c.goldTrack = cur;
    }
    refresh();
    toast(moved ? 'Or converti : 10 poignées → 1 sac, 10 sacs → 1 coffre.' : 'Rien à convertir.');
  });

  /* --- armes --- */
  $$('[data-wadd]', root).forEach(b => b.addEventListener('click', () => weaponPicker(c, ctx, () => render(main, params))));
  /* --- armure : sélecteur du compendium (comme les armes) --- */
  $$('[data-aadd]', root).forEach(b => b.addEventListener('click', () => armorPicker(c, ctx, () => render(main, params))));
  $$('[data-wstate]', root).forEach(b => b.addEventListener('click', () => {
    const [i, st] = b.dataset.wstate.split(':');
    const w = c.weapons[+i];
    if (!w) return;
    w.state = st;
    if (st === 'inventory') {
      w.primary = false;
      w.secondary = false;
    } else if (st === 'active' && w.primary && w.hands === 'two' && c.weapons.some((x, j) => j !== +i && x.secondary)) {
      c.weapons.forEach((x, j) => { if (j !== +i) x.secondary = false; });
      toast('Arme à deux mains : l\'arme secondaire est rangée.');
    }
    refresh();
  }));
  $$('[data-whands]', root).forEach(b => b.addEventListener('click', () => {
    const [i, h] = b.dataset.whands.split(':');
    c.weapons[+i].hands = h;
    /* une arme principale passée à 2 mains déséquipe toute arme secondaire */
    if (h === 'two' && c.weapons[+i].primary) {
      c.weapons.forEach((w, j) => { if (j !== +i) w.secondary = false; });
      toast('Arme à deux mains : l\'arme secondaire est rangée.');
    }
    refresh();
  }));
  $$('[data-wrole]', root).forEach(cb => cb.addEventListener('change', () => {
    const [i, role] = cb.dataset.wrole.split(':');
    const on = cb.checked;
    const w = c.weapons[+i];
    if (!w) return;
    if (on) {
      /* P et S sont mutuellement exclusifs sur une même arme */
      w[role === 'primary' ? 'secondary' : 'primary'] = false;
      /* une seule arme P (ou S) à la fois */
      c.weapons.forEach((x, j) => { if (j !== +i) x[role] = false; });
      /* arme principale à 2 mains : pas d'arme secondaire possible */
      if (role === 'primary' && w.hands === 'two') {
        c.weapons.forEach((x, j) => { if (j !== +i) x.secondary = false; });
        toast('Arme principale à deux mains : aucune arme secondaire équipée.');
      }
    }
    w[role] = on;
    refresh();
  }));
  $$('[data-wf]', root).forEach(inp => inp.addEventListener('change', () => {
    const [i, k] = inp.dataset.wf.split(':');
    const weapon = c.weapons[+i];
    if (k === 'name') weapon.customName = true;
    else if (k === 'feature') weapon.customFeature = true;
    else weapon.customStats = true;
    weapon[k] = k === 'dmgBonus' ? (parseInt(inp.value, 10) || 0) : inp.value;
    saveChar(c);
    if (k === 'dice' || k === 'dmgBonus' || k === 'trait' || k === 'range' || k === 'dmgType') render(main, params);
  }));
  $$('[data-wdel]', root).forEach(b => b.addEventListener('click', () => {
    c.weapons.splice(+b.dataset.wdel, 1);
    refresh();
  }));
  $$('[data-wroll]', root).forEach(b => b.addEventListener('click', () => {
    const w = c.weapons[+b.dataset.wroll];
    if (!w) return;
    if (resolveWeaponCombatStats(c, w, ctx).pompousBlocked) { toast(t('sheetPompousBlocked')); return; }
    rollDamage(c.id, w.uid, { crit: ui.atkCrit });
  }));

  /* --- maîtrise --- */
  $$('[data-prof]', root).forEach(p => p.addEventListener('click', () => {
    const i = +p.dataset.prof;
    c.proficiency = (i + 1 === c.proficiency) ? i : i + 1;
    c.proficiency = Math.max(1, Math.min(6, c.proficiency));
    refresh();
  }));

  /* --- armure active --- */
  $$('[data-af]', root).forEach(inp => inp.addEventListener('change', () => {
    const k = inp.dataset.af;
    if (k === 'name') c.armorCard.customName = true;
    else if (k === 'feature') c.armorCard.customFeature = true;
    else c.armorCard.customStats = true;
    if (k === 'name' || k === 'feature') c.armorCard[k] = inp.value;
    else c.armorCard[k] = Math.max(0, parseInt(inp.value, 10) || 0);
    saveChar(c);
    if (k === 'baseScore' || k === 'baseMajor' || k === 'baseSevere') render(main, params);
  }));

  /* --- inventaire --- */
  $$('[data-qty]', root).forEach(b => b.addEventListener('click', () => {
    const [i, d] = b.dataset.qty.split(':').map(Number);
    const it = c.inventory[i];
    if (it) { it.qty = Math.max(1, (it.qty ?? 1) + d); refresh(); }
  }));
  $$('[data-use-inv]', root).forEach(b => b.addEventListener('click', () => {
    const i = +b.dataset.useInv;
    const it = c.inventory[i];
    if (!it) return;
    const qty = it.qty ?? 1;
    const itemDef = it.itemId ? ctx.generalItems.find(g => g.id === it.itemId) : ctx.generalItems.find(g => g.fr === it.name);
    const desc = it.desc || itemDef?.descFr || itemDef?.descEn || '';
    if (qty <= 1) {
      c.inventory.splice(i, 1);
      toast(`« ${it.name} » utilisé (retiré de l'inventaire)${desc ? ' — ' + desc : ''}`);
    } else {
      it.qty = qty - 1;
      toast(`« ${it.name} » utilisé (${it.qty} restant(s))${desc ? ' — ' + desc : ''}`);
    }
    refresh();
  }));
  $$('[data-del-inv]', root).forEach(b => b.addEventListener('click', () => {
    c.inventory.splice(+b.dataset.delInv, 1); refresh();
  }));

  /* --- équipement depuis l'inventaire --- */
  /* équiper une armure : met à jour l'armure active, le score et les seuils */
  $$('[data-inv-eq-armor]', root).forEach(b => b.addEventListener('click', () => {
    const def = ctx.armors.find(a => a.id === b.dataset.invEqArmor);
    if (!def) return;
    if (c.armorCard?.compendiumId === def.id) {
      /* Ranger : revient à l'état sans armure */
      c.armorCard = {
        compendiumId: null, name: '',
        baseScore: 0, baseMajor: 0, baseSevere: 0,
        feature: '',
      };
      c.armorId = null;
      toast(t('sheetArmorStowed'));
    } else {
      c.armorCard = {
        compendiumId: def.id, name: def.fr,
        baseScore: def.armorScore, baseMajor: def.major, baseSevere: def.severe,
        feature: def.desc || '',
        ...(def.modifiers ? { modifiers: def.modifiers } : {}),
      };
      c.armorId = def.id;
      toast(`« ${def.fr} » équipée — Score ${def.armorScore}, seuils ${def.major}/${def.severe}.`);
      if (checkHandOverflowAfterEquip(c, ctx, () => render(main, params))) { saveChar(c); return; }
    }
    refresh();
  }));
  /* équiper une arme : Principale si libre, sinon Secondaire (limite 2 mains au total) */
  $$('[data-inv-eq-weapon]', root).forEach(b => b.addEventListener('click', () => {
    const def = ctx.weapons.find(w => w.id === b.dataset.invEqWeapon);
    if (!def) return;
    const owned = c.weapons.find(w => w.compendiumId === def.id);
    if (owned && (owned.primary || owned.secondary)) {
      owned.primary = false; owned.secondary = false; owned.state = 'inventory';
      toast(`« ${def.fr} » rangée.`);
      refresh(); return;
    }
    if (owned) {
      /* déjà possédée mais rangée : ré-équipe selon la place */
      equipWeaponInSlot(c, owned);
      refresh(); return;
    }
    const w = {
      uid: uid(), compendiumId: def.id, name: def.fr, trait: def.trait, range: def.range,
      dice: def.dice, dmgBonus: def.dmgBonus || 0, dmgType: def.dmgType, feature: def.desc || '',
      ...(def.modifiers ? { modifiers: def.modifiers } : {}),
      hands: def.burden === 'twoHanded' ? 'two' : 'one',
      state: 'active', primary: false, secondary: false,
    };
    c.weapons.push(w);
    equipWeaponInSlot(c, w);
    toast(`« ${def.fr} » équipée.`);
    refresh();
  }));
  function equipWeaponInSlot(c, w) {
    const twoHandedEquipped = c.weapons.some(x => x !== w && x.primary && x.hands === 'two' && x.state === 'active');
    const primaryFree = !c.weapons.some(x => x.primary);
    if (w.hands === 'two') {
      /* 2 mains : occupe Principale et chasse toute Secondaire */
      c.weapons.forEach(x => { if (x !== w) { x.primary = false; x.secondary = false; } });
      w.primary = true; w.secondary = false; w.state = 'active';
    } else if (primaryFree && !twoHandedEquipped) {
      w.primary = true; w.state = 'active';
    } else if (!twoHandedEquipped && !c.weapons.some(x => x.secondary)) {
      w.secondary = true; w.state = 'active';
    } else {
      /* plus de place : arme portée mais non assignée */
      w.state = 'active';
      toast('Emplacements P/S occupés — arme portée, ajustez manuellement.');
    }
  }

  /* --- Actions & Attaques : boutons tactiles 3D + Avantage/Désavantage/Forme bestiale/Compagnon --- */
  $('#dha-adv', root)?.addEventListener('click', () => {
    ui.atkAdv = !ui.atkAdv;
    if (ui.atkAdv) ui.atkDis = false;
    $('#dha-adv', root).classList.toggle('on', ui.atkAdv);
    $('#dha-dis', root)?.classList.remove('on');
  });
  $('#dha-dis', root)?.addEventListener('click', () => {
    ui.atkDis = !ui.atkDis;
    if (ui.atkDis) ui.atkAdv = false;
    $('#dha-dis', root).classList.toggle('on', ui.atkDis);
    $('#dha-adv', root)?.classList.remove('on');
  });
  $('#dha-crit', root)?.addEventListener('click', () => {
    ui.atkCrit = !ui.atkCrit;
    render(main, params);
  });
  $('#bf-exit-fast', root)?.addEventListener('click', () => {
    c.beastform = null;
    toast('Forme bestiale quittée.');
    refresh();
  });
  $('[data-bf-atk]', root)?.addEventListener('click', () => {
    if (!ctx.activeBf) return;
    rollDuality({
      mod: ctx.effTrait(ctx.activeBf.trait),
      label: `Forme bestiale : ${ctx.activeBf.fr}`,
      charId: c.id,
      advantage: ui.atkAdv,
      disadvantage: ui.atkDis,
      customDamage: {
        qty: Math.max(1, Math.min(6, c.proficiency)),
        dice: ctx.activeBf.dmgDice,
        bonus: parseInt(ctx.activeBf.dmgBonus, 10) || 0,
        label: `Dégâts — ${ctx.activeBf.fr}`,
      },
    });
  });
  $('[data-bf-dmg]', root)?.addEventListener('click', () => {
    if (!ctx.activeBf) return;
    rollCustomDamage({
      qty: Math.max(1, Math.min(6, c.proficiency)),
      dice: ctx.activeBf.dmgDice,
      bonus: parseInt(ctx.activeBf.dmgBonus, 10) || 0,
      label: `Dégâts — ${ctx.activeBf.fr}`,
      crit: ui.atkCrit,
    });
  });
  $('[data-comp-atk]', root)?.addEventListener('click', () => {
    if (!c.companion) return;
    const cs = ctx.compStats || calcCompanionStats(c);
    rollDuality({
      mod: ctx.effTrait('instinct'),
      label: `${c.companion.name || 'Compagnon'} · ${c.companion.attackName || 'Attaque'}`,
      charId: c.id,
      advantage: ui.atkAdv,
      disadvantage: ui.atkDis,
      customDamage: {
        qty: cs.diceCount,
        dice: cs.dice,
        bonus: cs.dmgBonus,
        label: `Dégâts — ${c.companion.name || 'Compagnon'}`,
      },
    });
  });
  $('[data-comp-dmg]', root)?.addEventListener('click', () => {
    if (!c.companion) return;
    const cs = ctx.compStats || calcCompanionStats(c);
    rollCustomDamage({
      qty: cs.diceCount,
      dice: cs.dice,
      bonus: cs.dmgBonus,
      label: `Dégâts — ${c.companion.name || 'Compagnon'}`,
      crit: ui.atkCrit,
    });
  });
  $$('[data-dha-atk]', root).forEach(b => b.addEventListener('click', () => {
    const w = c.weapons?.find(x => x.uid === b.dataset.dhaAtk);
    if (w && resolveWeaponCombatStats(c, w, ctx).pompousBlocked) {
      toast(t('sheetPompousBlocked'));
      return;
    }
    const bfBonus = w ? ctx.traitBonusOf(w.trait) : 0;
    rollAttack(c.id, b.dataset.dhaAtk, {
      advantage: ui.atkAdv,
      disadvantage: ui.atkDis,
      weapons: ctx.weapons,
      armors: ctx.armors,
      activeBf: ctx.activeBf,
      equipMods: ctx.equipMods,
      extraLabel: bfBonus && ctx.activeBf ? ctx.activeBf.fr : '',
    });
  }));
  $$('[data-dha-dmg]', root).forEach(b => b.addEventListener('click', () => {
    const w = c.weapons?.find(x => x.uid === b.dataset.dhaDmg);
    if (w && resolveWeaponCombatStats(c, w, ctx).pompousBlocked) {
      toast(t('sheetPompousBlocked'));
      return;
    }
    rollDamage(c.id, b.dataset.dhaDmg, {
      crit: ui.atkCrit,
      weapons: ctx.weapons,
      armors: ctx.armors,
      activeBf: ctx.activeBf,
      equipMods: ctx.equipMods,
    });
  }));

  $('#inv-add', root)?.addEventListener('click', () => {
    const inp = $('#inv-new', root);
    if (inp.value.trim()) { c.inventory.push({ name: inp.value.trim(), qty: 1 }); refresh(); }
  });
  $('#inv-new', root)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#inv-add', root).click(); });
  $('#inv-catalog', root)?.addEventListener('click', () => openInventoryCatalog(c, ctx, () => render(main, params)));
  const q = $('#inv-q', root), sug = $('#inv-suggest', root);
  if (q) q.addEventListener('input', () => {
    const s = q.value.trim().toLowerCase();
    if (s.length < 2) { sug.innerHTML = ''; return; }
    /* recherche unifiée : objets généraux + armes + armures du compendium */
    const itemHits = ctx.generalItems.filter(g => (g.fr + ' ' + g.en + ' ' + (g.descFr || '')).toLowerCase().includes(s)).slice(0, 6)
      .map(g => ({ kind: 'item', itemType: g.type, id: g.id, fr: g.fr, icon: uiIcon(g.type === 'consumable' ? 'potion' : 'loot'), sub: `${g.type === 'consumable' ? 'Consommable' : 'Butin'}${g.rarity ? ' · ' + g.rarity : ''}${g.campaign ? ' · ' + (CAMPAIGN_LABELS[g.campaign] || g.campaign) : ''}`, desc: g.descFr || g.descEn || '' }));
    const weaponHits = ctx.weapons.filter(w => (w.fr + ' ' + w.en + ' ' + (w.desc || '')).toLowerCase().includes(s)).slice(0, 4)
      .map(w => ({ kind: 'weapon', id: w.id, fr: w.fr, icon: uiIcon('crossedSwords'), sub: `${T.traits[w.trait] || ''} · ${L(w.range)} · ${w.dice}${fmtBonus(w.dmgBonus)}${w.burden === 'twoHanded' ? ' · 2 mains' : ''}${w.campaign ? ' · ' + (CAMPAIGN_LABELS[w.campaign] || w.campaign) : ''}`, desc: w.desc || '' }));
    const armorHits = ctx.armors.filter(a => (a.fr + ' ' + (a.en || '') + ' ' + (a.desc || '')).toLowerCase().includes(s)).slice(0, 4)
      .map(a => ({ kind: 'armor', id: a.id, fr: a.fr, icon: uiIcon('shield'), sub: `Armure · Score ${a.armorScore} · Seuils ${a.major}/${a.severe}${a.heavy ? ' · Lourd' : ''}${a.campaign ? ' · ' + (CAMPAIGN_LABELS[a.campaign] || a.campaign) : ''}`, desc: a.desc || '' }));
    const hits = [...itemHits, ...weaponHits, ...armorHits].slice(0, 12);
    sug.innerHTML = hits.map(g => `
      <button class="inv-sug" data-add-id="${g.id}" data-add-kind="${g.kind}">
        <span class="is-type">${g.icon}</span>
        <span class="is-body"><span class="is-name">${esc(g.fr)}</span>
        <span class="is-sub">${esc(g.sub)}${g.desc ? ' — ' + esc(g.desc.slice(0, 90)) + (g.desc.length > 90 ? '…' : '') : ''}</span></span>
        <span class="is-add">＋</span>
      </button>`).join('');
    $$('[data-add-id]', sug).forEach(b => b.addEventListener('click', () => {
      const hit = hits.find(x => x.id === b.dataset.addId);
      if (!hit) return;
      const ex = c.inventory.find(x => x.itemId === hit.id);
      if (ex) ex.qty = (ex.qty ?? 1) + 1;
      else c.inventory.push({ name: hit.fr, qty: 1, desc: hit.desc, itemId: hit.id, ...(hit.itemType ? { type: hit.itemType } : {}) });
      q.value = ''; sug.innerHTML = '';
      refresh();
      toast(`« ${hit.fr} » ajouté à l'inventaire.`);
    }));
  });

  /* --- onglets mobiles & plus --- */
  $$('[data-mtab]', root).forEach(b => b.addEventListener('click', () => {
    ui.mtab = b.dataset.mtab;
    $$('.dh-mtabs .mt', root).forEach(x => x.classList.toggle('active', x.dataset.mtab === ui.mtab));
    const sheetEl = $('.dh-sheet', root);
    if (sheetEl) sheetEl.dataset.mtab = ui.mtab;
  }));
  $$('[data-stab]', root).forEach(b => b.addEventListener('click', () => {
    ui.more = b.dataset.stab;
    render(main, params);
  }));

  /* --- actions d'en-tête : repos court / repos long guidés --- */
  $('#rest-short', root).addEventListener('click', () => openRestModal(c, 'short', () => render(main, params)));
  $('#rest-long', root).addEventListener('click', () => openRestModal(c, 'long', () => render(main, params)));
  $('#btn-export', root).addEventListener('click', () => {
    const slug = (c.name || 'perso').toLowerCase().replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'perso';
    exportJsonFile(`daggerborne-${slug}.json`, c, `Exporter ${c.name || 'le personnage'}`);
  });
  $('#btn-import', root).addEventListener('click', () => $('#file-import', root).click());
  $('#file-import', root).addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > MAX_CHAR_IMPORT_BYTES) {
      toast(t('fileTooLarge'));
      return;
    }
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const obj = importCharacterFromText(rd.result);
        toast(`« ${obj.name} » importé.`);
        go('sheet', obj.id);
      } catch (err) { toast('Fichier invalide : export de personnage attendu.'); }
    };
    rd.readAsText(f);
  });
  $('#btn-delete', root).addEventListener('click', async () => {
    if (!await confirmModal(t('sheetDeleteConfirm', { name: c.name }), { danger: true })) return;
    setState(s => { s.characters = s.characters.filter(x => x.id !== c.id); });
    go('chars');
  });
}

/* ============ OVERLAY : Dés de Dualité (2d12) ============ */
function openRoller(c, preset = {}, ctx = null) {
  const back = el(`<div class="modal-back" role="dialog" aria-modal="true"></div>`);
  const box = el(`<div class="modal-sheet dh-roll"></div>`);
  back.appendChild(box);
  document.body.appendChild(back);
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });

  const compExpBonus = ctx?.compStats?.expBonus || 0;
  const expList = [
    ...c.experiences.map((e, i) => ({ i, e, companion: false, key: String(i) }))
      .filter(x => x.e.name && x.e.name.trim()),
    ...((c.companion?.experiences || []).map((e, i) => ({ i, e: { ...e, mod: (e.mod || 0) + compExpBonus }, companion: true, key: `comp:${i}` }))
      .filter(x => x.e.name && x.e.name.trim())),
  ];
  const traitVal = (k) => (ctx?.effTrait ? ctx.effTrait(k) : (c.traits[k] || 0));
  box.innerHTML = `
    <h3>Jet d'action — ${esc(c.name || 'Personnage')}</h3>
    <div class="ms-meta">${t('sheetDualityHint')}</div>
    <div class="dhr-dice">
      <div class="dhr-die hope"><span class="l">Espoir d12</span><span class="v" id="dhr-h">—</span></div>
      <span class="dhr-vs">+</span>
      <div class="dhr-die fear"><span class="l">Peur d12</span><span class="v" id="dhr-f">—</span></div>
    </div>
    <div class="dhr-mods">
      <select id="dhr-trait">
        <option value="">${t('sheetPickTrait')}</option>
        ${TRAIT_KEYS.map(k => `<option value="${k}" ${preset.trait === k ? 'selected' : ''}>${T.traits[k]} ${signed(traitVal(k))}</option>`).join('')}
      </select>
      <select id="dhr-exp">
        <option value="">${t('sheetPickExp')}</option>
        ${expList.map(x => `<option value="${x.key}" ${!x.companion && preset.expIdx === x.i ? 'selected' : ''}>${x.companion ? `${esc(c.companion?.name || 'Compagnon')} ·` : '✦'} ${esc(x.e.name)} (${signed(x.e.mod)})</option>`).join('')}
      </select>
    </div>
    <label class="dhr-hopespend"><input type="checkbox" id="dhr-spend" checked> Dépenser 1 Espoir pour l'Expérience</label>
    <div class="dhr-toggles">
      <button class="btn ghost small" id="dhr-adv">${t('sheetAdv6')}</button>
      <button class="btn ghost small" id="dhr-dis">${t('sheetDisadv6')}</button>
    </div>
    <div class="dhr-result" id="dhr-res"></div>
    <div class="dhr-btns">
              <button class="btn ghost" id="dhr-close">${t('close')}</button>
      <button class="btn" id="dhr-go">${t('sheetRollDice')}</button>
    </div>`;

  let adv = false, dis = false;
  $('#dhr-close', box).addEventListener('click', () => back.remove());
  $('#dhr-adv', box).addEventListener('click', () => { adv = !adv; if (adv) dis = false; $('#dhr-adv', box).classList.toggle('sel', adv); $('#dhr-dis', box).classList.remove('sel'); });
  $('#dhr-dis', box).addEventListener('click', () => { dis = !dis; if (dis) adv = false; $('#dhr-dis', box).classList.toggle('sel', dis); $('#dhr-adv', box).classList.remove('sel'); });

  $('#dhr-go', box).addEventListener('click', async function rollAction() {
    if (this.dataset.rolling === '1') return;
    this.dataset.rolling = '1';
    this.disabled = true;
    const unlock = () => { this.dataset.rolling = ''; this.disabled = false; };

    const traitK = $('#dhr-trait', box).value || null;
    const expKey = $('#dhr-exp', box).value;
    const pickedExp = expKey === '' ? null : expList.find(x => x.key === expKey) || null;
    const spend = $('#dhr-spend', box).checked && !!pickedExp;

    if (isRolling()) { toast('Un lancer de dés est déjà en cours.'); unlock(); return; }
    if (spend && c.hope.current < 1) { toast("Pas assez d'Espoir pour utiliser cette Expérience."); unlock(); return; }
    const prevHope = c.hope.current;
    if (spend) { c.hope.current -= 1; saveChar(c); }

    let mod = 0; const parts = [];
    if (traitK) {
      mod += traitVal(traitK);
      const bfNote = ctx?.traitBonusOf?.(traitK) ? ` +${ctx.traitBonusOf(traitK)} Forme` : '';
      parts.push(`${T.traits[traitK]}${bfNote}`);
    }
    if (pickedExp) {
      const exp = pickedExp.companion ? c.companion?.experiences?.[pickedExp.i] : c.experiences[pickedExp.i];
      if (exp) {
        mod += (exp.mod || 0) + (pickedExp.companion ? compExpBonus : 0);
        parts.push(`${pickedExp.companion ? `${c.companion?.name || 'Compagnon'} :` : '✦'} ${exp.name}`);
      }
    }
    const label = parts.length ? parts.join(' + ') : "Jet d'action";

    /* ferme la fenêtre immédiatement pour laisser voir les dés 3D rouler (y compris d6 Avantage/Désavantage) */
    back.remove();

    const r = await rollDuality({ mod, label, charId: c.id, advantage: adv, disadvantage: dis });
    unlock();
    if (!r) {
      if (spend) { c.hope.current = prevHope; saveChar(c); }
      return;
    }
    if (ctx) render(ctx.main, ctx.params);
  });
}

/* ============ MODAL : Calculateur de dégâts & Armure ============ */
function openDamageModal(c, thr, activeBf, onDone, armMaxOverride = null) {
  const back = el(`<div class="modal-back" role="dialog" aria-modal="true"></div>`);
  const sheet = el(`<div class="modal-sheet"></div>`);
  back.appendChild(sheet);
  document.body.appendChild(back);
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });

  const armMax = armMaxOverride ?? calcArmorScore(c);
  const armAvail = Math.max(0, armMax - (c.armorSlots.used || 0));
  const massiveRule = !!getState().settings?.massiveDamageRule;

  sheet.innerHTML = `
    <h3>${t('sheetTakeDamage')}</h3>
    <div class="ms-meta">Seuils actuels : Majeurs ≥ <b>${thr.major}</b> · Graves ≥ <b>${thr.severe}</b>${massiveRule ? ` · Massifs ≥ <b>${thr.severe * 2}</b>` : ''}</div>
    <div class="field" style="margin:.7rem 0">
      <label>${t('sheetRawDamage')}</label>
      <input type="number" id="dmg-amt" min="0" max="999" value="10" style="font-size:1.1rem;font-weight:800">
    </div>
    <label class="dhr-hopespend" style="margin:.4rem 0">
      <input type="checkbox" id="dmg-armor" ${armAvail > 0 ? '' : 'disabled'}>
      Dépenser 1 emplacement d'armure (${armAvail}/${armMax} dispo — réduit d'un palier)
    </label>
    <label class="dhr-hopespend" style="margin:.4rem 0">
      <input type="checkbox" id="dmg-direct">
      ${t('sheetDirectDamage')}
    </label>
    <div class="panel" id="dmg-preview" style="margin:.75rem 0;padding:.65rem"></div>
    <div style="display:flex;gap:.5rem;justify-content:flex-end">
      <button class="btn ghost" id="dmg-cancel">${t('cancel')}</button>
      <button class="btn" id="dmg-apply">${t('apply')}</button>
    </div>`;

  const compute = () => {
    const amt = Math.max(0, parseInt($('#dmg-amt', sheet).value, 10) || 0);
    const direct = $('#dmg-direct', sheet).checked;
    const armEl = $('#dmg-armor', sheet);
    armEl.disabled = direct || armAvail <= 0;
    if (direct) armEl.checked = false;
    const useArmor = armEl.checked;
    const res = computeDamageApplication({
      dmg: amt, major: thr.major, severe: thr.severe,
      useArmor, armorAvailable: armAvail, direct, massiveRule,
    });
    const newHp = Math.max(0, c.hp.current - res.hpMarked);
    $('#dmg-preview', sheet).innerHTML = `
      <div style="font-size:.82rem;color:var(--text-dim)">Palier brut : <b>${esc(res.base.label)}</b> (${res.base.hp} PV)</div>
      <div style="font-size:.98rem;font-weight:800;color:var(--golden);margin-top:.2rem">
        Effet : −${res.hpMarked} PV (${c.hp.current} → ${newHp}/${c.hp.max})${res.armorSpent ? ' · −1 Armure' : ''}
      </div>
      ${newHp === 0 && res.hpMarked > 0 ? '<div style="font-size:.76rem;color:#ffb4b4;margin-top:.25rem">' + t('sheetFallsTo0') + '</div>' : ''}`;
    return res;
  };

  compute();
  $('#dmg-amt', sheet).addEventListener('input', compute);
  $('#dmg-armor', sheet).addEventListener('change', compute);
  $('#dmg-direct', sheet).addEventListener('change', compute);
  $('#dmg-cancel', sheet).addEventListener('click', () => back.remove());
  $('#dmg-apply', sheet).addEventListener('click', () => {
    const res = compute();
    pushSheetUndo(c, 'sheetUndoDamage');
    c.hp.current = Math.max(0, c.hp.current - res.hpMarked);
    c.armorSlots.used = Math.min(12, (c.armorSlots.used || 0) + res.armorSpent);
    saveChar(c);
    back.remove();
    toast(`−${res.hpMarked} PV (${res.finalLabel})${res.armorSpent ? ' · 1 emplacement d’armure coché' : ''}.`);
    const hasFragile = !!activeBf?.features?.some(f => /fragile/i.test(`${f?.name || ''} ${f?.nameEn || ''}`));
    if (hasFragile && res.finalLevel >= 2) {
      toast('Forme bestiale Fragile : vérifiez si vous quittez la forme (dégâts Majeurs+).');
    }
    onDone();
    if (c.hp.current === 0 && res.hpMarked > 0) {
      openDeathMoveModal(c, onDone);
    }
  });
}

/* ============ MODAL : Mouvement de mort (SRD 2.0) ============ */
function openDeathMoveModal(c, onDone) {
  const back = el(`<div class="modal-back" role="dialog" aria-modal="true"></div>`);
  const sheet = el(`<div class="modal-sheet"></div>`);
  back.appendChild(sheet);
  document.body.appendChild(back);
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });

  sheet.innerHTML = `
    <h3>${uiIcon('skull')} Mouvement de mort — ${esc(c.name || 'Personnage')}</h3>
    <div class="ms-meta">${t('sheetDeathChoices')}</div>
    <div style="display:flex;flex-direction:column;gap:.55rem;margin:.8rem 0">
      <button class="inv-sug" id="dm-avoid" style="text-align:left">
        <span class="is-type">${uiIcon('shield')}</span>
        <span class="is-body">
          <span class="is-name">${t('sheetAvoidDeath')}</span>
          <span class="is-sub">Vous sombrez dans l'inconscience. Lancez le dé d'Espoir (1d12) : si résultat ≤ Niveau (${c.level}), vous gagnez 1 Cicatrice (losange d'Espoir condamné).</span>
        </span>
      </button>
      <button class="inv-sug" id="dm-risk" style="text-align:left">
        <span class="is-type">${uiIcon('dice')}</span>
        <span class="is-body">
          <span class="is-name">Tout risquer</span>
          <span class="is-sub">Lancez les Dés de Dualité : sur un Double (Critique), tous vos PV et Stress sont restaurés ! Si Espoir &gt; Peur, vous effacez un total de PV et/ou de Stress égal au dé d'Espoir ; sinon vous mourez.</span>
        </span>
      </button>
      <button class="inv-sug" id="dm-blaze" style="text-align:left">
        <span class="is-type">${uiIcon('flame')}</span>
        <span class="is-body">
          <span class="is-name">${t('sheetLastStand')}</span>
          <span class="is-sub">Une ultime action héroïque devient automatiquement un Succès Critique, puis votre personnage franchit le voile de la mort.</span>
        </span>
      </button>
    </div>
    <div class="modal-close-row"><button class="btn ghost small" id="dm-close">${t('close')}</button></div>`;

  $('#dm-close', sheet).addEventListener('click', () => back.remove());
  $('#dm-blaze', sheet).addEventListener('click', () => {
    c.conditions = Array.from(new Set([...(c.conditions || []), 'Baroud d’honneur']));
    saveChar(c);
    back.remove();
    toast('Baroud d’honneur ! Action Critique automatique, puis repos éternel.');
    onDone();
  });
  $('#dm-avoid', sheet).addEventListener('click', async () => {
    back.remove();
    /* SRD 2.0 : vous sombrez dans l'inconscience, puis lancez le dé d'Espoir. */
    c.conditions = Array.from(new Set([...(c.conditions || []), 'Inconscient']));
    const r = await rollDice('1d12', { label: `Éviter la mort (Niv. ${c.level})` });
    if (!r) return;
    if (r.total <= c.level) {
      const totalHopePips = 6 + (calcCompanionStats(c)?.hopeBonus || 0);
      c.scars = Math.min(totalHopePips, (c.scars || 0) + 1);
      c.hope.current = Math.min(c.hope.current, Math.max(0, totalHopePips - c.scars));
      saveChar(c);
      toast(`Dé d'Espoir ${r.total} ≤ ${c.level} → +1 Cicatrice (${c.scars}/${totalHopePips}) !`);
    } else {
      toast(`Dé d'Espoir ${r.total} > ${c.level} → Pas de cicatrice !`);
    }
    onDone();
  });
  $('#dm-risk', sheet).addEventListener('click', async () => {
    back.remove();
    const r = await rollDuality({ label: 'Mouvement de mort — Tout risquer', charId: c.id });
    if (!r) return;
    if (r.result === 'crit' || r.hope === r.fear) {
      c.hp.current = c.hp.max;
      c.stress.current = 0;
      saveChar(c);
      toast(`Tout risquer — Succès Critique (double ${r.hope}) ! Tous les PV (${c.hp.max}) et le Stress sont restaurés !`);
    } else if (r.hope > r.fear) {
      /* SRD : effacez un total de PV et/ou de Stress égal à la valeur du dé d'Espoir. */
      askRiskSplit(c, r.hope, () => { saveChar(c); onDone(); });
      return;
    } else {
      toast(`Tout risquer échoué (Peur ${r.fear} > Espoir ${r.hope}) — Le personnage succombe.`);
    }
    onDone();
  });
}

/* ============ MODAL : répartition de « Tout risquer » (PV / Stress) ============ */
function askRiskSplit(c, amount, onDone) {
  const back = el(`<div class="modal-back" role="dialog" aria-modal="true"></div>`);
  const sheet = el(`<div class="modal-sheet"></div>`);
  back.appendChild(sheet);
  document.body.appendChild(back);
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });

  sheet.innerHTML = `
    <h3>${uiIcon('dice')} ${esc(t('sheetRiskSplitTitle', { n: amount }))}</h3>
    <div class="ms-meta">${esc(t('sheetRiskSplitHint', { n: amount }))}</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:.6rem;margin:.8rem 0">
      <div class="field" style="margin:0"><label>${t('sheetHpCleared')}</label><input type="number" id="risk-hp" value="${amount}" min="0" max="${amount}"></div>
      <div class="field" style="margin:0"><label>${t('sheetStressCleared')}</label><input type="number" id="risk-st" value="0" min="0" max="${amount}"></div>
    </div>
    <div class="panel" id="risk-preview" style="padding:.55rem;font-size:.85rem"></div>
    <div style="display:flex;gap:.5rem;justify-content:flex-end;margin-top:.8rem">
      <button class="btn" id="risk-ok">${t('apply')}</button>
    </div>`;

  const hpInp = $('#risk-hp', sheet);
  const stInp = $('#risk-st', sheet);
  const preview = () => {
    const hp = Math.max(0, Math.min(amount, parseInt(hpInp.value, 10) || 0));
    const st = Math.max(0, Math.min(amount, parseInt(stInp.value, 10) || 0));
    const total = Math.min(amount, hp + st);
    $('#risk-preview', sheet).innerHTML = `Réparti : <b>${total}</b> / ${amount} — ${t('sheetHpRemaining')} : <b>${c.hp.current}</b>/${c.hp.max} · Stress : <b>${c.stress.current}</b>/${c.stress.max}`;
  };
  preview();
  hpInp.addEventListener('input', preview);
  stInp.addEventListener('input', preview);
  $('#risk-ok', sheet).addEventListener('click', () => {
    let hp = Math.max(0, Math.min(amount, parseInt(hpInp.value, 10) || 0));
    let st = Math.max(0, Math.min(amount, parseInt(stInp.value, 10) || 0));
    if (hp + st > amount) st = Math.max(0, amount - hp);
    c.hp.current = Math.min(c.hp.max, c.hp.current + hp);
    c.stress.current = Math.max(0, c.stress.current - st);
    back.remove();
    toast(`Tout risquer — ${hp} PV et ${st} Stress effacé(s) (${hp + st}/${amount} utilisés).`);
    onDone();
  });
}

/* ============ MODAL : Repos court / Repos long guidés (SRD 2.0) ============ */
function openRestModal(c, mode, onDone) {
  const back = el(`<div class="modal-back" role="dialog" aria-modal="true"></div>`);
  const sheet = el(`<div class="modal-sheet"></div>`);
  back.appendChild(sheet);
  document.body.appendChild(back);
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });

  const tier = tierOf(c.level);
  const isLong = mode === 'long';
  const moves = isLong
    ? [
        { id: 'heal', label: t('restLongHeal'), desc: t('restLongHealDesc') },
        { id: 'stress', label: t('restLongStress'), desc: t('restLongStressDesc') },
        { id: 'armor', label: t('restLongArmor'), desc: t('restLongArmorDesc') },
        { id: 'prepare', label: t('restLongPrepare'), desc: t('restLongPrepareDesc') },
        { id: 'project', label: t('restLongProject'), desc: t('restLongProjectDesc') },
      ]
    : [
        { id: 'heal', label: t('restShortHeal', { tier }), desc: t('restShortHealDesc', { tier }) },
        { id: 'stress', label: t('restShortStress', { tier }), desc: t('restShortStressDesc', { tier }) },
        { id: 'armor', label: t('restShortArmor', { tier }), desc: t('restShortArmorDesc', { tier }) },
        { id: 'prepare', label: t('restLongPrepare'), desc: t('restShortPrepareDesc') },
      ];

  const counts = Object.fromEntries(moves.map(m => [m.id, 0]));
  if (isLong) { counts.heal = 1; counts.stress = 1; }
  else { counts.stress = 1; counts.armor = 1; }
  const totalPicked = () => Object.values(counts).reduce((a, b) => a + b, 0);
  let pcCount = Math.max(1, Math.min(10, parseInt(getState().encounter?.pcCount, 10) || 4));

  sheet.innerHTML = `
    <h3>${isLong ? `${uiIcon('moon')} ${t('restLongBtn')}` : `${uiIcon('camp')} ${t('restShortBtn')}`} — ${t('restDowntimeTitle')}</h3>
    <div class="ms-meta">${isLong
      ? esc(t('restLongIntro'))
      : esc(t('restShortIntro', { tier, count: c.shortRestsSinceLong || 0 }))}</div>
    ${!isLong && (c.shortRestsSinceLong || 0) >= 3 ? `<div class="panel" style="margin:.5rem 0;padding:.5rem;border-color:#d46868;color:#ffb4b4;font-size:.78rem">${esc(t('restThreeShortWarn'))}</div>` : ''}
    <div style="font-size:.82rem;color:var(--text-dim);margin:.55rem 0 .2rem" id="rest-picked-lbl">${t('restMovesPicked', { n: totalPicked() })}</div>
    <div style="display:flex;flex-direction:column;gap:.4rem;margin:.35rem 0 .7rem" id="rest-moves">
      ${moves.map(m => `
      <div class="dhr-hopespend" style="align-items:center;justify-content:space-between;gap:.6rem;margin:0;padding:.45rem .55rem;border:1px solid var(--border);border-radius:8px;background:var(--panel-3)">
        <span style="flex:1;min-width:0"><b>${esc(m.label)}</b><br><small style="color:var(--text-faint)">${esc(m.desc)}</small></span>
        <span class="ii-qty" style="flex-shrink:0">
          <button type="button" class="qbtn" data-rmove-dec="${m.id}" ${counts[m.id] <= 0 ? 'disabled' : ''}>−</button>
          <span class="qval" data-rmove-val="${m.id}">${counts[m.id]}</span>
          <button type="button" class="qbtn" data-rmove-inc="${m.id}" ${totalPicked() >= 2 ? 'disabled' : ''}>+</button>
        </span>
      </div>`).join('')}
    </div>
    <label class="dhr-hopespend" style="margin:.4rem 0">
      <input type="checkbox" id="rest-ally">
      ${esc(t('restAllyLabel'))}
    </label>
    ${isLong ? `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:.6rem;margin:.5rem 0;padding:.45rem .6rem;border:1px solid var(--border);border-radius:8px;background:var(--panel-3)">
      <span style="font-size:.82rem">${esc(t('restLongPcCount'))}</span>
      <span class="ii-qty">
        <button type="button" class="qbtn" id="rest-pc-dec" ${pcCount <= 1 ? 'disabled' : ''}>−</button>
        <span class="qval" id="rest-pc-val">${pcCount}</span>
        <button type="button" class="qbtn" id="rest-pc-inc" ${pcCount >= 10 ? 'disabled' : ''}>+</button>
      </span>
    </div>` : ''}
    <div style="display:flex;gap:.5rem;justify-content:flex-end;margin-top:.8rem">
      <button class="btn ghost" id="rest-cancel">${t('cancel')}</button>
      ${!isLong && (c.shortRestsSinceLong || 0) >= 3
        ? `<button class="btn" id="rest-go" disabled title="${esc(t('restLongRequiredTitle'))}">${t('restLongRequired')}</button>`
        : `<button class="btn" id="rest-go">${t('restApply')}</button>`}
    </div>`;

  const syncMoveUI = () => {
    const tot = totalPicked();
    const lbl = $('#rest-picked-lbl', sheet);
    if (lbl) lbl.innerHTML = t('restMovesPicked', { n: tot });
    for (const m of moves) {
      const valEl = $(`[data-rmove-val="${m.id}"]`, sheet);
      const decEl = $(`[data-rmove-dec="${m.id}"]`, sheet);
      const incEl = $(`[data-rmove-inc="${m.id}"]`, sheet);
      if (valEl) valEl.textContent = String(counts[m.id]);
      if (decEl) decEl.disabled = counts[m.id] <= 0;
      if (incEl) incEl.disabled = tot >= 2 || counts[m.id] >= 2;
    }
  };

  $$('[data-rmove-dec]', sheet).forEach(btn => btn.addEventListener('click', () => {
    const id = btn.dataset.rmoveDec;
    if (counts[id] > 0) { counts[id]--; syncMoveUI(); }
  }));
  $$('[data-rmove-inc]', sheet).forEach(btn => btn.addEventListener('click', () => {
    const id = btn.dataset.rmoveInc;
    if (totalPicked() >= 2) { toast('Maximum 2 mouvements par repos.'); return; }
    if (counts[id] < 2) { counts[id]++; syncMoveUI(); }
  }));
  if (isLong) {
    const syncPcUI = () => {
      const v = $('#rest-pc-val', sheet);
      const dec = $('#rest-pc-dec', sheet);
      const inc = $('#rest-pc-inc', sheet);
      if (v) v.textContent = String(pcCount);
      if (dec) dec.disabled = pcCount <= 1;
      if (inc) inc.disabled = pcCount >= 10;
    };
    $('#rest-pc-dec', sheet)?.addEventListener('click', () => { if (pcCount > 1) { pcCount--; syncPcUI(); } });
    $('#rest-pc-inc', sheet)?.addEventListener('click', () => { if (pcCount < 10) { pcCount++; syncPcUI(); } });
  }

  $('#rest-cancel', sheet).addEventListener('click', () => back.remove());
  $('#rest-go', sheet).addEventListener('click', () => {
    if (!isLong && (c.shortRestsSinceLong || 0) >= 3) {
      toast('Trois repos courts consécutifs : prenez un repos long avant de continuer (SRD 2.0).');
      return;
    }
    const logs = [];
    const effHopeMax = Math.max(0, 6 + (calcCompanionStats(c)?.hopeBonus || 0) - (c.scars || 0));
    const d4Roll = () => (1 + Math.floor(Math.random() * 4)) + tier;
    if (isLong) {
      for (let n = 0; n < (counts.heal || 0); n++) { c.hp.current = c.hp.max; logs.push('PV au max'); }
      for (let n = 0; n < (counts.stress || 0); n++) {
        c.stress.current = 0;
        if (c.companion?.stress) c.companion.stress.current = 0;
        logs.push('Stress 0');
      }
      for (let n = 0; n < (counts.armor || 0); n++) { c.armorSlots.used = 0; logs.push('Armure réparée'); }
      for (let n = 0; n < (counts.prepare || 0); n++) {
        const gain = $('#rest-ally', sheet).checked ? 2 : 1;
        c.hope.current = Math.min(effHopeMax, c.hope.current + gain);
        logs.push(`+${gain} Espoir`);
      }
      for (let n = 0; n < (counts.project || 0); n++) logs.push('Projet avancé');
      c.shortRestsSinceLong = 0;
      c.cardUses = {};
    } else {
      for (let n = 0; n < (counts.heal || 0); n++) {
        const v = d4Roll();
        c.hp.current = Math.min(c.hp.max, c.hp.current + v);
        logs.push(`+${v} PV`);
      }
      for (let n = 0; n < (counts.stress || 0); n++) {
        const v = d4Roll();
        c.stress.current = Math.max(0, c.stress.current - v);
        if (c.companion?.stress) c.companion.stress.current = Math.max(0, (c.companion.stress.current || 0) - v);
        logs.push(`−${v} Stress`);
      }
      for (let n = 0; n < (counts.armor || 0); n++) {
        const v = d4Roll();
        c.armorSlots.used = Math.max(0, (c.armorSlots.used || 0) - v);
        logs.push(`−${v} Armure`);
      }
      for (let n = 0; n < (counts.prepare || 0); n++) {
        const gain = $('#rest-ally', sheet).checked ? 2 : 1;
        c.hope.current = Math.min(effHopeMax, c.hope.current + gain);
        logs.push(`+${gain} Espoir`);
      }
      c.shortRestsSinceLong = (c.shortRestsSinceLong || 0) + 1;
      for (const k of Object.keys(c.cardUses || {})) {
        if (!k.startsWith('long:')) delete c.cardUses[k];
      }
    }
    /* SRD 2.0 : le MJ gagne 1d4 Peur sur un repos court, 1d4 + nombre de PJ sur un repos long. */
    const fearRoll = 1 + Math.floor(Math.random() * 4);
    const fearGain = isLong ? fearRoll + pcCount : fearRoll;
    setState(s => {
      s.fear = Math.min(12, (s.fear || 0) + fearGain);
      if (isLong) {
        s.encounter = s.encounter || { pcCount: 4, adj: {}, active: [], environmentId: null };
        s.encounter.pcCount = pcCount;
      }
    });
    logs.push(`+${fearGain} Peur (MJ)`);
    saveChar(c);
    back.remove();
    toast(getLang() === 'en'
      ? `${isLong ? 'Long rest' : 'Short rest'} applied${logs.length ? ': ' + logs.join(' · ') : ''}.`
      : `${isLong ? 'Repos long' : 'Repos court'} appliqué${logs.length ? ' : ' + logs.join(' · ') : ''}.`);
    onDone();
  });
}

/* ============ MODAL : seuils (bonus d'aptitudes) ============ */
function editThresholds(c, ctx, onDone) {
  const back = el(`<div class="modal-back" role="dialog" aria-modal="true"></div>`);
  const sheet = el(`<div class="modal-sheet"></div>`);
  back.appendChild(sheet);
  document.body.appendChild(back);
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });

  const th = thresholds(c, ctx);
  sheet.innerHTML = `
    <h3>${t('sheetThresholds')}</h3>
    <div class="ms-meta">${t('sheetRuleThresholds')}</div>
    <div class="ms-body">
      <p>
        <b style="color:#9fe0b0">${t('sheetDmgMinor')}</b> : &lt; seuil Majeur → <b>1 PV</b><br>
        <b style="color:#ff9d6f">${t('sheetDmgMajor')}</b> : ≥ seuil Majeur (et &lt; Grave) → <b>2 PV</b><br>
        <b style="color:#ff6b6b">${t('sheetDmgSevere')}</b> : ≥ seuil Grave → <b>3 PV</b>
      </p>
      <p class="dh-help">Seuils = ${th.bareBones ? `${t('sheetBareBonesBadge')} (${th.baseMajor}/${th.baseSevere})` : `base de votre armure (${th.baseMajor}/${th.baseSevere}, modifiable dans « Armure active »)`} + Niveau ${c.level} + bonus d'aptitudes${th.autoBonus ? ` + ${signed(th.autoBonus)} (${th.autoParts.join(' + ')})` : ''}.</p>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:.7rem;margin:.8rem 0">
        <div class="field" style="margin:0"><label>${t('sheetMajorThreshCalc')}</label>
          <div class="dh-thr-live" id="lv-major">${th.major}</div></div>
        <div class="field" style="margin:0"><label>${t('sheetSevereThreshCalc')}</label>
          <div class="dh-thr-live" id="lv-severe">${th.severe}</div></div>
      </div>
      <div class="field" style="margin:0"><label>Bonus d'aptitudes (ex. Peau épaisse +2)</label>
        <input type="number" id="thr-bonus" min="-9" max="20" value="${c.thresholds.bonus || 0}"></div>
      <div style="display:flex;gap:.5rem;justify-content:flex-end;margin-top:.8rem">
        <button class="btn ghost" id="thr-cancel">${t('cancel')}</button>
        <button class="btn" id="thr-save">${t('save')}</button>
      </div>
    </div>`;

  $('#thr-bonus', sheet).addEventListener('input', () => {
    const b = parseInt($('#thr-bonus', sheet).value, 10) || 0;
    const next = calcThresholdsDetail({ ...c, thresholds: { bonus: b } }, {
      subclasses: ctx?.subclasses,
      effTrait: ctx?.effTrait,
      weapons: ctx?.weapons,
      armors: ctx?.armors,
      equipMods: ctx?.equipMods,
    });
    $('#lv-major', sheet).textContent = next.major;
    $('#lv-severe', sheet).textContent = next.severe;
  });
  $('#thr-cancel', sheet).addEventListener('click', () => back.remove());
  $('#thr-save', sheet).addEventListener('click', () => {
    c.thresholds.bonus = Math.max(-9, Math.min(20, parseInt($('#thr-bonus', sheet).value, 10) || 0));
    saveChar(c);
    back.remove();
    toast(`Seuils : ${thresholds(c, ctx).major} / ${thresholds(c, ctx).severe}`);
    onDone();
  });
}

/* ============ MODAL : choisir une arme ============ */
function weaponPicker(c, ctx, onDone) {
  const back = el(`<div class="modal-back" role="dialog" aria-modal="true"></div>`);
  const sheet = el(`<div class="modal-sheet dh-picker"></div>`);
  back.appendChild(sheet);
  document.body.appendChild(back);
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });

  let tierFilter = null;
  let query = '';
  const tierMax = tierOf(c.level);
  const canCast = hasSpellcast(c, ctx.subclasses);
  sheet.innerHTML = `
    <h3>Ajouter une arme (${ctx.weapons.length})</h3>
    <div class="ms-meta">Palier ${tierMax} maximum · ${canCast ? 'armes magiques autorisées (Incantation)' : 'armes magiques indisponibles (aucun trait d’Incantation)'}</div>
    <div class="search-bar">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
      <input type="text" id="wp-q" placeholder="Rechercher (nom, trait, feature…)" autocomplete="off">
    </div>
    <div class="filter-row" id="wp-tiers" style="margin:.45rem 0">
      <button class="filter-chip active" data-wtier="">Tous</button>
      ${[1, 2, 3, 4].map(n => `<button class="filter-chip" data-wtier="${n}" ${n > tierMax ? 'disabled style="opacity:.4;cursor:not-allowed" title="Palier supérieur à votre niveau"' : ''}>Palier ${n}</button>`).join('')}
    </div>
    <div id="wp-list" class="wp-list"></div>
    <div style="margin-top:.8rem;display:flex;gap:.5rem;justify-content:flex-end">
      <button class="btn ghost" id="wp-cancel">${t('cancel')}</button>
      <button class="btn" id="wp-custom">${t('sheetCustomWeapon')}</button>
    </div>`;

  const draw = () => {
    const q = query.toLowerCase();
    const hits = ctx.weapons
      .filter(w => w.tier <= tierMax)
      .filter(w => canCast || w.dmgType !== 'mag')
      .filter(w => (!tierFilter || w.tier === tierFilter))
      .filter(w => !q || (w.fr + ' ' + w.en + ' ' + (w.desc || '')).toLowerCase().includes(q))
      .sort((a, b) => a.tier - b.tier || a.fr.localeCompare(b.fr, 'fr'))
      .slice(0, 60);
    $('#wp-list', sheet).innerHTML = hits.map(w => `
      <button class="inv-sug" data-pickid="${w.id}">
        <span class="is-body">
          <span class="is-name">${esc(w.fr)} <span class="tag" style="margin-left:4px">P${w.tier}</span>${w.campaign ? ` <span class="tag">${esc(CAMPAIGN_LABELS[w.campaign] || w.campaign)}</span>` : ''}</span>
          <span class="is-sub">${T.traits[w.trait] || ''} · ${esc(L(w.range))} · ${w.dice}${fmtBonus(w.dmgBonus)} (${w.dmgType === 'mag' ? 'mag' : 'phy'}) · ${w.burden === 'twoHanded' ? '2 mains' : '1 main'}${w.secondary ? ' · Sec.' : ''}</span>
          ${w.desc ? `<span class="is-sub" style="color:var(--text-faint);margin-top:2px">${esc(w.desc)}</span>` : ''}
        </span>
        <span class="is-add">＋</span>
      </button>`).join('') || '<div class="dh-help">' + t('sheetNoWeapon') + '</div>';
    $$('[data-pickid]', sheet).forEach(b => b.addEventListener('click', () => {
      const w = ctx.weapons.find(x => x.id === b.dataset.pickid);
      c.weapons.push({
        uid: uid(), compendiumId: w.id, name: w.fr, trait: w.trait, range: w.range,
        dice: w.dice, dmgBonus: w.dmgBonus || 0, dmgType: w.dmgType, feature: w.desc || '',
        ...(w.modifiers ? { modifiers: w.modifiers } : {}),
        hands: w.burden === 'twoHanded' ? 'two' : 'one',
        state: 'active', primary: !c.weapons.some(x => x.primary), secondary: false,
      });
      saveChar(c);
      back.remove();
      toast(`« ${w.fr} » ajoutée.`);
      onDone();
    }));
  };
  draw();
  $$('[data-wtier]', sheet).forEach(b => b.addEventListener('click', () => {
    $$('[data-wtier]', sheet).forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    tierFilter = b.dataset.wtier ? +b.dataset.wtier : null;
    draw();
  }));
  $('#wp-q', sheet).addEventListener('input', (e) => { query = e.target.value.trim(); draw(); });
  $('#wp-cancel', sheet).addEventListener('click', () => back.remove());
  $('#wp-custom', sheet).addEventListener('click', () => {
    c.weapons.push({
      uid: uid(), compendiumId: null, name: '', trait: 'strength', range: 'Mêlée',
      dice: 'd6', dmgBonus: 0, dmgType: 'phy', feature: '', hands: 'one',
      state: 'active', primary: !c.weapons.some(x => x.primary), secondary: false,
    });
    saveChar(c);
    back.remove();
    onDone();
  });
}

/* ================= SÉLECTEUR D'ARMURE (comme les armes) ================= */
function armorPicker(c, ctx, onDone) {
  const back = el(`<div class="modal-back" role="dialog" aria-modal="true"></div>`);
  const sheet = el(`<div class="modal-sheet dh-picker"></div>`);
  back.appendChild(sheet);
  document.body.appendChild(back);
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });

  let tierFilter = null;
  let query = '';
  const tierMax = tierOf(c.level);
  sheet.innerHTML = `
    <h3>Choisir une armure (${ctx.armors.length})</h3>
    <div class="ms-meta">Palier ${tierMax} maximum (votre niveau)</div>
    <div class="search-bar">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
      <input type="text" id="ap-q" placeholder="Rechercher (nom, feature…)" autocomplete="off">
    </div>
    <div class="filter-row" id="ap-tiers" style="margin:.45rem 0">
      <button class="filter-chip active" data-atier="">Tous</button>
      ${[1, 2, 3, 4].map(n => `<button class="filter-chip" data-atier="${n}" ${n > tierMax ? 'disabled style="opacity:.4;cursor:not-allowed" title="Palier supérieur à votre niveau"' : ''}>Palier ${n}</button>`).join('')}
    </div>
    <div id="ap-list" class="wp-list"></div>
    <div style="margin-top:.8rem;display:flex;gap:.5rem;justify-content:flex-end">
      <button class="btn ghost" id="ap-cancel">${t('cancel')}</button>
      <button class="btn" id="ap-custom">${t('sheetCustomArmor')}</button>
    </div>`;

  const draw = () => {
    const q = query.toLowerCase();
    const hits = ctx.armors
      .filter(a => a.tier <= tierMax)
      .filter(a => (!tierFilter || a.tier === tierFilter))
      .filter(a => !q || (a.fr + ' ' + (a.en || '') + ' ' + (a.desc || '')).toLowerCase().includes(q))
      .sort((a, b) => a.tier - b.tier || a.fr.localeCompare(b.fr, 'fr'))
      .slice(0, 60);
    $('#ap-list', sheet).innerHTML = hits.map(a => `
      <button class="inv-sug" data-apick="${a.id}">
        <span class="is-body">
          <span class="is-name">${esc(a.fr)} <span class="tag" style="margin-left:4px">P${a.tier}</span>${a.campaign ? ` <span class="tag">${esc(CAMPAIGN_LABELS[a.campaign] || a.campaign)}</span>` : ''}</span>
          <span class="is-sub">Valeur ${a.armorScore} · Seuils ${a.major}/${a.severe}${a.heavy ? ' · Lourd' : ''}</span>
          ${a.desc ? `<span class="is-sub" style="color:var(--text-faint);margin-top:2px">${esc(a.desc)}</span>` : ''}
        </span>
        <span class="is-add">＋</span>
      </button>`).join('') || '<div class="dh-help">' + t('sheetNoArmor') + '</div>';
    $$('[data-apick]', sheet).forEach(b => b.addEventListener('click', () => {
      const a = ctx.armors.find(x => x.id === b.dataset.apick);
      if (!a) return;
      c.armorCard = {
        compendiumId: a.id, name: a.fr,
        baseScore: a.armorScore, baseMajor: a.major, baseSevere: a.severe,
        feature: a.desc || '',
        ...(a.modifiers ? { modifiers: a.modifiers } : {}),
      };
      c.armorId = a.id; /* cohérence avec les anciens champs */
      saveChar(c);
      back.remove();
      toast(`« ${a.fr} » équipée — Score ${a.armorScore}, seuils ${a.major}/${a.severe}.`);
      if (checkHandOverflowAfterEquip(c, ctx, onDone)) return;
      onDone();
    }));
  };
  draw();
  $$('[data-atier]', sheet).forEach(b => b.addEventListener('click', () => {
    $$('[data-atier]', sheet).forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    tierFilter = b.dataset.atier ? +b.dataset.atier : null;
    draw();
  }));
  $('#ap-q', sheet).addEventListener('input', (e) => { query = e.target.value.trim(); draw(); });
  $('#ap-cancel', sheet).addEventListener('click', () => back.remove());
  $('#ap-custom', sheet).addEventListener('click', () => {
    /* armure vierge : l'utilisateur remplit les champs manuellement */
    c.armorCard = { compendiumId: null, name: '', baseScore: 0, baseMajor: 0, baseSevere: 0, feature: '' };
    c.armorId = null;
    saveChar(c);
    back.remove();
    toast('Armure personnalisée — remplissez les champs.');
    onDone();
  });
}

/* ================= CATALOGUE D'INVENTAIRE COMPLET ================= */
function openInventoryCatalog(c, ctx, onDone) {
  const back = el(`<div class="modal-back" role="dialog" aria-modal="true"></div>`);
  const sheet = el(`<div class="modal-sheet dh-picker"></div>`);
  back.appendChild(sheet);
  document.body.appendChild(back);
  let changed = false;
  const finish = () => {
    back.remove();
    if (changed) onDone();
  };
  back.addEventListener('click', (e) => { if (e.target === back) finish(); });

  let cat = 'all';
  let query = '';
  const allEntries = [
    ...ctx.generalItems.map(g => ({
      kind: 'item', itemType: g.type, id: g.id, fr: g.fr, en: g.en || '',
      icon: uiIcon(g.type === 'consumable' ? 'potion' : 'loot'),
      sub: `${g.type === 'consumable' ? 'Consommable' : 'Butin'}${g.rarity ? ' · ' + g.rarity : ''}${g.campaign ? ' · ' + (CAMPAIGN_LABELS[g.campaign] || g.campaign) : ''}`,
      desc: g.descFr || g.descEn || '',
    })),
    ...ctx.weapons.map(w => ({
      kind: 'weapon', itemType: 'weapon', id: w.id, fr: w.fr, en: w.en || '',
      icon: uiIcon('crossedSwords'),
      sub: `Arme P${w.tier} · ${T.traits[w.trait] || ''} · ${L(w.range)} · ${w.dice}${fmtBonus(w.dmgBonus)} · ${w.burden === 'twoHanded' ? '2 mains' : '1 main'}${w.campaign ? ' · ' + (CAMPAIGN_LABELS[w.campaign] || w.campaign) : ''}`,
      desc: w.desc || '',
    })),
    ...ctx.armors.map(a => ({
      kind: 'armor', itemType: 'armor', id: a.id, fr: a.fr, en: a.en || '',
      icon: uiIcon('shield'),
      sub: `Armure P${a.tier} · Score ${a.armorScore} · Seuils ${a.major}/${a.severe}${a.heavy ? ' · Lourd' : ''}${a.campaign ? ' · ' + (CAMPAIGN_LABELS[a.campaign] || a.campaign) : ''}`,
      desc: a.desc || '',
    })),
  ].sort((a, b) => a.fr.localeCompare(b.fr, 'fr'));

  sheet.innerHTML = `
    <h3>Catalogue complet (${allEntries.length})</h3>
    <div class="search-bar">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
      <input type="text" id="cat-q" placeholder="Filtrer par nom ou effet…" autocomplete="off">
    </div>
    <div class="filter-row" id="cat-tabs" style="margin:.45rem 0">
      <button class="filter-chip active" data-cat="all">Tous</button>
      <button class="filter-chip" data-cat="loot">${uiIcon('loot')} Butin</button>
      <button class="filter-chip" data-cat="consumable">${uiIcon('potion')} ${t('sheetConsumables')}</button>
      <button class="filter-chip" data-cat="weapon">${uiIcon('crossedSwords')} Armes</button>
      <button class="filter-chip" data-cat="armor">${uiIcon('shield')} Armures</button>
    </div>
    <div id="cat-count" class="page-sub" style="margin:0 0 .4rem;font-size:.75rem"></div>
    <div id="cat-list" class="wp-list"></div>
    <div class="modal-close-row"><button class="btn ghost small" id="cat-close">${t('close')}</button></div>`;

  const draw = () => {
    const q = query.toLowerCase();
    const list = allEntries.filter(e => {
      if (cat === 'loot' && !(e.kind === 'item' && e.itemType === 'loot')) return false;
      if (cat === 'consumable' && !(e.kind === 'item' && e.itemType === 'consumable')) return false;
      if (cat === 'weapon' && e.kind !== 'weapon') return false;
      if (cat === 'armor' && e.kind !== 'armor') return false;
      if (!q) return true;
      return (e.fr + ' ' + e.en + ' ' + e.desc + ' ' + e.sub).toLowerCase().includes(q);
    });
    const shown = list.slice(0, 80);
    $('#cat-count', sheet).textContent = `${list.length} résultat(s)${list.length > shown.length ? ` — ${shown.length} affichés (affinez la recherche)` : ''}`;
    $('#cat-list', sheet).innerHTML = shown.map(e => `
      <button class="inv-sug" data-cat-add="${e.id}">
        <span class="is-type">${e.icon}</span>
        <span class="is-body">
          <span class="is-name">${esc(e.fr)}</span>
          <span class="is-sub">${esc(e.sub)}</span>
          ${e.desc ? `<span class="is-sub" style="color:var(--text-faint);margin-top:2px">${esc(e.desc)}</span>` : ''}
        </span>
        <span class="is-add">＋</span>
      </button>`).join('') || '<div class="dh-help">' + t('sheetNoResult') + '</div>';

    $$('[data-cat-add]', sheet).forEach(b => b.addEventListener('click', () => {
      const entry = allEntries.find(x => x.id === b.dataset.catAdd);
      if (!entry) return;
      const ex = c.inventory.find(x => x.itemId === entry.id);
      if (ex) ex.qty = (ex.qty ?? 1) + 1;
      else c.inventory.push({
        name: entry.fr, qty: 1, desc: entry.desc, itemId: entry.id,
        ...(entry.kind === 'item' ? { type: entry.itemType } : {}),
      });
      saveChar(c);
      changed = true;
      toast(`« ${entry.fr} » ajouté à l'inventaire.`);
    }));
  };

  draw();
  $$('[data-cat]', sheet).forEach(b => b.addEventListener('click', () => {
    $$('[data-cat]', sheet).forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    cat = b.dataset.cat;
    draw();
  }));
  $('#cat-q', sheet).addEventListener('input', (e) => { query = e.target.value.trim(); draw(); });
  $('#cat-close', sheet).addEventListener('click', finish);
}

/* ================= ONGLETS « PLUS » (contenus existants) ================= */
async function tabCards(body, c, ctx) {
  const { cards, domains, armors, weapons, equipMods, main, params } = ctx;
  const maxHand = calcMaxLoadout(c, { armors, weapons, equipMods });
  const inHand = c.domainCards.filter(x => x.inHand && !isPermanentVaultCard(x.cardId));
  const inVault = c.domainCards.filter(x => !x.inHand || isPermanentVaultCard(x.cardId));
  body.innerHTML = `
    <div class="panel">
      <div class="p-head"><span class="rb-lbl">${t('sheetDomainCards')}</span>
        <span class="tag">${inHand.length}/${maxHand} en main · ${c.domainCards.length} au total</span></div>
      <div id="cards-list"></div>
    </div>
    <div class="panel" style="margin-top:.9rem">
      <div class="p-head"><span class="rb-lbl">${t('sheetVaultBtn')}</span>
        <span class="tag">${inVault.length} rangée(s)</span></div>
      <div class="rl-sub" style="padding:.15rem 0 .4rem">${esc(t('sheetVaultHintDyn', { max: maxHand }))}</div>
      <div id="vault-list"></div>
    </div>`;
  const cardsList = $('#cards-list', body);
  const vaultList = $('#vault-list', body);

  const cardHTML = (card, dc, inVaultList) => {
    const dom = domains[card.domain];
    const cost = featParse(card.desc);
    const useKey = `${cost.perLong ? 'long' : 'short'}:card:${dc.cardId}`;
    const isUsed = !!c.cardUses?.[useKey];
    const tok = c.cardTokens?.[dc.cardId] || 0;
    const permVault = isPermanentVaultCard(dc.cardId);
    const actions = [];
    if (inVaultList) {
      if (permVault) {
        actions.push(`<span class="tag" title="${esc(t('sheetVitalityNoRecall'))}">${t('sheetPermanentVault')}</span>`);
      } else {
        /* caveau : remise en main au prix de rappel (↻ X Espoirs) */
        const recallCost = card.recall ? t(card.recall > 1 ? 'sheetHopeMany' : 'sheetHopeOne', { n: card.recall }) : t('sheetFree');
        actions.push(`<button class="btn ghost small" data-return-card="${esc(dc.cardId)}">${esc(t('sheetReturnToHand', { cost: recallCost }))}</button>`);
      }
    } else {
      if (cost.hope) actions.push(`<button class="btn ghost small" data-fx-hope="${cost.hope}">${esc(t('sheetActivate', { cost: t(cost.hope > 1 ? 'sheetHopeMany' : 'sheetHopeOne', { n: cost.hope }) }))}</button>`);
      if (cost.stress) actions.push(`<button class="btn ghost small" data-fx-stress="${cost.stress}">${esc(t('sheetMarkStress', { n: cost.stress }))}</button>`);
      if (cost.dice) actions.push(`<button class="btn ghost small" data-fx-dice="${esc(cost.dice)}" data-fx-name="${esc(card.fr)}" title="Lancer ${esc(cost.dice)}">${uiIcon('dice')} ${esc(cost.dice)}</button>`);
      actions.push(`<button class="btn ghost small" data-toggle-hand="${esc(dc.cardId)}">${t('sheetToVault')}</button>`);
    }
    if (!permVault) {
      actions.push(`<button class="btn ghost small" data-remove-card="${esc(dc.cardId)}">Retirer</button>`);
    }
    const metaCtrls = `<span class="dc-meta-ctrls">
      ${cost.perRest ? `<button class="dc-use-btn ${isUsed ? 'used' : ''}" data-use-key="${esc(useKey)}">${cost.perLong ? '1×/long repos' : '1×/repos'}</button>` : ''}
      <span class="dc-tok" title="Jetons sur la carte"><button data-tok="${esc(dc.cardId)}:-1">−</button><span>${esc(tok)} jtn</span><button data-tok="${esc(dc.cardId)}:1">+</button></span>
    </span>`;
    return `<div class="dcard ${dc.inHand && !permVault ? '' : 'inactive'}">
      <div class="dc-head">
        <span class="dc-lvl">${card.level}</span>
        <span class="dc-name">${esc(card.fr)}</span>
        <span class="dc-domain">${domainIcon(card.domain)}${esc(dom.fr)}</span>
        <span class="dc-type">${T.cardType[card.type]}</span>
        <span class="dc-recall">⟲ ${card.recall}</span>
        ${metaCtrls}
      </div>
      <div class="dc-desc">${esc(card.desc)}</div>
      <div class="dc-actions">${actions.join('')}</div>
    </div>`;
  };

  for (const dc of inHand) {
    const card = cards.find(x => x.id === dc.cardId);
    if (card) cardsList.appendChild(el(cardHTML(card, dc, false)));
  }
  if (!inHand.length) cardsList.innerHTML = '<div class="empty"><div class="e-title">' + t('sheetHandEmpty') + '</div><div class="e-sub">' + t('sheetAddCardEmpty') + '</div></div>';

  for (const dc of inVault) {
    const card = cards.find(x => x.id === dc.cardId);
    if (card) vaultList.appendChild(el(cardHTML(card, dc, true)));
  }
  if (!inVault.length) vaultList.innerHTML = '<div class="rl-sub" style="padding:.3rem 0">' + t('sheetVaultEmpty') + '</div>';

  const update = () => { saveChar(c); render(main, params); };
  $$('[data-use-key]', body).forEach(b => b.addEventListener('click', () => {
    c.cardUses = c.cardUses || {};
    const k = b.dataset.useKey;
    c.cardUses[k] = !c.cardUses[k];
    update();
  }));
  $$('[data-tok]', body).forEach(b => b.addEventListener('click', () => {
    const [k, d] = b.dataset.tok.split(':');
    c.cardTokens = c.cardTokens || {};
    c.cardTokens[k] = Math.max(0, Math.min(20, (c.cardTokens[k] || 0) + (+d)));
    update();
  }));
  /* prendre en main : si limite dynamique (5 ou 4 avec Harmonisée) atteinte, choisir laquelle ranger */
  const takeInHand = (dc) => {
    if (isPermanentVaultCard(dc.cardId)) { toast(t('sheetVitalityNoRecall')); return; }
    if (inHand.length >= maxHand) { chooseCardToVault(c, dc, cards, update, maxHand); return; }
    dc.inHand = true; update();
  };
  $$('[data-toggle-hand]', body).forEach(b => b.addEventListener('click', () => {
    const dc = c.domainCards.find(x => x.cardId === b.dataset.toggleHand);
    if (!dc) return;
    if (dc.inHand) { dc.inHand = false; update(); }
    else takeInHand(dc);
  }));
  /* caveau → remettre en main : paie le prix de rappel en Espoir, limite dynamique stricte */
  $$('[data-return-card]', body).forEach(b => b.addEventListener('click', () => {
    const card = cards.find(x => x.id === b.dataset.returnCard);
    const dc = c.domainCards.find(x => x.cardId === b.dataset.returnCard);
    if (!card || !dc) return;
    if (isPermanentVaultCard(dc.cardId)) { toast(t('sheetVitalityNoRecall')); return; }
    const price = card.recall || 0;
    if (c.hope.current < price) {
      toast(price ? `Espoir insuffisant ! Rappel = ${price} Espoir${price > 1 ? 's' : ''} (${c.hope.current} disponible${c.hope.current > 1 ? 's' : ''})` : 'Espoir insuffisant !');
      return;
    }
    const completeRecall = () => {
      const effHopeMax = Math.max(0, 6 + (calcCompanionStats(c)?.hopeBonus || 0) - (c.scars || 0));
      c.hope.current -= price;
      dc.inHand = true;
      if (price) toast(`↻ Rappel : ${price === 1 ? '1 Espoir dépensé' : `${price} Espoirs dépensés`} — « ${card.fr} » revient en main (${c.hope.current}/${effHopeMax} restants)`);
      else toast(`↻ « ${card.fr} » revient en main (gratuit)`);
      update();
    };
    if (inHand.length >= maxHand) { chooseCardToVault(c, dc, cards, completeRecall, maxHand); return; }
    completeRecall();
  }));
  $$('[data-remove-card]', body).forEach(b => b.addEventListener('click', () => {
    if (isPermanentVaultCard(b.dataset.removeCard)) { toast(t('sheetVitalityNoRecall')); return; }
    c.domainCards = c.domainCards.filter(x => x.cardId !== b.dataset.removeCard);
    update();
  }));
  /* ---- boutons d'activation rapide sur les cartes en main (v19) ---- */
  $$('[data-fx-hope]', body).forEach(b => b.addEventListener('click', () => {
    const n = +b.dataset.fxHope;
    const effHopeMax = Math.max(0, 6 + (calcCompanionStats(c)?.hopeBonus || 0) - (c.scars || 0));
    if (c.hope.current < n) { toast(`Espoir insuffisant ! (${c.hope.current}/${n} requis)`); return; }
    c.hope.current -= n;
    toast(`✦ ${n === 1 ? '1 Espoir dépensé' : `${n} Espoirs dépensés`} — ${c.hope.current}/${effHopeMax} restants`);
    update();
  }));
  $$('[data-fx-stress]', body).forEach(b => b.addEventListener('click', () => {
    const n = +b.dataset.fxStress;
    if (c.stress.current + n > c.stress.max) { toast(`Stress insuffisant ! (${c.stress.current}/${c.stress.max})`); return; }
    c.stress.current += n;
    toast(`${n === 1 ? '1 Stress marqué' : `${n} Stress marqués`} — ${c.stress.current}/${c.stress.max}`);
    update();
  }));
  $$('[data-fx-dice]', body).forEach(b => b.addEventListener('click', () => {
    const name = b.dataset.fxName || 'Carte';
    rollDice(b.dataset.fxDice, { label: name });
  }));
}

/* ============ onglet APTITUDES (refonte v19 + SRD 2.0) ============ */
function featCostBadges(cost) {
  const b = [];
  if (cost.hope) b.push(`<span class="fbadge cost">${cost.hope === 1 ? '1 Espoir' : `${cost.hope} Espoirs`}</span>`);
  if (cost.stress) b.push(`<span class="fbadge cost">${cost.stress === 1 ? '1 Stress' : `${cost.stress} Stress`}</span>`);
  if (cost.perRest) b.push(`<span class="fbadge use">${cost.perLong ? '1× / long repos' : '1× / repos'}</span>`);
  return b.join('');
}
function featureCardHTML(f, source, rank, c) {
  const cost = featParse(f.desc);
  const fname = f.name || f.fr || f.en || 'Aptitude';
  const featId = `feat:${source}:${fname}`;
  const useKey = `${cost.perLong ? 'long' : 'short'}:${featId}`;
  const isUsed = !!c?.cardUses?.[useKey];
  const actions = [];
  if (cost.hope) actions.push(`<button class="btn ghost small" data-fx-hope="${cost.hope}">Activer (${cost.hope === 1 ? '1 Espoir' : `${cost.hope} Espoirs`})</button>`);
  if (cost.stress) actions.push(`<button class="btn ghost small" data-fx-stress="${cost.stress}">Marquer ${cost.stress === 1 ? '1 Stress' : `${cost.stress} Stress`}</button>`);
  if (cost.dice) actions.push(`<button class="btn ghost small" data-fx-dice="${cost.dice}" title="Lancer ${cost.dice}">${uiIcon('dice')} ${cost.dice}</button>`);
  const useBtn = cost.perRest
    ? `<button class="dc-use-btn ${isUsed ? 'used' : ''}" data-use-key="${esc(useKey)}">${cost.perLong ? '1×/long repos' : '1×/repos'}</button>`
    : '';
  return `<div class="dcard fcard">
    <div class="dc-head">
      <span class="dc-name">${esc(fname)}${rank ? ` <span class="fbadge rank">${rank}</span>` : ''}</span>
      <span class="fbadge src">${esc(source)}</span>
      ${featCostBadges(cost)}
      ${useBtn}
    </div>
    <div class="dc-desc">${esc(f.desc)}</div>
    ${actions.length ? `<div class="dc-actions">${actions.join('')}</div>` : ''}
  </div>`;
}
function featureSection(title, count, html) {
  return `<div class="panel">
    <div class="p-head"><span class="rb-lbl">${title}</span><span class="tag">${count}</span></div>
    ${html || '<div class="rl-sub" style="padding:.4rem 0">' + t('sheetNoAbility') + '</div>'}
  </div>`;
}

function tabFeatures(body, c, ctx) {
  const { cl, sub, classes = [], subclasses = [], transformations = [], beastforms = [], compStats = null } = ctx;
  const hopeName = typeof c.hopeAbility === 'string' ? c.hopeAbility : c.hopeAbility?.name;
  const hopeDesc = (typeof c.hopeAbility === 'object' ? c.hopeAbility?.desc : '') || cl?.hopeDesc || '';
  const hopeFeat = hopeName ? [{ name: `✦ ${hopeName}`, desc: hopeDesc }] : [];
  const classFeats = cl?.features || [];
  const sec1 = [...hopeFeat, ...classFeats];
  const acquiredSubcards = Math.max(1, Math.min(3, c.subcardCount || 1));
  const rankLabels = [t('sheetFoundation'), t('sheetSpecialization'), t('sheetMastery')];
  const subFeats = unlockedSubclassFeatures(sub, acquiredSubcards).map(f => ({
    ...f,
    __rank: rankLabels[f.rankIndex] || t('sheetMastery'),
  }));
  const ancFeats = c.ancestry?.abilities || [];
  const comFeat = c.community?.ability ? [c.community.ability] : [];

  /* Multiclassage : aptitude de classe secondaire + carte de Fondation de sous-classe */
  const mcCl = (c.multiclassed && c.multiclassClassId) ? classes.find(x => x.id === c.multiclassClassId) : null;
  const mcSubId = c.multiclassSubclassId || c.multiclassSubId;
  const mcSub = (c.multiclassed && mcSubId) ? subclasses.find(x => x.id === mcSubId) : null;
  const mcSubFeats = mcSub ? unlockedSubclassFeatures(mcSub, 1) : [];
  const mcCount = (mcCl?.features?.length || 0) + mcSubFeats.length;
  const mcSection = mcCl
    ? featureSection(`Multiclassage — ${esc(mcCl.fr)}${mcSub ? ` · ${esc(mcSub.fr)}` : ''}`, mcCount,
        (mcCl.features || []).map(f => featureCardHTML(f, 'Multiclassage', null, c)).join('')
        + mcSubFeats.map(f => featureCardHTML(f, mcSub.fr, t('sheetFoundation'), c)).join(''))
    : '';

  /* Transformation */
  const trRaw = (c.transformation || '').trim().toLowerCase();
  const trDef = (c.transformationId ? transformations.find(tr => tr.id === c.transformationId) : null)
    || (trRaw ? transformations.find(tr => tr.fr.toLowerCase() === trRaw || tr.en.toLowerCase() === trRaw || tr.id.toLowerCase() === trRaw) : null);
  const trSection = trDef
    ? featureSection(`Transformation — ${esc(trDef.fr)}`, trDef.features.length,
        trDef.features.map(f => featureCardHTML(f, 'Transformation', null, c)).join(''))
    : '';

  /* Forme bestiale (Druide ou personnage transformé) */
  const isDruid = c.classId === DRUID_CLASS_ID || c.multiclassClassId === DRUID_CLASS_ID || !!c.beastform;
  const maxTier = tierOf(c.level);
  const availBf = beastforms.filter(b => b.tier <= maxTier);
  const bfMeta = c.beastform?.id ? beastforms.find(b => b.id === c.beastform.id) : null;
  const activeBf = resolveBeastform(bfMeta, c.beastform, beastforms, c.traits);
  const pickedMeta = bfMeta || null;
  const isVarPicked = pickedMeta?.trait === 'variable';
  const isHybridPicked = !!pickedMeta?.hybrid;
  const baseCandidates = (maxBaseTier) => beastforms.filter(b => b.tier <= maxBaseTier && !b.evolved && !b.hybrid && b.trait !== 'variable');
  const bfOptLabel = (b) => b.trait === 'variable'
    ? `P${b.tier} · ${esc(b.fr)} (+${b.traitBonus} Trait, Éva +${b.evasionBonus}, Dégâts +${b.dmgBonus})`
    : `P${b.tier} · ${esc(b.fr)} (${T.traits[b.trait] || b.trait} +${b.traitBonus}, Éva +${b.evasionBonus})`;

  let hybridState = (() => {
    if (!isHybridPicked) return { baseIds: [], trait: 'strength', advs: [], featKeys: [] };
    const maxB = pickedMeta.tier >= 4 ? 3 : 2;
    const capT = pickedMeta.tier >= 4 ? 3 : 2;
    const baseIds = (c.beastform?.baseIds || []).slice(0, maxB);
    const bases = baseIds.map(id => baseCandidates(capT).find(b => b.id === id)).filter(Boolean);
    const poolFeats = bases.flatMap(b => (b.features || []).map((f, idx) => ({ key: `${b.id}:${idx}`, ...f })));
    const savedNames = new Set((c.beastform?.features || []).map(f => f.name));
    const featKeys = poolFeats.filter(f => savedNames.has(f.name)).map(f => f.key);
    return {
      baseIds,
      trait: c.beastform?.trait || 'strength',
      advs: [...(c.beastform?.advantages || [])],
      featKeys,
    };
  })();

  const hybridHTML = (bf) => {
    if (!bf?.hybrid) return '';
    const maxBases = bf.tier >= 4 ? 3 : 2;
    const capTier = bf.tier >= 4 ? 3 : 2;
    const maxAdv = bf.tier >= 4 ? 5 : 4;
    const maxFeats = bf.tier >= 4 ? 3 : 2;
    const candidates = baseCandidates(capTier);
    const validBaseIds = hybridState.baseIds.filter(id => candidates.some(b => b.id === id)).slice(0, maxBases);
    hybridState.baseIds = validBaseIds;
    const selectedBases = validBaseIds.map(id => candidates.find(b => b.id === id)).filter(Boolean);
    const allowedTraits = [...new Set(selectedBases.map(b => b.trait).filter(tr => tr && tr !== 'variable'))];
    if (!allowedTraits.includes(hybridState.trait)) hybridState.trait = allowedTraits[0] || '';
    const advPool = [...new Set(selectedBases.flatMap(b => b.advantages || []))];
    hybridState.advs = hybridState.advs.filter(a => advPool.includes(a)).slice(0, maxAdv);
    if (!hybridState.advs.length && advPool.length) hybridState.advs = advPool.slice(0, maxAdv);
    const featPool = selectedBases.flatMap(b => (b.features || []).map((f, idx) => ({ key: `${b.id}:${idx}`, baseName: b.fr, ...f })));
    hybridState.featKeys = hybridState.featKeys.filter(k => featPool.some(f => f.key === k)).slice(0, maxFeats);
    if (!hybridState.featKeys.length && featPool.length) hybridState.featKeys = featPool.slice(0, maxFeats).map(f => f.key);
    return `
      <div style="margin-top:.55rem;padding:.55rem;border:1px solid var(--border);border-radius:8px;background:var(--panel-3)">
        <div style="font-size:.78rem;font-weight:700;margin-bottom:.35rem">${esc(t('sheetHybridBases', { n: validBaseIds.length, max: maxBases }))} (Paliers 1–${capTier})</div>
        <div style="display:flex;flex-wrap:wrap;gap:.3rem;margin-bottom:.5rem">
          ${candidates.map(b => {
            const checked = validBaseIds.includes(b.id);
            const dis = !checked && validBaseIds.length >= maxBases;
            return `<label class="filter-chip ${checked ? 'active' : ''}" style="cursor:pointer;${dis ? 'opacity:.45' : ''}"><input type="checkbox" data-bf-hbase="${b.id}" ${checked ? 'checked' : ''} ${dis ? 'disabled' : ''} style="margin-right:4px">P${b.tier} ${esc(b.fr)}</label>`;
          }).join('')}
        </div>
        ${selectedBases.length ? `
        <div style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin-bottom:.45rem">
          <span style="font-size:.78rem;font-weight:700">${t('sheetHybridTrait')} :</span>
          <select id="bf-htrait" style="background:var(--panel);border:1px solid var(--border);border-radius:6px;color:var(--text);padding:.25rem .45rem;font-size:.78rem">
            ${allowedTraits.map(tr => `<option value="${tr}" ${hybridState.trait === tr ? 'selected' : ''}>${T.traits[tr] || tr}</option>`).join('')}
          </select>
        </div>
        <div style="font-size:.76rem;font-weight:700;margin-bottom:.25rem">${esc(t('sheetHybridAdvs', { n: hybridState.advs.length, max: maxAdv }))}</div>
        <div style="display:flex;flex-wrap:wrap;gap:.3rem;margin-bottom:.45rem">
          ${advPool.map(a => {
            const on = hybridState.advs.includes(a);
            const dis = !on && hybridState.advs.length >= maxAdv;
            return `<label class="filter-chip ${on ? 'active' : ''}" style="cursor:pointer;${dis ? 'opacity:.45' : ''}"><input type="checkbox" data-bf-hadv="${esc(a)}" ${on ? 'checked' : ''} ${dis ? 'disabled' : ''} style="margin-right:4px">${esc(a)}</label>`;
          }).join('')}
        </div>
        <div style="font-size:.76rem;font-weight:700;margin-bottom:.25rem">${esc(t('sheetHybridFeats', { n: hybridState.featKeys.length, max: maxFeats }))}</div>
        <div style="display:flex;flex-wrap:wrap;gap:.3rem">
          ${featPool.map(f => {
            const on = hybridState.featKeys.includes(f.key);
            const dis = !on && hybridState.featKeys.length >= maxFeats;
            return `<label class="filter-chip ${on ? 'active' : ''}" style="cursor:pointer;${dis ? 'opacity:.45' : ''}" title="${esc(f.desc)}"><input type="checkbox" data-bf-hfeat="${esc(f.key)}" ${on ? 'checked' : ''} ${dis ? 'disabled' : ''} style="margin-right:4px">${esc(f.name)} (${esc(f.baseName)})</label>`;
          }).join('')}
        </div>` : ''}
      </div>`;
  };

  const bfStressCost = pickedMeta?.hybrid ? (pickedMeta.tier >= 4 ? 3 : 2) : 1;
  const bfSection = isDruid ? `
    <div class="panel">
      <div class="p-head"><span class="rb-lbl">${t('sheetBeastformLbl')}</span><span class="tag">${activeBf ? `${getLang() === 'en' ? 'Active:' : 'Active :'} ${esc(activeBf.fr)}` : `${getLang() === 'en' ? 'Tier' : 'Palier'} ≤ ${maxTier}`}</span></div>
      ${activeBf ? `
        <div class="dh-bf-banner">
          <span><b>${esc(activeBf.fr)}</b> (${esc(activeBf.examples)}) — ${T.traits[activeBf.trait] || activeBf.trait} +${activeBf.traitBonus}, Évasion +${activeBf.evasionBonus}, Dégâts ${activeBf.dmgDice}${fmtBonus(activeBf.dmgBonus)} (${esc(L(activeBf.range))})${activeBf.advantages?.length ? ` · Avantages : ${esc(activeBf.advantages.join(', '))}` : ''}</span>
          <button class="btn ghost small" id="bf-exit">Quitter la forme</button>
        </div>
        ${(activeBf.features || []).map(f => featureCardHTML(f, t('sheetBeastformLbl'), null, c)).join('')}
      ` : '<div class="rl-sub" style="margin-bottom:.45rem">' + t('sheetBeastformHint') + '</div>'}
      <div style="display:flex;gap:.45rem;flex-wrap:wrap;margin-top:.55rem;align-items:center">
        <select id="bf-pick" style="flex:1 1 200px;min-width:0;max-width:100%;width:100%;background:var(--panel-3);border:1px solid var(--border);border-radius:8px;color:var(--text);padding:.4rem .5rem;font-size:.8rem">
          <option value="">${t('sheetPickBeastform')}</option>
          ${availBf.map(b => `<option value="${b.id}" ${c.beastform?.id === b.id ? 'selected' : ''}>${bfOptLabel(b)}</option>`).join('')}
        </select>
        <select id="bf-base" style="flex:1 1 200px;min-width:0;max-width:100%;width:100%;background:var(--panel-3);border:1px solid var(--border);border-radius:8px;color:var(--text);padding:.4rem .5rem;font-size:.8rem;display:${isVarPicked && !isHybridPicked ? '' : 'none'}">
          <option value="">${t('sheetBaseBeastform', { tier: pickedMeta?.tier >= 4 ? '1–2' : '1' })}</option>
          ${baseCandidates(pickedMeta?.tier >= 4 ? 2 : 1).map(b => `<option value="${b.id}" ${c.beastform?.baseId === b.id ? 'selected' : ''}>P${b.tier} · ${esc(b.fr)} (${T.traits[b.trait]} +${b.traitBonus}, ${b.dmgDice}${fmtBonus(b.dmgBonus)})</option>`).join('')}
        </select>
        <label class="dhr-hopespend" style="margin:0"><input type="checkbox" id="bf-stress" checked> <span id="bf-stress-lbl">−${bfStressCost} Stress</span></label>
        <button class="btn small" id="bf-activate">${t('sheetTransformBtn')}</button>
      </div>
      <div id="bf-hybrid-box">${isHybridPicked ? hybridHTML(pickedMeta) : ''}</div>
    </div>` : '';

  /* Compagnon animal (Rôdeur Maître des bêtes / Beastbound) */
  const cs = compStats || calcCompanionStats(c);
  const compUps = Array.isArray(c.companion?.upgrades) ? c.companion.upgrades : [];
  const compSection = c.companion && cs ? `
    <div class="panel">
      <div class="p-head"><span class="rb-lbl">${t('sheetCompanionBtn')}</span><span class="tag">${cs.diceCount}${cs.dice}${cs.dmgBonus ? `+${cs.dmgBonus}` : ''} · ${esc(L(cs.range))} · Éva ${cs.evasion} · Stress ${c.companion.stress?.current || 0}/${cs.stressMax}</span></div>
      <div class="dh-wgrid">
        <label class="dh-fl"><span>Nom</span><input data-comp="name" value="${esc(c.companion.name || '')}"></label>
        <label class="dh-fl"><span>${t('sheetSpecies')}</span><input data-comp="species" value="${esc(c.companion.species || '')}"></label>
        <label class="dh-fl"><span>${t('sheetEvasion')}</span><input type="number" data-comp="evasion" value="${c.companion.evasion || 10}" min="1" max="30"></label>
        <label class="dh-fl"><span>${t('sheetAttack')}</span><input data-comp="attackName" value="${esc(c.companion.attackName || '')}"></label>
        <label class="dh-fl"><span>${t('sheetDamageDie')}</span>
          <select data-comp="dice">${DICE.map(d => `<option ${c.companion.dice === d ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
        <label class="dh-fl"><span>${t('sheetRange')}</span><input data-comp="range" value="${esc(L(c.companion.range || 'Mêlée'))}"></label>
      </div>
      <div style="display:flex;align-items:center;gap:.45rem;margin:.6rem 0;flex-wrap:wrap">
        <span class="dh-g-lbl">${t('sheetCompanionStress')}</span>
        ${Array.from({ length: cs.stressMax }, (_, i) => `<button class="dh-box stress ${i < (c.companion.stress?.current || 0) ? 'on' : ''}" data-comp-st="${i}"></button>`).join('')}
        <button class="btn ghost small" id="comp-add-st">${t('sheetPlusSlot')}</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:.45rem">
        ${(c.companion.experiences || []).map((ex, i) => `
          <div class="dh-exprow" style="margin:0">
            <input class="dh-exp-name" data-comp-exp="${i}:name" value="${esc(ex.name || '')}" placeholder="Expérience compagnon">
            <input type="number" class="dh-ribbon" data-comp-exp="${i}:mod" value="${ex.mod ?? 2}" min="-9" max="9">
            ${cs.expBonus ? `<span class="tag" title="Bonus Perspicace">+${cs.expBonus}</span>` : ''}
          </div>`).join('')}
      </div>
      <div style="margin-top:.65rem;padding-top:.55rem;border-top:1px solid var(--border)">
        <div style="font-size:.78rem;font-weight:700;margin-bottom:.35rem">${t('sheetCompanionUpgrades')} (${compUps.length})</div>
        <div style="display:flex;flex-wrap:wrap;gap:.3rem">
          ${COMPANION_UPGRADES.map(u => {
            const cnt = compUps.filter(x => x === u.id).length;
            const lbl = getLang() === 'en' ? u.en : u.fr;
            const dsc = getLang() === 'en' ? u.descEn : u.descFr;
            return `<span class="filter-chip ${cnt ? 'active' : ''}" style="display:inline-flex;align-items:center;gap:4px" title="${esc(dsc)}">
              <button type="button" data-comp-up-add="${u.id}" style="background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:0">${esc(lbl)}${cnt > 1 ? ` ×${cnt}` : ''}</button>
              ${cnt > 0 ? `<button type="button" data-comp-up-rem="${u.id}" style="background:none;border:0;color:inherit;font-weight:800;cursor:pointer;padding:0 2px" aria-label="${t('delete')}">×</button>` : ''}
            </span>`;
          }).join('')}
        </div>
      </div>
    </div>` : '';

  body.innerHTML =
    featureSection(`Classe & Espoir${cl ? ` — ${esc(cl.fr)}` : ''}`, sec1.length,
      sec1.map(f => featureCardHTML(f, 'Classe', null, c)).join('')) +
    featureSection(`Sous-classe${sub ? ` — ${esc(sub.fr)}` : ''}`, subFeats.length,
      subFeats.map(f => featureCardHTML(f, t('sheetSubclass'), f.__rank, c)).join('')) +
    mcSection +
    trSection +
    bfSection +
    compSection +
    featureSection(`Ascendance${c.ancestry?.fr ? ` — ${esc(c.ancestry.fr)}` : ''}`, ancFeats.length,
      ancFeats.map(f => featureCardHTML(f, 'Ascendance', null, c)).join('')) +
    featureSection(`Communauté${c.community?.fr ? ` — ${esc(c.community.fr)}` : ''}`, comFeat.length,
      comFeat.map(f => featureCardHTML(f, 'Communauté', null, c)).join(''));

  /* cooldown 1x/repos sur aptitudes */
  $$('[data-use-key]', body).forEach(b => b.addEventListener('click', () => {
    c.cardUses = c.cardUses || {};
    const k = b.dataset.useKey;
    c.cardUses[k] = !c.cardUses[k];
    saveChar(c);
    render(ctx.main, ctx.params);
  }));

  /* Forme bestiale actions */
  const bindHybridBox = (bf) => {
    const hBox = $('#bf-hybrid-box', body);
    if (!hBox) return;
    hBox.innerHTML = bf?.hybrid ? hybridHTML(bf) : '';
    if (!bf?.hybrid) return;
    $$('[data-bf-hbase]', hBox).forEach(cb => cb.addEventListener('change', () => {
      const bid = cb.dataset.bfHbase;
      if (cb.checked) {
        if (!hybridState.baseIds.includes(bid)) hybridState.baseIds.push(bid);
      } else {
        hybridState.baseIds = hybridState.baseIds.filter(x => x !== bid);
      }
      hybridState.advs = [];
      hybridState.featKeys = [];
      bindHybridBox(bf);
    }));
    $('#bf-htrait', hBox)?.addEventListener('change', (e) => {
      hybridState.trait = e.target.value;
    });
    $$('[data-bf-hadv]', hBox).forEach(cb => cb.addEventListener('change', () => {
      const a = cb.dataset.bfHadv;
      if (cb.checked) {
        if (!hybridState.advs.includes(a)) hybridState.advs.push(a);
      } else {
        hybridState.advs = hybridState.advs.filter(x => x !== a);
      }
      bindHybridBox(bf);
    }));
    $$('[data-bf-hfeat]', hBox).forEach(cb => cb.addEventListener('change', () => {
      const fk = cb.dataset.bfHfeat;
      if (cb.checked) {
        if (!hybridState.featKeys.includes(fk)) hybridState.featKeys.push(fk);
      } else {
        hybridState.featKeys = hybridState.featKeys.filter(x => x !== fk);
      }
      bindHybridBox(bf);
    }));
  };
  if (isHybridPicked) bindHybridBox(pickedMeta);

  $('#bf-pick', body)?.addEventListener('change', (e) => {
    const bf = beastforms.find(x => x.id === e.target.value);
    const baseSel = $('#bf-base', body);
    const stLbl = $('#bf-stress-lbl', body);
    if (stLbl) stLbl.textContent = `−${bf?.hybrid ? (bf.tier >= 4 ? 3 : 2) : 1} Stress`;
    if (baseSel) {
      if (bf?.trait === 'variable' && !bf.hybrid) {
        const cap = bf.tier >= 4 ? 2 : 1;
        baseSel.style.display = '';
        baseSel.innerHTML = `<option value="">${t('sheetBaseBeastform', { tier: cap === 2 ? '1–2' : '1' })}</option>`
          + baseCandidates(cap).map(b => `<option value="${b.id}">P${b.tier} · ${esc(b.fr)} (${T.traits[b.trait]} +${b.traitBonus}, ${b.dmgDice}${fmtBonus(b.dmgBonus)})</option>`).join('');
      } else {
        baseSel.style.display = 'none';
        baseSel.value = '';
      }
    }
    hybridState = { baseIds: [], trait: 'strength', advs: [], featKeys: [] };
    bindHybridBox(bf);
  });
  $('#bf-exit', body)?.addEventListener('click', () => {
    c.beastform = null;
    saveChar(c);
    toast('Forme bestiale quittée.');
    render(ctx.main, ctx.params);
  });
  $('#bf-activate', body)?.addEventListener('click', () => {
    const id = $('#bf-pick', body)?.value;
    if (!id) { toast('Sélectionnez une Forme bestiale.'); return; }
    const bf = beastforms.find(x => x.id === id);
    if (!bf) return;
    if (bf.hybrid) {
      const maxBases = bf.tier >= 4 ? 3 : 2;
      const capTier = bf.tier >= 4 ? 3 : 2;
      const maxAdv = bf.tier >= 4 ? 5 : 4;
      const maxFeats = bf.tier >= 4 ? 3 : 2;
      const pickedBases = hybridState.baseIds
        .map(bid => baseCandidates(capTier).find(b => b.id === bid))
        .filter(Boolean)
        .slice(0, maxBases);
      if (pickedBases.length !== maxBases) {
        toast(t('sheetPickHybridBases', { n: maxBases }));
        return;
      }
      const stCost = bf.tier >= 4 ? 3 : 2;
      if ($('#bf-stress', body)?.checked) {
        if (c.stress.current + stCost > c.stress.max) { toast('Stress au maximum !'); return; }
        c.stress.current += stCost;
      }
      const featPool = pickedBases.flatMap(b => (b.features || []).map((f, idx) => ({ key: `${b.id}:${idx}`, name: f.name, desc: f.desc })));
      const chosenFeats = featPool
        .filter(f => hybridState.featKeys.includes(f.key))
        .slice(0, maxFeats)
        .map(({ name, desc }) => ({ name, desc }));
      c.beastform = {
        id: bf.id,
        fr: `${bf.fr} (${pickedBases.map(b => b.fr).join(' + ')})`,
        baseIds: pickedBases.map(b => b.id),
        trait: hybridState.trait || pickedBases[0].trait || 'strength',
        advantages: hybridState.advs.slice(0, maxAdv),
        features: chosenFeats,
      };
      saveChar(c);
      toast(`Transformation : ${c.beastform.fr} active !`);
      render(ctx.main, ctx.params);
      return;
    }
    const baseId = bf.trait === 'variable' ? ($('#bf-base', body)?.value || '') : '';
    if (bf.trait === 'variable' && !baseId) {
      toast(t('sheetPickBaseBeastform'));
      return;
    }
    if ($('#bf-stress', body)?.checked) {
      if (c.stress.current >= c.stress.max) { toast('Stress au maximum !'); return; }
      c.stress.current += 1;
    }
    const baseBf = baseId ? beastforms.find(x => x.id === baseId) : null;
    c.beastform = baseBf ? { id: bf.id, fr: `${bf.fr} (${baseBf.fr})`, baseId: baseBf.id } : { id: bf.id, fr: bf.fr };
    saveChar(c);
    toast(`Transformation : ${c.beastform.fr} active !`);
    render(ctx.main, ctx.params);
  });

  /* Compagnon animal bindings */
  $$('[data-comp]', body).forEach(inp => inp.addEventListener('change', () => {
    if (!c.companion) return;
    const k = inp.dataset.comp;
    c.companion[k] = k === 'evasion' ? Math.max(1, parseInt(inp.value, 10) || 10) : inp.value;
    saveChar(c);
  }));
  $$('[data-comp-st]', body).forEach(b => b.addEventListener('click', () => {
    if (!c.companion) return;
    const i = +b.dataset.compSt;
    c.companion.stress = c.companion.stress || { max: 3, current: 0 };
    c.companion.stress.current = (i < c.companion.stress.current) ? i : i + 1;
    saveChar(c);
    render(ctx.main, ctx.params);
  }));
  $('#comp-add-st', body)?.addEventListener('click', () => {
    if (!c.companion) return;
    c.companion.stress = c.companion.stress || { max: 3, current: 0 };
    c.companion.stress.max = Math.min(8, (c.companion.stress.max || 3) + 1);
    saveChar(c);
    render(ctx.main, ctx.params);
  });
  $$('[data-comp-up-add]', body).forEach(b => b.addEventListener('click', () => {
    if (!c.companion) return;
    c.companion.upgrades = Array.isArray(c.companion.upgrades) ? c.companion.upgrades : [];
    c.companion.upgrades.push(b.dataset.compUpAdd);
    saveChar(c);
    render(ctx.main, ctx.params);
  }));
  $$('[data-comp-up-rem]', body).forEach(b => b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!c.companion || !Array.isArray(c.companion.upgrades)) return;
    const idx = c.companion.upgrades.lastIndexOf(b.dataset.compUpRem);
    if (idx >= 0) c.companion.upgrades.splice(idx, 1);
    saveChar(c);
    render(ctx.main, ctx.params);
  }));
  $$('[data-comp-exp]', body).forEach(inp => inp.addEventListener('change', () => {
    if (!c.companion) return;
    const [idx, k] = inp.dataset.compExp.split(':');
    c.companion.experiences = c.companion.experiences || [];
    if (!c.companion.experiences[+idx]) return;
    c.companion.experiences[+idx][k] = k === 'mod' ? (parseInt(inp.value, 10) || 0) : inp.value;
    saveChar(c);
  }));

  /* ---- boutons d'activation rapide : dépense Espoir ---- */
  $$('[data-fx-hope]', body).forEach(b => b.addEventListener('click', () => {
    const n = +b.dataset.fxHope;
    const effHopeMax = Math.max(0, 6 + (calcCompanionStats(c)?.hopeBonus || 0) - (c.scars || 0));
    if (c.hope.current < n) { toast(`Espoir insuffisant ! (${c.hope.current}/${n} requis)`); return; }
    c.hope.current -= n;
    saveChar(c);
    toast(`✦ ${n === 1 ? '1 Espoir dépensé' : `${n} Espoirs dépensés`} — ${c.hope.current}/${effHopeMax} restants`);
    render(ctx.main, ctx.params);
  }));
  /* ---- dépense Stress ---- */
  $$('[data-fx-stress]', body).forEach(b => b.addEventListener('click', () => {
    const n = +b.dataset.fxStress;
    if (c.stress.current + n > c.stress.max) { toast(`Stress insuffisant ! (${c.stress.current}/${c.stress.max})`); return; }
    c.stress.current += n;
    saveChar(c);
    toast(`${n === 1 ? '1 Stress marqué' : `${n} Stress marqués`} — ${c.stress.current}/${c.stress.max}`);
    render(ctx.main, ctx.params);
  }));
  /* ---- jet de dés rapide ---- */
  $$('[data-fx-dice]', body).forEach(b => b.addEventListener('click', () => {
    const card = b.closest('.fcard');
    const name = card?.querySelector('.dc-name')?.textContent?.trim() || 'Aptitude';
    rollDice(b.dataset.fxDice, { label: name });
  }));
}

function tabBackground(body, c, ctx) {
  const { main } = ctx;
  body.innerHTML = `
    <div class="panel">
      <div class="p-head"><span class="rb-lbl">${t('sheetBackgroundAnswers')}</span></div>
      ${Object.values(c.backgroundAnswers || {}).filter(v => v && v.trim()).map(a => `<p style="font-size:.86rem;color:var(--text-dim);line-height:1.6;margin-bottom:.6rem">— ${esc(a)}</p>`).join('') || '<div class="li-sub">' + t('sheetNoBackground') + '</div>'}
    </div>
    <div class="panel" style="margin-top:.9rem">
      <div class="field" style="margin:0"><label>Notes de jeu</label>
        <textarea id="notes" rows="4" placeholder="Alliés, quêtes, secrets…">${esc(c.notes || '')}</textarea></div>
    </div>`;
  $('#notes', body).addEventListener('change', (e) => { c.notes = e.target.value; saveChar(c); });
}

function tabJournal(body, c, ctx) {
  const { main } = ctx;
  c.journal = c.journal || [];
  body.innerHTML = `
    <div class="panel">
      <div class="p-head">
        <span class="rb-lbl">${t('sheetLogbook')}</span>
        <span class="tag">${c.journal.length} entrée(s)</span>
      </div>
      ${c.journal.map((j, i) => `
      <div class="jrn-entry">
        <div class="jrn-head">
          <span class="jrn-date">${esc(j.date)}</span>
          <button class="icon-btn" style="width:26px;height:26px" data-del-jrn="${i}">
            <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </div>
        <div class="jrn-text">${esc(j.text)}</div>
      </div>`).join('') || '<div class="li-sub" style="padding:.3rem 0">' + t('sheetLogEmpty') + '</div>'}
      <div class="field" style="margin-top:.7rem">
        <textarea id="jrn-new" rows="3" placeholder="Nouvelle entrée de journal… (date auto)"></textarea>
        <button class="btn small" id="jrn-add" style="margin-top:.5rem">${t('sheetAddEntry')}</button>
      </div>
    </div>`;
  const update = () => { saveChar(c); tabJournal(body, c, ctx); };
  $('#jrn-add', body).addEventListener('click', () => {
    const input = $('#jrn-new', body);
    if (!input.value.trim()) return;
    const d = new Date();
    c.journal.unshift({ date: d.toLocaleDateString(getLang() === 'en' ? 'en-US' : 'fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }), text: input.value.trim() });
    saveChar(c); update();
  });
  $$('[data-del-jrn]', body).forEach(b => b.addEventListener('click', () => {
    c.journal.splice(+b.dataset.delJrn, 1);
    saveChar(c); update();
  }));
}

function checkHandOverflowAfterEquip(c, ctx, onDone) {
  const newMax = calcMaxLoadout(c, { armors: ctx.armors, weapons: ctx.weapons });
  const inHand = (c.domainCards || []).filter(x => x.inHand && !isPermanentVaultCard(x.cardId));
  if (inHand.length <= newMax) return false;
  const excess = inHand.length - newMax;
  toast(getLang() === 'en'
    ? `Hand limit lowered to ${newMax} — vault ${excess} card${excess > 1 ? 's' : ''}.`
    : `Limite de main réduite à ${newMax} — rangez ${excess} carte${excess > 1 ? 's' : ''} au caveau.`);
  if (ctx.cards) {
    chooseCardToVault(c, null, ctx.cards, () => { saveChar(c); onDone(); }, newMax);
    return true;
  }
  return false;
}

/* Fix 3 — invite : quelle(s) carte(s) ranger au caveau pour respecter la limite de main ? */
function chooseCardToVault(c, wanted, cards, onDone, maxHandOverride = null) {
  const back = el(`<div class="modal-back" role="dialog" aria-modal="true"></div>`);
  const sheet = el(`<div class="modal-sheet dh-picker"></div>`);
  back.appendChild(sheet);
  document.body.appendChild(back);
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });
  const maxHand = maxHandOverride ?? calcMaxLoadout(c);
  const initialInHand = c.domainCards.filter(x => x.inHand && !isPermanentVaultCard(x.cardId));
  const targetCount = wanted
    ? Math.max(1, initialInHand.length - maxHand + 1)
    : Math.max(0, initialInHand.length - maxHand);
  if (targetCount === 0) { back.remove(); onDone(); return; }
  const picked = new Set();
  const wantedName = wanted ? (cards.find(x => x.id === wanted.cardId)?.fr || (getLang() === 'en' ? 'this card' : 'cette carte')) : '';
  const draw = () => {
    const remaining = Math.max(0, targetCount - picked.size);
    const inHand = c.domainCards.filter(x => x.inHand && !isPermanentVaultCard(x.cardId) && !picked.has(x.cardId));
    const meta = wanted
      ? (getLang() === 'en'
        ? `To take “${esc(wantedName)}”, choose ${remaining} card${remaining > 1 ? 's' : ''} to move to your vault:`
        : `Pour prendre « ${esc(wantedName)} », choisissez ${remaining} carte${remaining > 1 ? 's' : ''} à ranger au caveau :`)
      : (getLang() === 'en'
        ? `Hand limit is ${maxHand} — choose ${remaining} card${remaining > 1 ? 's' : ''} to move to your vault:`
        : `Limite de main : ${maxHand} — choisissez ${remaining} carte${remaining > 1 ? 's' : ''} à ranger au caveau :`);
    sheet.innerHTML = `
      <h3>${t('sheetHandFull')}</h3>
      <div class="ms-meta">${meta}</div>
      <div class="wp-list">
        ${inHand.map(dc => {
          const cd = cards.find(x => x.id === dc.cardId);
          if (!cd) return '';
          return `<button class="inv-sug" data-vault="${esc(dc.cardId)}">
            <span class="is-body"><span class="is-name">${esc(cd.fr)}</span>
            <span class="is-sub">${getLang() === 'en' ? `Lvl. ${cd.level} · move to vault` : `Niv. ${cd.level} · ranger au caveau`}</span></span>
            <span class="is-add">↧</span>
          </button>`;
        }).join('')}
      </div>
      <div style="margin-top:.8rem;display:flex;gap:.5rem;justify-content:flex-end">
        <button class="btn ghost" id="cv-cancel">${t('cancel')}</button>
      </div>`;
    $('#cv-cancel', sheet).addEventListener('click', () => back.remove());
    $$('[data-vault]', sheet).forEach(b => b.addEventListener('click', () => {
      picked.add(b.dataset.vault);
      if (picked.size < targetCount) { draw(); return; }
      for (const id of picked) {
        const dc = c.domainCards.find(x => x.cardId === id);
        if (dc) dc.inHand = false;
      }
      if (wanted) wanted.inHand = true;
      back.remove();
      onDone();
    }));
  };
  draw();
}
