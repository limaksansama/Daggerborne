/* Migration et synchronisation d'un personnage vers le modèle « feuille officielle ».
   Extrait de js/views/sheet.js, où cette fonction pesait ~290 lignes pour 15 paramètres :
   elle réécrit les libellés SRD du personnage à chaque rendu, y compris lors d'un simple
   changement de langue. Module sans DOM, donc testable comme rules.js. */
import { t, getLang, L } from './i18n.js';
import { uid, saveChar } from './core.js';
import { unlockedSubclassFeatures, tierOf, BEASTBOUND_SUBCLASS_ID, isPermanentVaultCard } from './rules.js';

export function migrate(c, weapons, armors, subclasses, classes, generalItems = [], ancestries = [], communities = [], classesFr = [], classesEn = [], subclassesFr = [], subclassesEn = [], ancestriesFr = [], ancestriesEn = [], generalItemsFr = [], transformations = [], transformationsFr = []) {
  let dirty = false;
  if (!c.className && c.classId && classes) {
    const cl = classes.find(x => x.id === c.classId);
    if (cl) { c.className = cl.fr; dirty = true; }
  }
  if ((!c.hopeAbility || typeof c.hopeAbility === 'string') && c.classId && classes) {
    const cl = classes.find(x => x.id === c.classId);
    if (cl?.hopeAbility) {
      c.hopeAbility = { name: cl.hopeAbility, desc: cl.hopeDesc || '' };
      dirty = true;
    }
  }
  if (!Array.isArray(c.conditions)) { c.conditions = []; dirty = true; }
  if (!c.cardUses || typeof c.cardUses !== 'object') { c.cardUses = {}; dirty = true; }
  if (!c.cardTokens || typeof c.cardTokens !== 'object') { c.cardTokens = {}; dirty = true; }
  if (typeof c.shortRestsSinceLong !== 'number') { c.shortRestsSinceLong = 0; dirty = true; }
  if (typeof c.scars !== 'number') { c.scars = 0; dirty = true; }
  const maxScars = 6 + (Array.isArray(c.companion?.upgrades) ? c.companion.upgrades.filter(u => u === 'light').length : 0);
  c.scars = Math.max(0, Math.min(maxScars, c.scars));
  const subMatch = subclasses?.find(s => s.id === c.subclassId);
  const mcSubId = c.multiclassSubclassId || c.multiclassSubId;
  const mcSubMatch = mcSubId ? subclasses?.find(s => s.id === mcSubId) : null;
  if ((c.subclassId === BEASTBOUND_SUBCLASS_ID || subMatch?.en === 'Beastbound' || mcSubId === BEASTBOUND_SUBCLASS_ID || mcSubMatch?.en === 'Beastbound') && !c.companion) {
    c.companion = {
      name: t('sheetCompanion'), species: 'Louveteau / Faucon / Lynx…', evasion: 10,
      dice: 'd6', range: 'Mêlée', dmgType: 'phy', attackName: 'Attaque coordonnée',
      stress: { max: 3, current: 0 },
      experiences: [{ name: 'Pistage', mod: 2 }, { name: 'Protection', mod: 2 }],
      upgrades: [],
    };
    dirty = true;
  }
  /* undefined OU chaîne vide : les personnages créés avant le fix arrivaient avec
     heritage/subclassText définis mais vides (le wizard ne les remplissait pas) */
  if (!c.heritage && c.ancestry?.fr) { c.heritage = c.ancestry.fr; dirty = true; }
  if (!c.subclassText) {
    /* subclassName manque sur les très vieux personnages : retrouver via subclassId */
    const subName = c.subclassName
      || subclasses?.find(s => s.id === c.subclassId)?.fr || '';
    if (subName) { c.subclassText = subName; dirty = true; }
  }
  if (c.transformation === undefined) { c.transformation = ''; dirty = true; }
  if (c.transformationId === undefined) { c.transformationId = ''; dirty = true; }
  if (c.multiclassed && !c.multiclassTier) {
    const mcEntry = Object.entries(c.tierUses || {}).find(([, u]) => (u?.multiclass || 0) > 0);
    c.multiclassTier = mcEntry ? Number(mcEntry[0]) : (tierOf(c.level) >= 3 ? tierOf(c.level) : 3);
    dirty = true;
  }
  if (c.multiclassSubId && !c.multiclassSubclassId) {
    c.multiclassSubclassId = c.multiclassSubId;
    dirty = true;
  }
  if (c.multiclassed && !c.multiclassSpellcastTrait) {
    const inferredSc = subMatch?.spellcastTrait && !mcSubMatch?.spellcastTrait
      ? subMatch.spellcastTrait
      : (!subMatch?.spellcastTrait && mcSubMatch?.spellcastTrait ? mcSubMatch.spellcastTrait : null);
    if (inferredSc) { c.multiclassSpellcastTrait = inferredSc; dirty = true; }
  }
  if (c.portrait === undefined) { c.portrait = ''; dirty = true; }
  if (!Array.isArray(c.experiences)) { c.experiences = []; dirty = true; }
  while (c.experiences.length < 5) { c.experiences.push({ name: '', mod: 2 }); dirty = true; }
  if (c.hp.active === undefined) { c.hp.active = c.hp.max || 6; c.hp.unlocked = 0; dirty = true; }
  if (c.stress.active === undefined) { c.stress.active = c.stress.max || 6; c.stress.unlocked = 0; dirty = true; }
  if (c.hope.max !== 6) { c.hope.max = 6; dirty = true; }
  const effHopeCap = Math.max(0, 6 - (c.scars || 0));
  if (c.hope.current > effHopeCap) { c.hope.current = effHopeCap; dirty = true; }
  if (c.hopeFeature === undefined) {
    c.hopeFeature = c.hopeAbility ? `✦ ${c.hopeAbility.name} — ${c.hopeAbility.desc}` : '';
    dirty = true;
  }
  if (c.classFeature === undefined) { c.classFeature = ''; dirty = true; }
  /* Pré-remplissage & synchronisation SRD 2.0 : aptitudes de classe + carte de Fondation de sous-classe.
     Respecte les modifications libres du joueur (c.customClassFeature === true). */
  const clForFeat = classes?.find(x => x.id === c.classId);
  if (subMatch?.features?.length) {
    const takenCount = Object.values(c.subcardTaken || {}).filter(Boolean).length;
    const minSubcards = Math.min(3, 1 + takenCount);
    if ((c.subcardCount || 0) < minSubcards) { c.subcardCount = minSubcards; dirty = true; }
  }
  if (!c.customClassFeature && (clForFeat?.features?.length || subMatch?.features?.length || c.multiclassed)) {
    const classFeatNames = new Set([
      ...(clForFeat?.features || []).map(f => f.name),
      ...(classesFr?.find(x => x.id === c.classId)?.features || []).map(f => f.name),
      ...(classesEn?.find(x => x.id === c.classId)?.features || []).map(f => f.name),
    ].filter(Boolean));
    const subCards = Math.max(1, Math.min(3, c.subcardCount || 1));
    const subFeatNames = new Set([
      ...(subMatch?.features || []).map(f => f.name),
      ...(subclassesFr?.find(s => s.id === c.subclassId)?.features || []).map(f => f.name),
      ...(subclassesEn?.find(s => s.id === c.subclassId)?.features || []).map(f => f.name),
      ...(mcSubMatch?.features || []).map(f => f.name),
      ...(subclassesFr?.find(s => s.id === mcSubId)?.features || []).map(f => f.name),
      ...(subclassesEn?.find(s => s.id === mcSubId)?.features || []).map(f => f.name),
    ].filter(Boolean));
    const mcFr = c.multiclassClassId ? classesFr?.find(x => x.id === c.multiclassClassId) : null;
    const mcEn = c.multiclassClassId ? classesEn?.find(x => x.id === c.multiclassClassId) : null;
    const mcCur = c.multiclassClassId ? classes?.find(x => x.id === c.multiclassClassId) : null;
    const mcHeaders = new Set([
      mcFr ? `〔Multiclassage〕 ${mcFr.fr}` : '',
      mcEn ? `〔Multiclassage〕 ${mcEn.fr}` : '',
      mcEn ? `〔Multiclass〕 ${mcEn.fr}` : '',
    ].filter(Boolean));
    const blocks = String(c.classFeature || '')
      .replace(/\n+(?=[•✦〔] )/g, '\n\n')
      .replace(/\n+(?=〔(?:Multiclassage|Multiclass)〕)/g, '\n\n')
      .split(/\n{2,}/)
      .map(s => s.trim())
      .filter(Boolean);
    const remaining = blocks.filter(block => {
      const isClassBlock = [...classFeatNames].some(name => block.startsWith(`• ${name} —`));
      const isSubBlock = [...subFeatNames].some(name => block.startsWith(`✦ ${name} —`));
      const isMcBlock = [...mcHeaders].some(hdr => block.startsWith(hdr));
      return !isClassBlock && !isSubBlock && !isMcBlock;
    });
    const desiredClassBlocks = (clForFeat?.features || []).map(f => `• ${f.name} — ${f.desc}`);
    const desiredSubBlocks = unlockedSubclassFeatures(subMatch, subCards).map(f => `✦ ${f.name} — ${f.desc}`);
    const desiredMcBlocks = [];
    if (c.multiclassed && mcCur) {
      const mcPrefix = getLang() === 'en' ? '〔Multiclass〕' : '〔Multiclassage〕';
      const mcFeats = (mcCur.features || []).map(f => `✦ ${f.name} — ${f.desc}`);
      const mcSubFeats = mcSubMatch ? unlockedSubclassFeatures(mcSubMatch, 1).map(f => `✦ ${f.name} — ${f.desc}`) : [];
      const mcLines = [...mcFeats, ...mcSubFeats].join('\n');
      desiredMcBlocks.push(`${mcPrefix} ${mcCur.fr}${mcLines ? '\n' + mcLines : ''}`);
    }
    const nextClassFeature = [...desiredClassBlocks, ...desiredSubBlocks, ...desiredMcBlocks, ...remaining].join('\n\n');
    if (nextClassFeature !== c.classFeature) {
      c.classFeature = nextClassFeature;
      dirty = true;
    }
  }
  if (!Array.isArray(c.weapons)) {
    const mk = (id, extra) => {
      const w = weapons.find(x => x.id === id);
      if (!w) return null;
      return {
        uid: uid(), compendiumId: w.id, name: w.fr, trait: w.trait, range: w.range,
        dice: w.dice, dmgBonus: w.dmgBonus || 0, dmgType: w.dmgType, feature: w.desc || '',
        hands: w.burden === 'twoHanded' ? 'two' : 'one',
        state: 'active', primary: false, secondary: false,
        ...(w.modifiers ? { modifiers: w.modifiers } : {}),
        ...extra,
      };
    };
    c.weapons = [
      c.primaryWeaponId ? mk(c.primaryWeaponId, { primary: true }) : null,
      c.secondaryWeaponId ? mk(c.secondaryWeaponId, { secondary: true }) : null,
    ].filter(Boolean);
    dirty = true;
  } else {
    for (const w of c.weapons) {
      if (!w.compendiumId) continue;
      const def = weapons.find(x => x.id === w.compendiumId);
      if (!def) continue;
      if (w.dmgBonus === undefined) { w.dmgBonus = def.dmgBonus || 0; dirty = true; }
      if (!w.feature && def.desc) { w.feature = def.desc; dirty = true; }
      if (!w.customFeature && def.modifiers && JSON.stringify(w.modifiers || null) !== JSON.stringify(def.modifiers)) {
        w.modifiers = def.modifiers;
        dirty = true;
      }
    }
  }
  if (!c.armorCard) {
    const ar = armors.find(a => a.id === c.armorId);
    c.armorCard = ar
      ? { compendiumId: ar.id, name: ar.fr, baseScore: ar.armorScore, baseMajor: ar.major, baseSevere: ar.severe, feature: ar.desc || '', ...(ar.modifiers ? { modifiers: ar.modifiers } : {}) }
      : { compendiumId: null, name: '', baseScore: 0, baseMajor: 0, baseSevere: 0, feature: '' };
    dirty = true;
  } else if (c.armorCard.compendiumId && !c.armorCard.feature && !c.armorCard.customFeature) {
    const ar = armors.find(a => a.id === c.armorCard.compendiumId);
    if (ar?.desc) { c.armorCard.feature = ar.desc; dirty = true; }
  }
  if (!c.thresholds || c.thresholds.bonus === undefined) {
    const oldBonus = (c.thresholds?.major ?? 0) - c.level - (c.armorCard?.baseMajor || 0);
    c.thresholds = { bonus: Number.isFinite(oldBonus) ? oldBonus : 0 };
    dirty = true;
  }
  for (const dc of c.domainCards || []) {
    if (isPermanentVaultCard(dc.cardId) && dc.inHand !== false) {
      dc.inHand = false;
      dirty = true;
    }
  }
  if (!c.armorSlots || c.armorSlots.max !== 12) {
    c.armorSlots = { max: 12, used: Math.min(c.armorSlots?.used || 0, 12) };
    dirty = true;
  }
  if (!c.goldTrack) { c.goldTrack = { handfuls: c.gold || 0, bags: 0, chests: 0 }; dirty = true; }
  if (c.traitMarks === undefined) { c.traitMarks = []; dirty = true; }
  if (c.subcardTaken === undefined) { c.subcardTaken = {}; dirty = true; }
  if (c.goldTrack.chests > 1) { c.goldTrack.bags += (c.goldTrack.chests - 1) * 10; c.goldTrack.chests = 1; dirty = true; }
  /* SRD 2.0 : 12 emplacements de PV et de Stress au maximum (anciens personnages inclus). */
  if (c.hp.active > 12) { c.hp.active = 12; dirty = true; }
  if (c.hp.unlocked > Math.max(0, 12 - c.hp.active)) { c.hp.unlocked = Math.max(0, 12 - c.hp.active); dirty = true; }
  if (c.stress.active > 12) { c.stress.active = 12; dirty = true; }
  if (c.stress.unlocked > Math.max(0, 12 - c.stress.active)) { c.stress.unlocked = Math.max(0, 12 - c.stress.active); dirty = true; }
  const hpMax = c.hp.active + c.hp.unlocked;
  if (c.hp.max !== hpMax) { c.hp.max = hpMax; c.hp.current = Math.min(c.hp.current, hpMax); dirty = true; }
  const stMax = c.stress.active + c.stress.unlocked;
  if (c.stress.max !== stMax) { c.stress.max = stMax; c.stress.current = Math.min(c.stress.current, stMax); dirty = true; }

  /* Re-localisation des libellés standards après un changement de langue.
     Les noms saisis par le joueur (armes/armures personnalisées, notes) ne sont jamais touchés. */
  const clDef = classes?.find(x => x.id === c.classId);
  if (clDef) {
    if (c.className !== clDef.fr) { c.className = clDef.fr; dirty = true; }
    if (clDef.hopeAbility) {
      const hope = { name: clDef.hopeAbility, desc: clDef.hopeDesc || '' };
      if (c.hopeAbility?.name !== hope.name || c.hopeAbility?.desc !== hope.desc) { c.hopeAbility = hope; dirty = true; }
    }
  }
  const subDef = subclasses?.find(x => x.id === c.subclassId);
  if (subDef?.fr) {
    const defaultSubclass = !c.subclassText || c.subclassText === c.subclassName;
    if (defaultSubclass && c.subclassText !== subDef.fr) { c.subclassText = subDef.fr; dirty = true; }
    if (c.subclassName !== subDef.fr) { c.subclassName = subDef.fr; dirty = true; }
  }
  if (c.mixedAncestry?.primaryId && c.mixedAncestry?.secondaryId) {
    const a1 = ancestries?.find(x => x.id === c.mixedAncestry.primaryId);
    const a2 = ancestries?.find(x => x.id === c.mixedAncestry.secondaryId);
    if (a1 && a2) {
      const primary = c.mixedAncestry.firstFrom === 2 ? a2 : a1;
      const secondary = c.mixedAncestry.firstFrom === 2 ? a1 : a2;
      const nextAbilities = [primary.abilities?.[0], secondary.abilities?.[1]].filter(Boolean);
      const a1Fr = ancestriesFr?.find(x => x.id === a1.id);
      const a2Fr = ancestriesFr?.find(x => x.id === a2.id);
      const a1En = ancestriesEn?.find(x => x.id === a1.id);
      const a2En = ancestriesEn?.find(x => x.id === a2.id);
      const autoFr = a1Fr && a2Fr ? `${a1Fr.fr}-${a2Fr.fr}` : '';
      const autoEn = a1En && a2En ? `${a1En.fr}-${a2En.fr}` : '';
      const defaultMixedName = !c.ancestry?.fr || c.ancestry.fr === autoFr || c.ancestry.fr === autoEn;
      const nextName = defaultMixedName ? `${a1.fr}-${a2.fr}` : c.ancestry.fr;
      const sameAbilities = JSON.stringify(c.ancestry?.abilities || []) === JSON.stringify(nextAbilities);
      if (c.ancestry?.fr !== nextName || !sameAbilities) {
        const defaultHeritage = !c.heritage || c.heritage === c.ancestry?.fr || c.heritage === autoFr || c.heritage === autoEn;
        c.ancestry = { id: `${a1.id}+${a2.id}`, fr: nextName, abilities: nextAbilities };
        if (defaultHeritage) c.heritage = nextName;
        dirty = true;
      }
    }
  } else {
    const ancDef = ancestries?.find(x => x.id === c.ancestry?.id);
    if (ancDef) {
      const sameAbilities = JSON.stringify(c.ancestry?.abilities || []) === JSON.stringify(ancDef.abilities || []);
      if (c.ancestry?.fr !== ancDef.fr || !sameAbilities) {
        const defaultHeritage = !c.heritage || c.heritage === c.ancestry?.fr;
        c.ancestry = { ...c.ancestry, fr: ancDef.fr, abilities: ancDef.abilities };
        if (defaultHeritage) c.heritage = ancDef.fr;
        dirty = true;
      }
    }
  }
  const comDef = communities?.find(x => x.id === c.community?.id);
  if (comDef && (c.community?.fr !== comDef.fr || JSON.stringify(c.community?.ability || null) !== JSON.stringify(comDef.ability || null))) {
    c.community = { ...c.community, fr: comDef.fr, ability: comDef.ability };
    dirty = true;
  }
  if (transformations?.length) {
    let trDef = c.transformationId ? transformations.find(x => x.id === c.transformationId) : null;
    if (!trDef && c.transformation) {
      const trRaw = c.transformation.trim().toLowerCase();
      trDef = transformations.find(x =>
        x.id.toLowerCase() === trRaw || x.fr.toLowerCase() === trRaw || x.en.toLowerCase() === trRaw
      ) || null;
      if (!trDef && transformationsFr?.length) {
        const frMatch = transformationsFr.find(x => x.fr.toLowerCase() === trRaw || x.en.toLowerCase() === trRaw);
        if (frMatch) trDef = transformations.find(x => x.id === frMatch.id) || null;
      }
      if (trDef && c.transformationId !== trDef.id) { c.transformationId = trDef.id; dirty = true; }
    }
    if (trDef && c.transformation !== trDef.fr) {
      c.transformation = trDef.fr;
      dirty = true;
    }
  }
  if (c.armorCard?.compendiumId) {
    const ar = armors.find(x => x.id === c.armorCard.compendiumId);
    if (ar) {
      /* Les champs modifiés par le joueur priment sur les valeurs SRD. */
      const mods = !c.armorCard.customFeature && ar.modifiers ? ar.modifiers : (c.armorCard.customFeature ? undefined : c.armorCard.modifiers);
      const next = {
        compendiumId: ar.id,
        name: c.armorCard.customName ? c.armorCard.name : ar.fr,
        baseScore: c.armorCard.customStats ? c.armorCard.baseScore : ar.armorScore,
        baseMajor: c.armorCard.customStats ? c.armorCard.baseMajor : ar.major,
        baseSevere: c.armorCard.customStats ? c.armorCard.baseSevere : ar.severe,
        feature: c.armorCard.customFeature ? c.armorCard.feature : (ar.desc || ''),
        ...(mods ? { modifiers: mods } : {}),
        customName: !!c.armorCard.customName,
        customStats: !!c.armorCard.customStats,
        customFeature: !!c.armorCard.customFeature,
      };
      if (JSON.stringify(c.armorCard) !== JSON.stringify(next)) { c.armorCard = next; dirty = true; }
    }
  }
  for (const w of c.weapons || []) {
    if (!w.compendiumId) {
      const range = L(w.range || '');
      if (range !== w.range) { w.range = range; dirty = true; }
      continue;
    }
    const def = weapons.find(x => x.id === w.compendiumId);
    if (!def) continue;
    const next = { name: def.fr, trait: def.trait, range: def.range, dice: def.dice, dmgBonus: def.dmgBonus || 0, feature: def.desc || '' };
    for (const [k, v] of Object.entries(next)) {
      if ((k === 'name' && w.customName) || (k === 'feature' && w.customFeature)) continue;
      if (w.customStats && k !== 'name' && k !== 'feature') continue;
      if (w[k] !== v) { w[k] = v; dirty = true; }
    }
  }
  for (const it of c.inventory || []) {
    let g = it.itemId ? generalItems?.find(x => x.id === it.itemId) : null;
    if (!g && it.name) {
      const frMatch = generalItemsFr?.find(x => x.fr === it.name || x.en === it.name);
      g = (frMatch ? generalItems?.find(x => x.id === frMatch.id) : null) || generalItems?.find(x => x.fr === it.name || x.en === it.name);
      if (g && !it.itemId) { it.itemId = g.id; dirty = true; }
    }
    if (!g) continue;
    const name = g.fr;
    const desc = getLang() === 'en' ? (g.descEn || g.desc || g.descFr || it.desc) : (g.descFr || g.desc || g.descEn || it.desc);
    if (it.name !== name || it.desc !== desc) { it.name = name; it.desc = desc; dirty = true; }
  }
  if (c.companion) {
    const setDefault = (key, fr, en) => {
      const cur = typeof c.companion[key] === 'string' ? c.companion[key].toLowerCase() : '';
      if (cur === fr.toLowerCase() || cur === en.toLowerCase()) {
        const next = getLang() === 'en' ? en : fr;
        if (c.companion[key] !== next) { c.companion[key] = next; dirty = true; }
      }
    };
    setDefault('name', 'Compagnon animal', 'Animal Companion');
    setDefault('species', 'Louveteau / Faucon / Lynx…', 'Wolfling / Falcon / Lynx…');
    setDefault('attackName', 'Attaque coordonnée', 'Coordinated Attack');
    setDefault('range', 'Mêlée', 'Melee');
    const expDefaults = [['Pistage', 'Tracking'], ['Protection', 'Protection']];
    (c.companion.experiences || []).forEach((e, i) => {
      const [fr, en] = expDefaults[i] || [];
      if (fr && (e.name === fr || e.name === en)) {
        const next = getLang() === 'en' ? en : fr;
        if (e.name !== next) { e.name = next; dirty = true; }
      }
    });
  }
  if (dirty) saveChar(c);
}
