/* Règles pures et calculs Daggerheart (SRD 2.0) — module sans dépendance DOM.
   Importable directement par les vues navigateur ET par la suite de tests Node.js. */

export const TRAIT_KEYS = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'];
export const BARE_BONES_CARD_ID = 'l5D9kq901JDESaXw';
export const VITALITY_CARD_ID = 'sWUlSPOJEaXyQLCj';
export const BEASTBOUND_SUBCLASS_ID = 'TIUsIlTS1WkK5vr2';

export function isPermanentVaultCard(cardId) {
  return cardId === VITALITY_CARD_ID;
}

export function tierOf(level) {
  const lvl = Number(level) || 1;
  if (lvl <= 1) return 1;
  if (lvl <= 4) return 2;
  if (lvl <= 7) return 3;
  return 4;
}

/* Bonus de seuils de dégâts accordé par la feature de certaines armures (SRD 2.0).
   4 familles d'armures accordent un bonus aux seuils — dépendances dynamiques :
   - Enchantée (Robes de mage)         : bonus = trait d'Incantation
   - Éclatante (Armure de cercueil)    : bonus = emplacements d'armure non cochés
   - Harmonisée (Exosquelette runique) : bonus = palier
   - Renforcée (Cuirasse d'irontree)   : +2 tant que le dernier emplacement est coché
   La détection est bilingue (texte FR et EN de la feature) et insensible à la casse. */
export function armorThresholdBonus({ feature = '', spellcastValue = 0, tier = 1, armorMax = 0, armorUsed = 0 } = {}) {
  const f = String(feature || '').toLowerCase();
  const parts = [];
  let flat = 0;
  let detail = [];
  const fr = /enchantée\s*:|éclatante\s*:|harmonisée\s*:|renforcée\s*:/;
  const en = /enchanted\s*:|splintering\s*:|attuned\s*:|reinforced\s*:/;
  if (!fr.test(f) && !en.test(f)) return { bonus: 0, parts: [] };

  if (/enchantée|enchanted/.test(f)) {
    // Bonus aux seuils de dégâts égal à votre trait d'Incantation.
    flat += Number(spellcastValue) || 0;
    detail.push('Incantation');
  }
  if (/éclatante|splintering/.test(f)) {
    // Bonus aux seuils de dégâts égal à vos emplacements d'armure non cochés.
    flat += Math.max(0, (Number(armorMax) || 0) - (Number(armorUsed) || 0));
    detail.push('Emplacements d\u2019armure libres');
  }
  if (/harmonisée|attuned/.test(f)) {
    // Bonus aux seuils de dégâts égal à votre palier.
    flat += Math.max(1, Number(tier) || 1);
    detail.push('Palier');
  }
  if (/renforcée|reinforced/.test(f)) {
    // +2 aux seuils quand le dernier emplacement d'armure est coché.
    if ((Number(armorMax) || 0) > 0 && (Number(armorUsed) || 0) >= (Number(armorMax) || 0)) {
      flat += 2;
      detail.push('Renforcée (+2)');
    }
  }
  return { bonus: flat, parts: detail };
}

/* Malus passifs portés par l'équipement (SRD 2.0), décrits dans le texte de la feature :
   - Lourde / Heavy               : −1 en Évasion
   - Très lourde / Very Heavy     : −2 en Évasion ; −1 en Agilité
   - Encombrante / Cumbersome     : −1 en Finesse
   - Massive / Bulky              : −1 en Évasion
   La détection est bilingue et insensible à la casse. */
export function equipmentPenalty(descriptions = []) {
  const total = { evasion: 0, agility: 0, finesse: 0, parts: [] };
  for (const raw of descriptions) {
    const d = String(raw || '');
    if (!d) continue;
    if (/\btrès lourde\b|\bvery heavy\b/i.test(d)) {
      total.evasion -= 2;
      total.agility -= 1;
      total.parts.push('Très lourde (−2 Évasion, −1 Agilité)');
    } else if (/\blourde\b|\bheavy\b/i.test(d)) {
      total.evasion -= 1;
      total.parts.push('Lourde (−1 Évasion)');
    }
    if (/\bencombrante\b|\bcumbersome\b/i.test(d)) {
      total.finesse -= 1;
      total.parts.push('Encombrante (−1 Finesse)');
    }
    if (/\bmassive\b|\bbulky\b/i.test(d)) {
      total.evasion -= 1;
      total.parts.push('Massive (−1 Évasion)');
    }
  }
  return total;
}

export function formatSigned(n) {
  const v = Number(n) || 0;
  return v >= 0 ? `+${v}` : `${v}`;
}

export function formatBonus(b) {
  const n = parseInt(b, 10) || 0;
  return n ? (n > 0 ? `+${n}` : `${n}`) : '';
}

export function formatAtkBonus(b) {
  if (b === null || b === undefined || b === '') return '';
  const s = String(b).trim();
  if (!s) return '';
  if (/^[+-]\d+$/.test(s)) return s;
  const n = Number(s);
  if (Number.isFinite(n)) return n >= 0 ? `+${n}` : `${n}`;
  return s;
}

const DIE_STEPS = ['d4', 'd6', 'd8', 'd10', 'd12'];
export function nextDieStep(dice) {
  const idx = DIE_STEPS.indexOf(String(dice || '').toLowerCase());
  if (idx < 0) return 'd8';
  return DIE_STEPS[Math.min(DIE_STEPS.length - 1, idx + 1)];
}

export function multiclassDomainCap(level) {
  return Math.ceil(Math.max(1, Number(level) || 1) / 2);
}

export function resolveSpellcastValue(c, { subclasses = [], effTrait = null, equipMods = null } = {}) {
  const scTraits = [];
  const sub = subclasses?.find(s => s.id === c?.subclassId);
  const mcSubId = c?.multiclassSubclassId || c?.multiclassSubId;
  const mcSub = mcSubId ? subclasses?.find(s => s.id === mcSubId) : null;
  if (c?.multiclassed && c?.multiclassSpellcastTrait && TRAIT_KEYS.includes(c.multiclassSpellcastTrait)) {
    scTraits.push(c.multiclassSpellcastTrait);
  } else {
    if (sub?.spellcastTrait) scTraits.push(sub.spellcastTrait);
    if (c?.multiclassed) {
      if (mcSub?.spellcastTrait) {
        scTraits.push(mcSub.spellcastTrait);
      } else if (c.multiclassClassId) {
        for (const s of subclasses || []) {
          if (s.classId === c.multiclassClassId && s.spellcastTrait) scTraits.push(s.spellcastTrait);
        }
      }
    }
  }
  const uniqueTraits = [...new Set(scTraits)];
  if (!uniqueTraits.length) return 0;
  let traitFn = effTrait;
  if (typeof traitFn !== 'function') {
    const mods = equipMods || computeEquipmentModifiers(c);
    traitFn = (k) => (Number(c?.traits?.[k]) || 0) + (mods.traits?.[k] || 0);
  }
  return Math.max(...uniqueTraits.map(k => Number(traitFn(k)) || 0));
}

export function hasSpellcast(c, subclasses = []) {
  const sub = subclasses?.find(s => s.id === c?.subclassId);
  if (sub?.spellcastTrait) return true;
  if (!c?.multiclassed) return false;
  if (c?.multiclassSpellcastTrait && TRAIT_KEYS.includes(c.multiclassSpellcastTrait)) return true;
  const mcSubId = c?.multiclassSubclassId || c?.multiclassSubId;
  if (mcSubId) {
    const mcSub = subclasses?.find(s => s.id === mcSubId);
    if (mcSub?.spellcastTrait) return true;
  } else if (c.multiclassClassId) {
    if ((subclasses || []).some(s => s.classId === c.multiclassClassId && s.spellcastTrait)) return true;
  }
  return false;
}

export const SUBCLASS_RANK_COUNTS = {
  // 4 features
  NAFU9roaVG7f3RNJ: [2, 1, 1], // Call of the Brave
  XTSODVM8st75Os8M: [2, 1, 1], // Wordsmith
  M5mpGoAj8LRkylrY: [2, 1, 1], // Divine Wielder
  y7ERWRIpJsdP9Re4: [1, 1, 2], // Winged Sentinel
  zsUglcU4NgZ8tNgZ: [2, 1, 1], // Wayfinder
  icIkkMKmVmq1WgRz: [1, 2, 1], // Moon
  SUo8NPBPO8aN193u: [2, 1, 1], // Vengeance
  // 5 features
  '7dU2iosTyQaig0Sc': [2, 2, 1], // Hedge
  h161OSIK24Up4qNd: [1, 2, 2], // Nightwalker
  QdoKFfErTEgx6326: [1, 2, 2], // Martial Artist
  TIUsIlTS1WkK5vr2: [1, 2, 2], // Beastbound
  xp0XMjYT85Q7E90o: [2, 2, 1], // Warden of Renewal
  '4x8jiolc2hhs41dt': [1, 2, 2], // Poisoners Guild
  // 6 features
  rKRxFBlkbh9cDK8K: [2, 2, 2], // Stalwart
  qqQlgCqhOivUFoQn: [2, 2, 2], // School of Knowledge
  '9zyjac09CXquXQSo': [2, 2, 2], // Juggernaut
  '4y9Ph7RsCIAbkwTk': [2, 2, 2], // School of War
  F8uUCjTnvw57oNuQ: [2, 2, 2], // Executioners Guild
  yA10Wf90HYb0DTbK: [2, 2, 2], // Pact of the Endless
  TsJSGjecybUfKfpP: [2, 2, 2], // Pact of the Wrathful
};

const RANK_KEYS = ['foundation', 'specialization', 'mastery'];

export function subclassFeaturesByRank(sub) {
  const feats = Array.isArray(sub?.features) ? sub.features : [];
  if (!feats.length) return [];
  const mapped = SUBCLASS_RANK_COUNTS[sub.id];
  const counts = (mapped && mapped[0] + mapped[1] + mapped[2] === feats.length)
    ? mapped
    : (feats.length === 3 ? [1, 1, 1]
      : feats.length === 4 ? [2, 1, 1]
        : feats.length === 5 ? [2, 2, 1]
          : feats.length === 6 ? [2, 2, 2]
            : [feats.length, 0, 0]);
  const out = [];
  let idx = 0;
  for (let r = 0; r < 3; r++) {
    const n = counts[r] || 0;
    for (let k = 0; k < n && idx < feats.length; k++) {
      out.push({ ...feats[idx], rank: RANK_KEYS[r], rankIndex: r });
      idx++;
    }
  }
  while (idx < feats.length) {
    out.push({ ...feats[idx], rank: 'mastery', rankIndex: 2 });
    idx++;
  }
  return out;
}

export function unlockedSubclassFeatures(sub, cardCount = 1) {
  const cards = Math.max(1, Math.min(3, Number(cardCount) || 1));
  return subclassFeaturesByRank(sub).filter(f => f.rankIndex < cards);
}

export function hasAncestryAbility(c, enName, frName) {
  const abs = c?.ancestry?.abilities;
  if (!Array.isArray(abs)) return false;
  const enL = String(enName || '').toLowerCase();
  const frL = String(frName || '').toLowerCase();
  return abs.some(ab => {
    if (!ab) return false;
    const aEn = String(ab.en || '').toLowerCase();
    const aFr = String(ab.fr || '').toLowerCase();
    return (enL && (aEn === enL || aFr === enL)) || (frL && (aFr === frL || aEn === frL));
  });
}

export function isUnarmored(c) {
  return !c?.armorId
    && !c?.armorCard?.compendiumId
    && !(String(c?.armorCard?.name || '').trim())
    && !(Number(c?.armorCard?.baseScore) > 0);
}

export function hasBareBonesActive(c) {
  return Array.isArray(c?.domainCards) && c.domainCards.some(dc => dc?.cardId === BARE_BONES_CARD_ID && dc.inHand !== false);
}

export function bareBonesBaseThresholds(level = 1) {
  const tier = tierOf(level);
  if (tier === 1) return { major: 9, severe: 19 };
  if (tier === 2) return { major: 11, severe: 24 };
  if (tier === 3) return { major: 13, severe: 31 };
  return { major: 15, severe: 38 };
}

function deriveArmorModsFromFeature(feature = '') {
  const f = String(feature || '');
  if (!f) return null;
  const out = {};
  let any = false;
  if (/\b(?:souple|flexible|grimpante|wall-crawling)\b/i.test(f)) { out.evasion = (out.evasion || 0) + 1; any = true; }
  if (/\b(?:vigilante|vigilant)\b/i.test(f)) { out.evasion = (out.evasion || 0) + 2; any = true; }
  if (/\b(?:dor[ée]e|gilded)\b/i.test(f)) { out.traits = { ...(out.traits || {}), presence: 1 }; any = true; }
  if (/\b(?:contraignante|difficult)\b/i.test(f)) {
    out.evasion = (out.evasion || 0) - 1;
    out.traits = { agility: -1, strength: -1, finesse: -1, instinct: -1, presence: -1, knowledge: -1 };
    any = true;
  }
  if (/\b(?:canalisatrice|channeling)\b/i.test(f)) { out.spellcastRoll = (out.spellcastRoll || 0) + 1; any = true; }
  if (/\b(?:harmonisée|attuned)\b/i.test(f)) { out.maxHandDelta = -1; out.thresholdTierBonus = true; any = true; }
  if (/\b(?:magnifique|magnificent)\b/i.test(f)) { out.armorScorePresence = true; any = true; }
  if (/\b(?:très lourde|very heavy)\b/i.test(f)) {
    out.evasion = (out.evasion || 0) - 2;
    out.traits = { ...(out.traits || {}), agility: (out.traits?.agility || 0) - 1 };
    any = true;
  } else if (/\b(?:lourde|heavy)\b/i.test(f)) {
    out.evasion = (out.evasion || 0) - 1;
    any = true;
  }
  if (/\b(?:encombrante|cumbersome)\b/i.test(f)) {
    out.traits = { ...(out.traits || {}), finesse: (out.traits?.finesse || 0) - 1 };
    any = true;
  }
  if (/\b(?:massive|bulky)\b/i.test(f)) {
    out.evasion = (out.evasion || 0) - 1;
    any = true;
  }
  return any ? out : null;
}

function deriveWeaponModsFromFeature(feature = '') {
  const f = String(feature || '');
  if (!f) return null;
  const out = {};
  let any = false;
  if (/\b(?:barrière|barrier)\b/i.test(f)) {
    const m = f.match(/\+(\d+)/);
    out.armorScore = m ? +m[1] : 2;
    out.evasion = -1;
    any = true;
  }
  if (/\b(?:protectrice|protective)\b/i.test(f)) {
    const m = f.match(/\+(\d+)/);
    out.armorScore = m ? +m[1] : 1;
    any = true;
  }
  if (/\b(?:double usage|double duty)\b/i.test(f)) {
    out.armorScore = 1;
    out.primaryMeleeDamage = 1;
    any = true;
  }
  if (/\b(?:fiable|reliable)\b/i.test(f)) { out.attackBonus = 1; any = true; }
  if (/\b(?:fidèle|trusty)\b/i.test(f)) { out.primaryAttackBonus = 1; any = true; }
  if (/\b(?:matelassée|padded)\b/i.test(f)) {
    const m = f.match(/\+(\d+)/);
    out.thresholdsBonus = m ? +m[1] : 2;
    any = true;
  }
  if (/\b(?:liée|bonded)\b/i.test(f)) { out.damageLevelBonus = true; any = true; }
  if (/\b(?:aile acérée|sharpwing)\b/i.test(f)) { out.damageAgilityBonus = true; any = true; }
  if (/\b(?:pompeuse|pompous)\b/i.test(f)) { out.maxPresence = 0; any = true; }
  if (/\b(?:intrépide|brave)\b/i.test(f)) { out.evasion = -1; out.severeThresholdBonus = 3; any = true; }
  if (/\b(?:incendiaire|incendiary|destructrice|destructive)\b/i.test(f)) {
    out.traits = { ...(out.traits || {}), agility: -1 };
    any = true;
  }
  if (/\b(?:très lourde|very heavy)\b/i.test(f)) {
    out.evasion = (out.evasion || 0) - 2;
    out.traits = { ...(out.traits || {}), agility: (out.traits?.agility || 0) - 1 };
    any = true;
  } else if (/\b(?:lourde|heavy)\b/i.test(f)) {
    out.evasion = (out.evasion || 0) - 1;
    any = true;
  }
  if (/\b(?:encombrante|cumbersome)\b/i.test(f)) {
    out.traits = { ...(out.traits || {}), finesse: (out.traits?.finesse || 0) - 1 };
    any = true;
  }
  if (/\b(?:massive|bulky)\b/i.test(f)) {
    out.evasion = (out.evasion || 0) - 1;
    any = true;
  }
  return any ? out : null;
}

export function getWeaponModifiers(w, weapons = []) {
  if (!w) return {};
  if (w.customFeature) return deriveWeaponModsFromFeature(w.feature) || {};
  if (isPlainObject(w.modifiers)) return w.modifiers;
  if (w.compendiumId && Array.isArray(weapons) && weapons.length) {
    const def = weapons.find(x => x.id === w.compendiumId);
    if (isPlainObject(def?.modifiers)) return def.modifiers;
  }
  return deriveWeaponModsFromFeature(w.feature) || {};
}

export function getArmorModifiers(c, armors = []) {
  if (!c || isUnarmored(c)) return {};
  const ac = c.armorCard || {};
  if (ac.customFeature) return deriveArmorModsFromFeature(ac.feature) || {};
  if (isPlainObject(ac.modifiers)) return ac.modifiers;
  const cid = ac.compendiumId || c.armorId;
  if (cid && Array.isArray(armors) && armors.length) {
    const def = armors.find(a => a.id === cid);
    if (isPlainObject(def?.modifiers)) return def.modifiers;
  }
  return deriveArmorModsFromFeature(ac.feature) || {};
}

export function computeEquipmentModifiers(c, { weapons = [], armors = [] } = {}) {
  const mods = {
    evasion: 0,
    traits: { agility: 0, strength: 0, finesse: 0, instinct: 0, presence: 0, knowledge: 0 },
    spellcastRoll: 0,
    maxHandDelta: 0,
    armorScore: 0,
    armorScorePresence: false,
    thresholdsBonus: 0,
    severeThresholdBonus: 0,
    primaryMeleeDamageFromSecondary: 0,
    primaryAttackFromSecondary: 0,
    parts: [],
  };
  const applyObj = (src, label) => {
    if (!src) return;
    if (src.evasion) { mods.evasion += Number(src.evasion) || 0; mods.parts.push(`${label} (${formatSigned(src.evasion)} Évasion)`); }
    if (isPlainObject(src.traits)) {
      for (const k of TRAIT_KEYS) {
        const d = Number(src.traits[k]) || 0;
        if (d) { mods.traits[k] += d; mods.parts.push(`${label} (${formatSigned(d)} ${k})`); }
      }
    }
    if (src.spellcastRoll) { mods.spellcastRoll += Number(src.spellcastRoll) || 0; mods.parts.push(`${label} (${formatSigned(src.spellcastRoll)} Incantation)`); }
    if (src.maxHandDelta) { mods.maxHandDelta += Number(src.maxHandDelta) || 0; mods.parts.push(`${label} (${formatSigned(src.maxHandDelta)} main)`); }
    if (src.armorScore) { mods.armorScore += Number(src.armorScore) || 0; mods.parts.push(`${label} (+${src.armorScore} Armure)`); }
    if (src.armorScorePresence) { mods.armorScorePresence = true; mods.parts.push(`${label} (+Présence Armure)`); }
    if (src.thresholdsBonus) { mods.thresholdsBonus += Number(src.thresholdsBonus) || 0; mods.parts.push(`${label} (+${src.thresholdsBonus} seuils)`); }
    if (src.severeThresholdBonus) { mods.severeThresholdBonus += Number(src.severeThresholdBonus) || 0; mods.parts.push(`${label} (+${src.severeThresholdBonus} seuil Grave)`); }
  };

  if (c && !isUnarmored(c)) {
    const arMods = getArmorModifiers(c, armors);
    applyObj(arMods, c.armorCard?.name || 'Armure');
  }
  const equippedWeapons = (c?.weapons || []).filter(w => (w.state || 'active') !== 'inventory' && (w.primary || w.secondary));
  for (const w of equippedWeapons) {
    const wm = getWeaponModifiers(w, weapons);
    applyObj(wm, w.name || 'Arme');
    if (w.secondary && wm.primaryMeleeDamage) {
      mods.primaryMeleeDamageFromSecondary += Number(wm.primaryMeleeDamage) || 0;
    }
    if (w.secondary && wm.primaryAttackBonus) {
      mods.primaryAttackFromSecondary += Number(wm.primaryAttackBonus) || 0;
    }
  }
  return mods;
}

export function resolveWeaponCombatStats(c, w, { weapons = [], armors = [], equipMods = null, effTrait = null, activeBf = null } = {}) {
  if (!w) return { atkBonus: 0, dmgExtra: 0, traitMod: 0, totalAtkMod: 0, totalDmgBonus: 0, pompousBlocked: false };
  const mods = equipMods || computeEquipmentModifiers(c, { weapons, armors });
  const traitFn = typeof effTrait === 'function'
    ? effTrait
    : (k) => (Number(c?.traits?.[k]) || 0) + (activeBf && activeBf.trait === k ? (activeBf.traitBonus || 0) : 0) + (mods.traits?.[k] || 0);
  const wm = getWeaponModifiers(w, weapons);
  const traitMod = Number(traitFn(w.trait)) || 0;
  const atkBonus = (Number(wm.attackBonus) || 0)
    + (w.primary ? ((Number(wm.primaryAttackBonus) || 0) + (mods.primaryAttackFromSecondary || 0)) : 0);
  const isMelee = /mêl[ée]e|melee/i.test(String(w.range || ''));
  const dmgExtra = (wm.damageLevelBonus ? Math.max(1, Number(c?.level) || 1) : 0)
    + (wm.damageAgilityBonus ? (Number(traitFn('agility')) || 0) : 0)
    + (w.primary && isMelee ? (mods.primaryMeleeDamageFromSecondary || 0) : 0);
  const pompousBlocked = wm.maxPresence === 0 && (Number(traitFn('presence')) || 0) > 0;
  return {
    atkBonus,
    dmgExtra,
    traitMod,
    totalAtkMod: traitMod + atkBonus,
    totalDmgBonus: (parseInt(w.dmgBonus, 10) || 0) + dmgExtra,
    pompousBlocked,
  };
}

export function calcMaxLoadout(c, { weapons = [], armors = [], equipMods = null } = {}) {
  const mods = equipMods || computeEquipmentModifiers(c, { weapons, armors });
  return Math.max(1, 5 + (mods.maxHandDelta || 0));
}

export const COMPANION_UPGRADES = [
  { id: 'viciousDie', fr: 'Féroce (dé +1 cran)', en: 'Vicious (Die +1 step)', descFr: 'Augmente le dé de dégâts du compagnon (d6 → d8 → d10 → d12).', descEn: 'Increases companion damage die step (d6 → d8 → d10 → d12).' },
  { id: 'viciousCount', fr: 'Féroce (+1 dé de dégâts)', en: 'Vicious (+1 damage die)', descFr: 'Ajoute +1 dé aux dégâts du compagnon (base 1 dé).', descEn: 'Adds +1 damage die to companion attacks (starts at 1 die).' },
  { id: 'viciousRange', fr: 'Féroce (portée +1 cran)', en: 'Vicious (Range +1 step)', descFr: 'Augmente la portée d’attaque (Mêlée → Très proche → Proche → Éloignée).', descEn: 'Increases attack range (Melee → Very Close → Close → Far).' },
  { id: 'aware', fr: 'Vigilant (+2 Évasion)', en: 'Aware (+2 Evasion)', descFr: 'Ajoute +2 à l’Évasion du compagnon.', descEn: 'Adds +2 to companion Evasion.' },
  { id: 'resilient', fr: 'Résilient (+1 Stress)', en: 'Resilient (+1 Stress)', descFr: 'Ajoute +1 emplacement de Stress au compagnon.', descEn: 'Adds +1 companion Stress slot.' },
  { id: 'intelligent', fr: 'Perspicace (+1 Expérience)', en: 'Intelligent (+1 Experience)', descFr: 'Ajoute +1 permanent aux Expériences du compagnon.', descEn: 'Adds a permanent +1 bonus to companion Experiences.' },
  { id: 'light', fr: 'Lumière dans l’ombre (+1 Espoir)', en: 'Light in the Dark (+1 Hope)', descFr: 'Fournit 1 emplacement d’Espoir supplémentaire utilisable par le PJ.', descEn: 'Provides 1 additional Hope slot for your character.' },
  { id: 'comforts', fr: 'Réconfort animal', en: 'Creature Comforts', descFr: '1×/repos, apaisez 1 Stress chacun ou gagnez 1 Espoir.', descEn: 'Once per rest, gain a Hope or clear a Stress each.' },
  { id: 'armored', fr: 'Cuirassé', en: 'Armored', descFr: 'Marquez 1 Stress du compagnon à la place d’un emplacement d’armure.', descEn: 'Mark a companion Stress instead of marking an Armor Slot.' },
  { id: 'bonded', fr: 'Lié', en: 'Bonded', descFr: 'Renforce les attaques combinées (+1 dégâts / aide en situation critique).', descEn: 'Bolsters coordinated attacks (+1 damage / aid).' },
];

const COMP_RANGE_FR = ['Mêlée', 'Très proche', 'Proche', 'Éloignée'];
export function calcCompanionStats(c) {
  const comp = c?.companion;
  if (!comp) return null;
  const ups = Array.isArray(comp.upgrades) ? comp.upgrades : [];
  const countOf = (id) => ups.filter(x => x === id).length;
  let dice = String(comp.dice || 'd6').toLowerCase();
  const dieSteps = countOf('viciousDie');
  for (let i = 0; i < dieSteps; i++) dice = nextDieStep(dice);
  const diceCount = Math.max(1, 1 + countOf('viciousCount'));
  const dmgBonus = countOf('bonded');
  const evasion = Math.max(1, Math.min(30, (Number(comp.evasion) || 10) + (countOf('aware') * 2)));
  const stressMax = Math.max(1, Math.min(12, (Number(comp.stress?.max) || 3) + countOf('resilient')));
  const expBonus = countOf('intelligent');
  const hopeBonus = countOf('light') > 0 ? 1 : 0;
  let range = comp.range || 'Mêlée';
  const rangeSteps = countOf('viciousRange');
  if (rangeSteps > 0) {
    const idx = COMP_RANGE_FR.findIndex(r => r.toLowerCase() === range.toLowerCase())
      >= 0 ? COMP_RANGE_FR.findIndex(r => r.toLowerCase() === range.toLowerCase()) : 0;
    range = COMP_RANGE_FR[Math.min(COMP_RANGE_FR.length - 1, idx + rangeSteps)];
  }
  return {
    dice,
    diceCount,
    dmgBonus,
    evasion,
    stressMax,
    expBonus,
    hopeBonus,
    range,
    upgrades: ups,
  };
}

export function resolveBeastform(bfMeta, savedBf, beastforms = [], traits = {}) {
  if (!bfMeta) return null;
  if (bfMeta.hybrid) {
    const maxBases = bfMeta.tier >= 4 ? 3 : 2;
    const maxAdv = bfMeta.tier >= 4 ? 5 : 4;
    const maxFeats = bfMeta.tier >= 4 ? 3 : 2;
    const baseIds = Array.isArray(savedBf?.baseIds)
      ? savedBf.baseIds.filter(id => typeof id === 'string').slice(0, maxBases)
      : [];
    const selectedBases = baseIds
      .map(id => beastforms.find(b => b.id === id && !b.hybrid && !b.evolved && b.trait !== 'variable' && b.tier <= (bfMeta.tier >= 4 ? 3 : 2)))
      .filter(Boolean);
    const allowedTraits = new Set(selectedBases.map(b => b.trait).filter(t => t && t !== 'variable'));
    const trait = (savedBf?.trait && allowedTraits.has(savedBf.trait))
      ? savedBf.trait
      : (selectedBases[0]?.trait || bfMeta.trait || 'strength');
    const poolAdv = selectedBases.flatMap(b => b.advantages || []);
    const pickedAdv = Array.isArray(savedBf?.advantages) && savedBf.advantages.length
      ? savedBf.advantages.filter(a => !poolAdv.length || poolAdv.includes(a)).slice(0, maxAdv)
      : (selectedBases.length ? poolAdv.slice(0, maxAdv) : (bfMeta.advantages || []));
    const poolFeats = selectedBases.flatMap(b => (b.features || []).map(f => ({ ...f, _baseId: b.id })));
    const pickedFeats = Array.isArray(savedBf?.features) && savedBf.features.length
      ? savedBf.features.slice(0, maxFeats)
      : poolFeats.slice(0, maxFeats).map(({ name, desc }) => ({ name, desc }));
    return {
      ...bfMeta,
      fr: selectedBases.length ? `${bfMeta.fr} (${selectedBases.map(b => b.fr).join(' + ')})` : bfMeta.fr,
      examples: selectedBases.length ? selectedBases.map(b => b.fr).join(' + ') : bfMeta.examples,
      trait,
      advantages: pickedAdv,
      features: [...(bfMeta.features || []), ...pickedFeats],
      baseIds: selectedBases.map(b => b.id),
    };
  }
  if (bfMeta.trait !== 'variable' && bfMeta.dmgDice !== 'variable') return bfMeta;
  const baseBf = savedBf?.baseId
    ? beastforms.find(b => b.id === savedBf.baseId && b.trait !== 'variable')
    : null;
  if (baseBf) {
    return {
      ...bfMeta,
      fr: `${bfMeta.fr} (${baseBf.fr})`,
      examples: baseBf.examples || bfMeta.examples,
      trait: baseBf.trait,
      traitBonus: (baseBf.traitBonus || 0) + (bfMeta.traitBonus || 0),
      evasionBonus: (baseBf.evasionBonus || 0) + (bfMeta.evasionBonus || 0),
      range: baseBf.range || bfMeta.range || 'Mêlée',
      dmgDice: bfMeta.tier >= 4 ? nextDieStep(baseBf.dmgDice) : (baseBf.dmgDice || 'd6'),
      dmgBonus: (baseBf.dmgBonus || 0) + (bfMeta.dmgBonus || 0),
      dmgType: baseBf.dmgType || bfMeta.dmgType || 'phy',
      advantages: baseBf.advantages || bfMeta.advantages || [],
      features: [...(bfMeta.features || []), ...(baseBf.features || [])],
      baseId: baseBf.id,
    };
  }
  const bestTrait = TRAIT_KEYS.reduce((best, k) => ((traits?.[k] || 0) > (traits?.[best] || 0) ? k : best), 'agility');
  return {
    ...bfMeta,
    trait: bestTrait,
    dmgDice: bfMeta.tier >= 4 ? 'd10' : 'd8',
  };
}

export function calcArmorScore(c, ctx = {}) {
  const mods = ctx.equipMods || computeEquipmentModifiers(c, ctx);
  const bareBones = isUnarmored(c) && hasBareBonesActive(c);
  const strVal = typeof ctx.effTrait === 'function'
    ? (Number(ctx.effTrait('strength')) || 0)
    : ((Number(c?.traits?.strength) || 0) + (mods.traits?.strength || 0));
  const presVal = typeof ctx.effTrait === 'function'
    ? (Number(ctx.effTrait('presence')) || 0)
    : ((Number(c?.traits?.presence) || 0) + (mods.traits?.presence || 0));
  const base = bareBones
    ? Math.max(0, 3 + strVal)
    : Math.max(0, Number(c?.armorCard?.baseScore) || 0);
  const stoneskin = hasAncestryAbility(c, 'Stoneskin', 'Peau de pierre') ? 1 : 0;
  const magnificent = mods.armorScorePresence ? Math.max(0, presVal) : 0;
  const weaponArmor = mods.armorScore || 0;
  return Math.max(0, Math.min(12, base + stoneskin + magnificent + weaponArmor));
}

export function armorBonusForChar(c, { subclasses = [], effTrait = null, spellcastValue, weapons = [], armors = [], equipMods = null } = {}) {
  const level = Math.max(1, Number(c?.level) || 1);
  const mods = equipMods || computeEquipmentModifiers(c, { weapons, armors });
  const armMax = calcArmorScore(c, { weapons, armors, equipMods: mods, effTrait });
  const resolvedSpellcast = spellcastValue !== undefined
    ? (Number(spellcastValue) || 0)
    : resolveSpellcastValue(c, { subclasses, effTrait, equipMods: mods });
  return armorThresholdBonus({
    feature: isUnarmored(c) ? '' : (c?.armorCard?.feature || ''),
    spellcastValue: resolvedSpellcast,
    tier: tierOf(level),
    armorMax: armMax,
    armorUsed: Number(c?.armorSlots?.used) || 0,
  });
}

/* Seuils de dégâts : base d'armure (ou Os Nus) + niveau + bonus manuel + bonus automatique (armure + équipement + ascendance) */
export function calcThresholdsDetail(c, ctx = {}) {
  const level = Math.max(1, Number(c?.level) || 1);
  const prof = Math.max(1, Number(c?.proficiency) || 1);
  const mods = ctx.equipMods || computeEquipmentModifiers(c, ctx);
  const bareBones = isUnarmored(c) && hasBareBonesActive(c);
  const bbBase = bareBones ? bareBonesBaseThresholds(level) : null;
  const baseMajor = bbBase ? bbBase.major : (Number(c?.armorCard?.baseMajor) || 0);
  const baseSevere = bbBase ? bbBase.severe : (Number(c?.armorCard?.baseSevere) || 0);
  const manualBonus = Number(c?.thresholds?.bonus) || 0;
  const ab = armorBonusForChar(c, { ...ctx, equipMods: mods });
  const parts = [...ab.parts];
  let equipThresh = 0;
  if (mods.thresholdsBonus) {
    equipThresh += mods.thresholdsBonus;
    parts.push(`Équipement (+${mods.thresholdsBonus})`);
  }
  const severeOnlyBonus = mods.severeThresholdBonus || 0;
  if (severeOnlyBonus) {
    parts.push(`Intrépide (+${severeOnlyBonus} Grave)`);
  }
  let ancestryBonus = 0;
  if (hasAncestryAbility(c, 'Shell', 'Carapace')) {
    ancestryBonus += prof;
    parts.push(`Carapace (+${prof})`);
  }
  if (hasAncestryAbility(c, 'Stoneskin', 'Peau de pierre')) {
    ancestryBonus += 1;
    parts.push('Peau de pierre (+1)');
  }
  const autoBonus = ab.bonus + equipThresh + ancestryBonus;
  const totalBonus = manualBonus + autoBonus;
  return {
    major: baseMajor + level + totalBonus,
    severe: baseSevere + level + totalBonus + severeOnlyBonus,
    baseMajor,
    baseSevere,
    bareBones,
    autoBonus,
    severeOnlyBonus,
    autoParts: parts,
  };
}

export function calcThresholds(c, ctx = {}) {
  const { major, severe } = calcThresholdsDetail(c, ctx);
  return { major, severe };
}

/* Classification des dégâts reçus selon le SRD 2.0 (p. 50) :
   - <= 0 : 0 PV
   - < Majeur : Mineurs (1 PV)
   - >= Majeur et < Grave : Majeurs (2 PV)
   - >= Grave : Graves (3 PV) ; règle optionnelle Massifs >= 2 * Grave : 4 PV */
export function classifyDamage(dmg, major, severe, { massiveRule = false } = {}) {
  const amount = Math.floor(Number(dmg) || 0);
  if (amount <= 0) return { level: 0, label: 'Aucun', hp: 0 };
  if (massiveRule && severe > 0 && amount >= severe * 2) {
    return { level: 4, label: 'Massifs', hp: 4 };
  }
  if (amount >= severe) return { level: 3, label: 'Graves', hp: 3 };
  if (amount >= major) return { level: 2, label: 'Majeurs', hp: 2 };
  return { level: 1, label: 'Mineurs', hp: 1 };
}

/* Calcul complet avec dépense éventuelle de 1 emplacement d'armure (réduit la gravité d'un palier).
   Les dégâts directs ne peuvent pas être réduits par l'armure. */
export function computeDamageApplication({
  dmg,
  major,
  severe,
  useArmor = false,
  armorAvailable = 0,
  direct = false,
  massiveRule = false,
}) {
  const base = classifyDamage(dmg, major, severe, { massiveRule });
  if (base.hp === 0) {
    return { base, finalLevel: 0, finalLabel: 'Aucun', hpMarked: 0, armorSpent: 0 };
  }
  const canSpendArmor = !!useArmor && !direct && armorAvailable > 0;
  const armorSpent = canSpendArmor ? 1 : 0;
  const finalLevel = canSpendArmor ? Math.max(0, base.level - 1) : base.level;
  const labels = ['Aucun (absorbé)', 'Mineurs', 'Majeurs', 'Graves', 'Massifs'];
  return {
    base,
    finalLevel,
    finalLabel: labels[finalLevel] || 'Mineurs',
    hpMarked: finalLevel,
    armorSpent,
  };
}

export function parseDiceNotation(notation) {
  const clean = String(notation || '1d6').replace(/\s+/g, '');
  const modMatch = clean.match(/([+-]\d+)$/);
  const mod = modMatch ? parseInt(modMatch[1], 10) : 0;
  const dicePart = modMatch ? clean.slice(0, -modMatch[1].length) : clean;
  const m = dicePart.match(/^(\d*)d(\d+)$/i);
  return {
    clean,
    dicePart,
    qty: m ? (parseInt(m[1], 10) || 1) : 1,
    sides: m ? (parseInt(m[2], 10) || 6) : 6,
    mod,
  };
}

/* Calcul de dégâts selon le SRD 2.0 :
   - Normal : N dX + bonus fixe (N = Maîtrise bornée 1..6)
   - Succès critique : max des dés de dégâts (N × X) + jet normal (N dX) + bonus fixe (non doublé) */
export function calcDamageSpec(proficiency, dice = 'd6', dmgBonus = 0, { crit = false } = {}) {
  const qty = Math.max(1, Math.min(6, parseInt(proficiency, 10) || 1));
  const sides = Math.max(2, parseInt(String(dice || 'd6').replace(/^d/i, ''), 10) || 6);
  const flatBonus = parseInt(dmgBonus, 10) || 0;
  const critMax = crit ? qty * sides : 0;
  const diceOnlyNotation = `${qty}d${sides}`;
  const normalNotation = flatBonus
    ? `${diceOnlyNotation}${flatBonus > 0 ? '+' + flatBonus : flatBonus}`
    : diceOnlyNotation;
  const fullNotation = crit
    ? `${diceOnlyNotation}+${critMax}${flatBonus ? (flatBonus > 0 ? '+' + flatBonus : flatBonus) : ''}`
    : normalNotation;
  return {
    qty,
    sides,
    flatBonus,
    crit: !!crit,
    critMax,
    diceOnlyNotation,
    normalNotation,
    fullNotation,
  };
}

/* Points de combat recommandés pour un affrontement (SRD 2.0) */
export const ADVERSARY_POINT_COST = {
  minion: 1,    /* par groupe de Sbires = taille du groupe de PJ */
  social: 1,
  support: 1,
  horde: 2,
  ranged: 2,
  skulk: 2,
  standard: 2,
  leader: 3,
  bruiser: 4,
  solo: 5,
};

export function calcEncounterBudget(pcCount, adj = {}) {
  const pcs = Math.max(1, Math.min(10, parseInt(pcCount, 10) || 4));
  let total = (3 * pcs) + 2;
  if (adj.easier) total -= 1;
  if (adj.twoSolos) total -= 2;
  if (adj.extraDmg) total -= 2;
  if (adj.lowerTier) total += 1;
  if (adj.noHeavy) total += 1;
  if (adj.harder) total += 2;
  return Math.max(1, total);
}

export function calcEncounterSpent(entries = [], pcCount = 4) {
  const pcs = Math.max(1, Math.min(10, parseInt(pcCount, 10) || 4));
  let minions = 0;
  let total = 0;
  for (const e of entries) {
    const count = Math.max(1, parseInt(e.qty, 10) || 1);
    /* SRD 2.0 : les Sbires coûtent 1 point par groupe égal à la taille du groupe de PJ,
       pas 1 point par instance. On cumule donc toutes les instances puis on arrondit au groupe. */
    if (e.type === 'minion') { minions += count; continue; }
    total += (ADVERSARY_POINT_COST[e.type] ?? 2) * count;
  }
  if (minions) total += Math.ceil(minions / pcs);
  return total;
}

const NESTED_PLAIN_KEYS = ['traits', 'hp', 'stress', 'hope', 'thresholds', 'armorSlots', 'armorCard', 'goldTrack'];
const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_WEAPON_DICE = new Set(['d4', 'd6', 'd8', 'd10', 'd12']);
const SAFE_PORTRAIT_RE = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

export const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const clampNum = (v, fallback, min, max) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

export function stripUnsafeKeys(val, depth = 0) {
  if (depth > 16) return null;
  if (Array.isArray(val)) return val.map(v => stripUnsafeKeys(v, depth + 1));
  if (!isPlainObject(val)) return val;
  const out = {};
  for (const k of Object.keys(val)) {
    if (UNSAFE_OBJECT_KEYS.has(k)) continue;
    out[k] = stripUnsafeKeys(val[k], depth + 1);
  }
  return out;
}

export function sanitizePortrait(val) {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > 2 * 1024 * 1024) return '';
  return SAFE_PORTRAIT_RE.test(trimmed) ? trimmed : '';
}

export function sanitizeId(val, fallback = '') {
  if (typeof val !== 'string') return fallback;
  const s = val.trim();
  return SAFE_ID_RE.test(s) ? s : fallback;
}

function sanitizeModifiers(m) {
  if (!isPlainObject(m)) return null;
  const out = {};
  if (m.evasion !== undefined) out.evasion = clampNum(m.evasion, 0, -10, 10);
  if (isPlainObject(m.traits)) {
    const tr = {};
    for (const k of TRAIT_KEYS) {
      if (m.traits[k] !== undefined) tr[k] = clampNum(m.traits[k], 0, -10, 10);
    }
    if (Object.keys(tr).length) out.traits = tr;
  }
  if (m.spellcastRoll !== undefined) out.spellcastRoll = clampNum(m.spellcastRoll, 0, -10, 10);
  if (m.maxHandDelta !== undefined) out.maxHandDelta = clampNum(m.maxHandDelta, 0, -5, 5);
  if (m.armorScore !== undefined) out.armorScore = clampNum(m.armorScore, 0, -10, 12);
  if (m.armorScorePresence) out.armorScorePresence = true;
  if (m.thresholdTierBonus) out.thresholdTierBonus = true;
  if (m.thresholdSpellcastBonus) out.thresholdSpellcastBonus = true;
  if (m.thresholdFreeSlotsBonus) out.thresholdFreeSlotsBonus = true;
  if (m.thresholdLastSlotBonus !== undefined) out.thresholdLastSlotBonus = clampNum(m.thresholdLastSlotBonus, 0, 0, 10);
  if (m.attackBonus !== undefined) out.attackBonus = clampNum(m.attackBonus, 0, -10, 10);
  if (m.primaryAttackBonus !== undefined) out.primaryAttackBonus = clampNum(m.primaryAttackBonus, 0, -10, 10);
  if (m.primaryMeleeDamage !== undefined) out.primaryMeleeDamage = clampNum(m.primaryMeleeDamage, 0, -10, 10);
  if (m.thresholdsBonus !== undefined) out.thresholdsBonus = clampNum(m.thresholdsBonus, 0, -10, 20);
  if (m.severeThresholdBonus !== undefined) out.severeThresholdBonus = clampNum(m.severeThresholdBonus, 0, -10, 20);
  if (m.damageLevelBonus) out.damageLevelBonus = true;
  if (m.damageAgilityBonus) out.damageAgilityBonus = true;
  if (m.maxPresence !== undefined) out.maxPresence = clampNum(m.maxPresence, 0, -9, 9);
  return Object.keys(out).length ? out : null;
}

function sanitizeWeapon(w) {
  const dice = typeof w.dice === 'string' && ALLOWED_WEAPON_DICE.has(w.dice.toLowerCase()) ? w.dice.toLowerCase() : 'd6';
  const trait = typeof w.trait === 'string' && TRAIT_KEYS.includes(w.trait) ? w.trait : 'agility';
  const mods = sanitizeModifiers(w.modifiers);
  return {
    uid: sanitizeId(w.uid) || ('w' + Math.random().toString(36).slice(2, 10)),
    compendiumId: typeof w.compendiumId === 'string' ? w.compendiumId.slice(0, 120) : null,
    name: typeof w.name === 'string' ? w.name.slice(0, 160) : '',
    trait,
    range: typeof w.range === 'string' ? w.range.slice(0, 80) : '',
    dice,
    dmgBonus: clampNum(w.dmgBonus, 0, -20, 50),
    dmgType: w.dmgType === 'mag' ? 'mag' : 'phy',
    feature: typeof w.feature === 'string' ? w.feature.slice(0, 1200) : '',
    hands: w.hands === 'two' ? 'two' : 'one',
    state: w.state === 'inventory' ? 'inventory' : 'active',
    primary: Boolean(w.primary),
    secondary: Boolean(w.secondary) && !Boolean(w.primary),
    ...(mods ? { modifiers: mods } : {}),
    ...(w.customName ? { customName: true } : {}),
    ...(w.customStats ? { customStats: true } : {}),
    ...(w.customFeature ? { customFeature: true } : {}),
  };
}

function sanitizeInventoryItem(it) {
  const out = {
    name: typeof it.name === 'string' ? it.name.slice(0, 160) : '',
    qty: clampNum(it.qty, 1, 0, 999),
  };
  if (typeof it.desc === 'string' && it.desc) out.desc = it.desc.slice(0, 2000);
  if (typeof it.itemId === 'string' && it.itemId) out.itemId = it.itemId.slice(0, 120);
  if (typeof it.type === 'string' && it.type) out.type = it.type.slice(0, 60);
  return out;
}

function sanitizeCompanion(comp) {
  if (!isPlainObject(comp)) return null;
  const dice = typeof comp.dice === 'string' && ALLOWED_WEAPON_DICE.has(comp.dice.toLowerCase()) ? comp.dice.toLowerCase() : 'd6';
  const ups = (Array.isArray(comp.upgrades) ? comp.upgrades : []).filter(x => typeof x === 'string').slice(0, 20);
  const stMax = clampNum(comp.stress?.max, 3, 1, 8);
  const effStMax = Math.max(1, Math.min(12, stMax + ups.filter(u => u === 'resilient').length));
  const stCur = clampNum(comp.stress?.current, 0, 0, effStMax);
  const exps = (Array.isArray(comp.experiences) ? comp.experiences : [])
    .filter(isPlainObject)
    .slice(0, 8)
    .map(e => ({ name: typeof e.name === 'string' ? e.name.slice(0, 120) : '', mod: clampNum(e.mod, 2, -9, 9) }));
  return {
    name: typeof comp.name === 'string' ? comp.name.slice(0, 120) : '',
    species: typeof comp.species === 'string' ? comp.species.slice(0, 120) : '',
    evasion: clampNum(comp.evasion, 10, 1, 30),
    dice,
    range: typeof comp.range === 'string' ? comp.range.slice(0, 80) : 'Mêlée',
    dmgType: comp.dmgType === 'mag' ? 'mag' : 'phy',
    attackName: typeof comp.attackName === 'string' ? comp.attackName.slice(0, 120) : '',
    stress: { max: stMax, current: stCur },
    experiences: exps,
    upgrades: ups,
  };
}

function sanitizeBeastform(bf) {
  if (!isPlainObject(bf) || typeof bf.id !== 'string' || !bf.id.trim()) return null;
  const out = {
    id: bf.id.slice(0, 120),
    fr: typeof bf.fr === 'string' ? bf.fr.slice(0, 160) : '',
  };
  if (typeof bf.baseId === 'string' && bf.baseId) out.baseId = bf.baseId.slice(0, 120);
  if (Array.isArray(bf.baseIds)) {
    const cleanIds = bf.baseIds.filter(x => typeof x === 'string' && x.trim()).slice(0, 3).map(x => x.slice(0, 120));
    if (cleanIds.length) out.baseIds = cleanIds;
  }
  if (typeof bf.trait === 'string' && TRAIT_KEYS.includes(bf.trait)) out.trait = bf.trait;
  if (Array.isArray(bf.advantages)) {
    const cleanAdv = bf.advantages.filter(x => typeof x === 'string' && x.trim()).slice(0, 6).map(x => x.slice(0, 160));
    if (cleanAdv.length) out.advantages = cleanAdv;
  }
  if (Array.isArray(bf.features)) {
    const cleanFeats = bf.features
      .filter(f => isPlainObject(f) && typeof f.name === 'string')
      .slice(0, 4)
      .map(f => ({ name: f.name.slice(0, 160), desc: typeof f.desc === 'string' ? f.desc.slice(0, 2000) : '' }));
    if (cleanFeats.length) out.features = cleanFeats;
  }
  return out;
}

const EXTRA_CHAR_KEYS = ['className', 'subclassName', 'hopeAbility', 'multiclassClassId', 'multiclassSubclassId', 'multiclassSubId', 'multiclassSpellcastTrait', 'multiclassTier', 'transformationId', 'gold'];

function sanitizeAncestry(anc) {
  if (!isPlainObject(anc)) return null;
  const abilities = (Array.isArray(anc.abilities) ? anc.abilities : [])
    .filter(isPlainObject)
    .slice(0, 6)
    .map(ab => ({
      ...(typeof ab.fr === 'string' ? { fr: ab.fr.slice(0, 160) } : {}),
      ...(typeof ab.en === 'string' ? { en: ab.en.slice(0, 160) } : {}),
      ...(typeof ab.desc === 'string' ? { desc: ab.desc.slice(0, 2000) } : {}),
    }));
  return {
    id: typeof anc.id === 'string' ? anc.id.slice(0, 160) : '',
    fr: typeof anc.fr === 'string' ? anc.fr.slice(0, 160) : '',
    abilities,
  };
}

function sanitizeCommunity(com) {
  if (!isPlainObject(com)) return null;
  let ability = '';
  if (typeof com.ability === 'string') {
    ability = com.ability.slice(0, 2000);
  } else if (isPlainObject(com.ability)) {
    ability = {
      ...(typeof com.ability.fr === 'string' ? { fr: com.ability.fr.slice(0, 160) } : {}),
      ...(typeof com.ability.en === 'string' ? { en: com.ability.en.slice(0, 160) } : {}),
      ...(typeof com.ability.desc === 'string' ? { desc: com.ability.desc.slice(0, 2000) } : {}),
    };
  }
  return {
    id: typeof com.id === 'string' ? com.id.slice(0, 120) : '',
    fr: typeof com.fr === 'string' ? com.fr.slice(0, 160) : '',
    ability,
  };
}

function sanitizeMixedAncestry(ma) {
  if (!isPlainObject(ma)) return null;
  if (typeof ma.primaryId !== 'string' || typeof ma.secondaryId !== 'string') return null;
  return {
    primaryId: ma.primaryId.slice(0, 120),
    secondaryId: ma.secondaryId.slice(0, 120),
    firstFrom: ma.firstFrom === 2 ? 2 : 1,
  };
}

function sanitizeTierUses(tu) {
  const out = {};
  if (!isPlainObject(tu)) return out;
  for (const [tierKey, opts] of Object.entries(tu)) {
    if (!/^[1-4]$/.test(tierKey) || UNSAFE_OBJECT_KEYS.has(tierKey) || !isPlainObject(opts)) continue;
    const cleanOpts = {};
    for (const [optKey, cnt] of Object.entries(opts)) {
      if (UNSAFE_OBJECT_KEYS.has(optKey)) continue;
      const n = clampNum(cnt, 0, 0, 10);
      if (n > 0) cleanOpts[optKey.slice(0, 60)] = Math.trunc(n);
    }
    if (Object.keys(cleanOpts).length) out[tierKey.slice(0, 16)] = cleanOpts;
  }
  return out;
}

export function sanitizeCharacter(rawObj, blankTemplate) {
  const src = isPlainObject(rawObj) ? stripUnsafeKeys(rawObj) : {};
  const allowedKeys = new Set([...Object.keys(blankTemplate), ...EXTRA_CHAR_KEYS]);
  const obj = {};
  for (const k of Object.keys(src)) {
    if (allowedKeys.has(k)) obj[k] = src[k];
  }
  /* Anciens modèles : hp/stress n'avaient pas encore active/unlocked. */
  const hadHpActive = isPlainObject(obj.hp) && obj.hp.active !== undefined;
  const hadStressActive = isPlainObject(obj.stress) && obj.stress.active !== undefined;
  for (const k of Object.keys(blankTemplate)) {
    const tmplVal = blankTemplate[k];
    if (obj[k] === undefined || obj[k] === null) {
      if (tmplVal !== null) obj[k] = structuredCloneSafe(tmplVal);
      else if (obj[k] === undefined) obj[k] = null;
    } else if (NESTED_PLAIN_KEYS.includes(k) && tmplVal && typeof tmplVal === 'object' && !Array.isArray(tmplVal)) {
      if (typeof obj[k] !== 'object' || Array.isArray(obj[k])) {
        obj[k] = structuredCloneSafe(tmplVal);
      } else {
        for (const subK of Object.keys(tmplVal)) {
          if (obj[k][subK] === undefined || obj[k][subK] === null) {
            obj[k][subK] = structuredCloneSafe(tmplVal[subK]);
          }
        }
      }
    }
  }
  if (!Array.isArray(obj.conditions)) obj.conditions = [];
  if (!Array.isArray(obj.experiences)) obj.experiences = structuredCloneSafe(blankTemplate.experiences || []);
  if (!Array.isArray(obj.weapons)) obj.weapons = [];
  if (!Array.isArray(obj.inventory)) obj.inventory = [];
  if (!Array.isArray(obj.domainCards)) obj.domainCards = [];
  if (!Array.isArray(obj.journal)) obj.journal = [];
  if (!Array.isArray(obj.traitMarks)) obj.traitMarks = [];
  if (!Array.isArray(obj.extraDomains)) obj.extraDomains = [];
  if (!isPlainObject(obj.cardUses)) obj.cardUses = {};
  if (!isPlainObject(obj.cardTokens)) obj.cardTokens = {};
  if (!isPlainObject(obj.subcardTaken)) obj.subcardTaken = {};
  if (!isPlainObject(obj.tierUses)) obj.tierUses = {};
  if (!isPlainObject(obj.backgroundAnswers)) obj.backgroundAnswers = {};

  obj.id = sanitizeId(obj.id, sanitizeId(blankTemplate.id, 'c' + Math.random().toString(36).slice(2, 10)));
  obj.createdAt = clampNum(obj.createdAt, Date.now(), 0, Number.MAX_SAFE_INTEGER);
  obj.updatedAt = clampNum(obj.updatedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER);

  /* Normalisation des types : un JSON importé peut contenir des chaînes,
     des tableaux ou des null à la place des nombres attendus par les vues. */
  for (const k of ['name', 'pronouns', 'heritage', 'subclassText', 'transformation', 'transformationId', 'classFeature', 'hopeFeature', 'notes', 'className']) {
    if (typeof obj[k] !== 'string') obj[k] = typeof obj[k] === 'number' ? String(obj[k]) : '';
  }
  obj.portrait = sanitizePortrait(obj.portrait);
  for (const k of ['classId', 'subclassId', 'multiclassClassId', 'multiclassSubclassId', 'multiclassSubId', 'multiclassSpellcastTrait', 'primaryWeaponId', 'secondaryWeaponId', 'armorId']) {
    if (obj[k] !== null && obj[k] !== undefined) {
      obj[k] = typeof obj[k] === 'string' ? obj[k].slice(0, 120) : null;
    }
  }
  if (obj.multiclassSpellcastTrait && !TRAIT_KEYS.includes(obj.multiclassSpellcastTrait)) {
    obj.multiclassSpellcastTrait = null;
  }
  obj.level = clampNum(obj.level, 1, 1, 10);
  obj.proficiency = clampNum(obj.proficiency, 1, 1, 6);
  obj.evasion = clampNum(obj.evasion, 10, 0, 30);
  const lightBonus = Array.isArray(obj.companion?.upgrades)
    ? obj.companion.upgrades.filter(u => u === 'light').length
    : 0;
  const maxHopeSlots = 6 + Math.min(6, lightBonus);
  obj.scars = clampNum(obj.scars, 0, 0, maxHopeSlots);
  obj.shortRestsSinceLong = clampNum(obj.shortRestsSinceLong, 0, 0, 99);
  obj.subcardCount = clampNum(obj.subcardCount, 0, 0, 6);
  obj.multiclassed = Boolean(obj.multiclassed);
  obj.multiclassTier = (obj.multiclassTier === null || obj.multiclassTier === undefined || obj.multiclassTier === '')
    ? null
    : clampNum(obj.multiclassTier, 3, 2, 4);
  obj.customClassFeature = Boolean(obj.customClassFeature);

  if (!isPlainObject(obj.traits)) obj.traits = {};
  for (const k of TRAIT_KEYS) obj.traits[k] = clampNum(obj.traits[k], 0, -9, 9);

  const groups = {
    hp: { max: [6, 0, 12], current: [6, 0, 12], active: [6, 0, 12], unlocked: [0, 0, 12] },
    stress: { max: [6, 0, 12], current: [0, 0, 12], active: [6, 0, 12], unlocked: [0, 0, 12] },
    hope: { max: [6, 0, 6], current: [2, 0, maxHopeSlots] },
    armorSlots: { max: [12, 0, 12], used: [0, 0, 12] },
    thresholds: { bonus: [0, -9, 20] },
    goldTrack: { handfuls: [0, 0, 10], bags: [0, 0, 10], chests: [0, 0, 1] },
  };
  for (const [group, fields] of Object.entries(groups)) {
    const tpl = isPlainObject(blankTemplate[group]) ? blankTemplate[group] : {};
    const cur = isPlainObject(obj[group]) ? obj[group] : {};
    obj[group] = { ...tpl, ...cur };
    for (const [field, [fallback, min, max]] of Object.entries(fields)) {
      obj[group][field] = clampNum(obj[group][field], fallback, min, max);
    }
  }
  obj.armorSlots.max = 12;
  if (!hadHpActive) {
    obj.hp.active = clampNum(obj.hp.max, 6, 0, 12);
    obj.hp.unlocked = 0;
  }
  if (!hadStressActive) {
    obj.stress.active = clampNum(obj.stress.max, 6, 0, 12);
    obj.stress.unlocked = 0;
  }
  const armorTpl = isPlainObject(blankTemplate.armorCard) ? blankTemplate.armorCard : {};
  const arMods = isPlainObject(obj.armorCard) ? sanitizeModifiers(obj.armorCard.modifiers) : null;
  obj.armorCard = {
    ...armorTpl,
    ...(isPlainObject(obj.armorCard) ? {
      compendiumId: typeof obj.armorCard.compendiumId === 'string' ? obj.armorCard.compendiumId.slice(0, 120) : null,
      name: typeof obj.armorCard.name === 'string' ? obj.armorCard.name : '',
      baseScore: clampNum(obj.armorCard.baseScore, 0, 0, 12),
      baseMajor: clampNum(obj.armorCard.baseMajor, 0, 0, 40),
      baseSevere: clampNum(obj.armorCard.baseSevere, 0, 0, 60),
      feature: typeof obj.armorCard.feature === 'string' ? obj.armorCard.feature : '',
      ...(arMods ? { modifiers: arMods } : {}),
      ...(obj.armorCard.customName ? { customName: true } : {}),
      ...(obj.armorCard.customStats ? { customStats: true } : {}),
      ...(obj.armorCard.customFeature ? { customFeature: true } : {}),
    } : {}),
  };
  obj.hp.unlocked = Math.min(obj.hp.unlocked, 12 - obj.hp.active);
  obj.stress.unlocked = Math.min(obj.stress.unlocked, 12 - obj.stress.active);
  obj.hp.current = Math.min(obj.hp.current, obj.hp.active + obj.hp.unlocked);
  obj.stress.current = Math.min(obj.stress.current, obj.stress.active + obj.stress.unlocked);
  obj.hope.current = Math.min(obj.hope.current, obj.hope.max + Math.min(6, lightBonus));

  obj.experiences = (Array.isArray(obj.experiences) ? obj.experiences : [])
    .filter(isPlainObject)
    .map(e => ({ name: typeof e.name === 'string' ? e.name : '', mod: clampNum(e.mod, 2, -9, 9) }));
  while (obj.experiences.length < 2) obj.experiences.push({ name: '', mod: 2 });

  obj.weapons = (Array.isArray(obj.weapons) ? obj.weapons : []).filter(isPlainObject).map(sanitizeWeapon);
  obj.inventory = (Array.isArray(obj.inventory) ? obj.inventory : []).filter(isPlainObject).map(sanitizeInventoryItem);
  obj.domainCards = (Array.isArray(obj.domainCards) ? obj.domainCards : [])
    .filter(x => isPlainObject(x) && typeof x.cardId === 'string' && x.cardId.trim())
    .map(x => ({
      cardId: x.cardId.slice(0, 120),
      ...(x.inHand !== undefined ? { inHand: Boolean(x.inHand) } : {}),
    }));
  obj.journal = (Array.isArray(obj.journal) ? obj.journal : [])
    .filter(isPlainObject)
    .map(j => ({
      date: typeof j.date === 'string' ? j.date.slice(0, 80) : '',
      text: typeof j.text === 'string' ? j.text.slice(0, 10000) : '',
    }));
  obj.conditions = (Array.isArray(obj.conditions) ? obj.conditions : []).filter(x => typeof x === 'string').map(x => x.slice(0, 80));
  obj.traitMarks = (Array.isArray(obj.traitMarks) ? obj.traitMarks : []).filter(x => typeof x === 'string').map(x => x.slice(0, 40));
  obj.extraDomains = (Array.isArray(obj.extraDomains) ? obj.extraDomains : []).filter(x => typeof x === 'string').map(x => x.slice(0, 80));
  obj.ancestry = sanitizeAncestry(obj.ancestry);
  obj.community = sanitizeCommunity(obj.community);
  obj.mixedAncestry = sanitizeMixedAncestry(obj.mixedAncestry);
  obj.companion = sanitizeCompanion(obj.companion);
  obj.beastform = sanitizeBeastform(obj.beastform);

  const cleanBoolMap = (m) => {
    const out = {};
    if (!isPlainObject(m)) return out;
    for (const [k, v] of Object.entries(m)) {
      if (!UNSAFE_OBJECT_KEYS.has(k)) out[k.slice(0, 160)] = Boolean(v);
    }
    return out;
  };
  const cleanIntMap = (m, min, max) => {
    const out = {};
    if (!isPlainObject(m)) return out;
    for (const [k, v] of Object.entries(m)) {
      if (!UNSAFE_OBJECT_KEYS.has(k)) out[k.slice(0, 160)] = clampNum(v, 0, min, max);
    }
    return out;
  };
  const cleanStrMap = (m) => {
    const out = {};
    if (!isPlainObject(m)) return out;
    for (const [k, v] of Object.entries(m)) {
      if (!UNSAFE_OBJECT_KEYS.has(k) && typeof v === 'string') out[k.slice(0, 80)] = v.slice(0, 5000);
    }
    return out;
  };
  obj.cardUses = cleanBoolMap(obj.cardUses);
  obj.subcardTaken = cleanBoolMap(obj.subcardTaken);
  obj.tierUses = sanitizeTierUses(obj.tierUses);
  obj.cardTokens = cleanIntMap(obj.cardTokens, 0, 20);
  obj.backgroundAnswers = cleanStrMap(obj.backgroundAnswers);

  if (obj.hopeAbility !== undefined && obj.hopeAbility !== null) {
    if (typeof obj.hopeAbility === 'string') obj.hopeAbility = obj.hopeAbility.slice(0, 200);
    else if (isPlainObject(obj.hopeAbility)) {
      obj.hopeAbility = {
        name: typeof obj.hopeAbility.name === 'string' ? obj.hopeAbility.name.slice(0, 200) : '',
        desc: typeof obj.hopeAbility.desc === 'string' ? obj.hopeAbility.desc.slice(0, 2000) : '',
      };
    } else obj.hopeAbility = '';
  }
  return obj;
}

function structuredCloneSafe(val) {
  return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
}
