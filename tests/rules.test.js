import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  tierOf,
  formatSigned,
  formatBonus,
  formatAtkBonus,
  nextDieStep,
  multiclassDomainCap,
  calcThresholds,
  calcThresholdsDetail,
  armorThresholdBonus,
  equipmentPenalty,
  classifyDamage,
  computeDamageApplication,
  parseDiceNotation,
  calcDamageSpec,
  calcEncounterBudget,
  calcEncounterSpent,
  sanitizeCharacter,
  unlockedSubclassFeatures,
  calcArmorScore,
  hasAncestryAbility,
  BARE_BONES_CARD_ID,
  VITALITY_CARD_ID,
  isPermanentVaultCard,
  hasBareBonesActive,
  computeEquipmentModifiers,
  resolveWeaponCombatStats,
  calcMaxLoadout,
  calcCompanionStats,
  hasSpellcast,
  resolveSpellcastValue,
  resolveBeastform,
} from '../js/rules.js';
import { newCharacter, addToHand, sanitizeEncounterInst, sanitizeEncounter, sanitizeSavedEncounter, sanitizeSavedEncounters, MAX_SAVED_ENCOUNTERS } from '../js/core.js';
import { migrate } from '../js/character-migrate.js';
import { withTimeout } from '../js/dice3d.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

test('tierOf maps levels 1..10 to SRD 2.0 tiers 1..4', () => {
  assert.equal(tierOf(1), 1);
  assert.equal(tierOf(2), 2);
  assert.equal(tierOf(4), 2);
  assert.equal(tierOf(5), 3);
  assert.equal(tierOf(7), 3);
  assert.equal(tierOf(8), 4);
  assert.equal(tierOf(10), 4);
});

test('formatSigned, formatBonus, formatAtkBonus and nextDieStep behave consistently', () => {
  assert.equal(formatSigned(2), '+2');
  assert.equal(formatSigned(0), '+0');
  assert.equal(formatSigned(-1), '-1');
  assert.equal(formatBonus(3), '+3');
  assert.equal(formatBonus(0), '');
  assert.equal(formatBonus(-2), '-2');
  assert.equal(formatAtkBonus('+3'), '+3');
  assert.equal(formatAtkBonus('-1'), '-1');
  assert.equal(formatAtkBonus(0), '+0');
  assert.equal(formatAtkBonus(4), '+4');
  assert.equal(formatAtkBonus(null), '');
  assert.equal(formatAtkBonus(''), '');
  assert.equal(nextDieStep('d4'), 'd6');
  assert.equal(nextDieStep('d6'), 'd8');
  assert.equal(nextDieStep('d8'), 'd10');
  assert.equal(nextDieStep('d10'), 'd12');
  assert.equal(nextDieStep('d12'), 'd12');
  assert.equal(nextDieStep('unknown'), 'd8');
});

test('multiclassDomainCap equals ceil(level / 2)', () => {
  assert.equal(multiclassDomainCap(1), 1);
  assert.equal(multiclassDomainCap(5), 3);
  assert.equal(multiclassDomainCap(6), 3);
  assert.equal(multiclassDomainCap(7), 4);
  assert.equal(multiclassDomainCap(10), 5);
});

test('calcThresholds sums base armor thresholds, level, and aptitude bonus', () => {
  const c = {
    level: 3,
    armorCard: { baseMajor: 7, baseSevere: 15 },
    thresholds: { bonus: 2 },
  };
  assert.deepEqual(calcThresholds(c), { major: 12, severe: 20 });
});

test('classifyDamage handles zero, minor, major, severe, and massive damage rule', () => {
  assert.deepEqual(classifyDamage(0, 8, 16), { level: 0, label: 'Aucun', hp: 0 });
  assert.deepEqual(classifyDamage(-3, 8, 16), { level: 0, label: 'Aucun', hp: 0 });
  assert.deepEqual(classifyDamage(7, 8, 16), { level: 1, label: 'Mineurs', hp: 1 });
  assert.deepEqual(classifyDamage(8, 8, 16), { level: 2, label: 'Majeurs', hp: 2 });
  assert.deepEqual(classifyDamage(15, 8, 16), { level: 2, label: 'Majeurs', hp: 2 });
  assert.deepEqual(classifyDamage(16, 8, 16), { level: 3, label: 'Graves', hp: 3 });
  assert.deepEqual(classifyDamage(32, 8, 16, { massiveRule: false }), { level: 3, label: 'Graves', hp: 3 });
  assert.deepEqual(classifyDamage(32, 8, 16, { massiveRule: true }), { level: 4, label: 'Massifs', hp: 4 });
});

test('computeDamageApplication applies armor slot reduction unless direct or unavailable', () => {
  const absorbMinor = computeDamageApplication({ dmg: 5, major: 8, severe: 16, useArmor: true, armorAvailable: 2 });
  assert.equal(absorbMinor.hpMarked, 0);
  assert.equal(absorbMinor.armorSpent, 1);

  const reduceMajor = computeDamageApplication({ dmg: 12, major: 8, severe: 16, useArmor: true, armorAvailable: 1 });
  assert.equal(reduceMajor.hpMarked, 1);
  assert.equal(reduceMajor.finalLabel, 'Mineurs');
  assert.equal(reduceMajor.armorSpent, 1);

  const noArmor = computeDamageApplication({ dmg: 12, major: 8, severe: 16, useArmor: true, armorAvailable: 0 });
  assert.equal(noArmor.hpMarked, 2);
  assert.equal(noArmor.armorSpent, 0);

  const direct = computeDamageApplication({ dmg: 18, major: 8, severe: 16, useArmor: true, armorAvailable: 3, direct: true });
  assert.equal(direct.hpMarked, 3);
  assert.equal(direct.armorSpent, 0);

  const massiveReduced = computeDamageApplication({ dmg: 40, major: 8, severe: 16, useArmor: true, armorAvailable: 1, massiveRule: true });
  assert.equal(massiveReduced.hpMarked, 3);
  assert.equal(massiveReduced.finalLabel, 'Graves');
  assert.equal(massiveReduced.armorSpent, 1);
});

test('parseDiceNotation parses standard and modified notations', () => {
  assert.deepEqual(parseDiceNotation('2d6 + 3'), {
    clean: '2d6+3',
    dicePart: '2d6',
    qty: 2,
    sides: 6,
    mod: 3,
  });
  assert.deepEqual(parseDiceNotation('d10-1'), {
    clean: 'd10-1',
    dicePart: 'd10',
    qty: 1,
    sides: 10,
    mod: -1,
  });
});

test('calcDamageSpec implements SRD 2.0 normal and critical damage formulas without doubling flat bonuses', () => {
  const norm = calcDamageSpec(2, 'd8', 1);
  assert.deepEqual(norm, {
    qty: 2,
    sides: 8,
    flatBonus: 1,
    crit: false,
    critMax: 0,
    diceOnlyNotation: '2d8',
    normalNotation: '2d8+1',
    fullNotation: '2d8+1',
  });

  const crit = calcDamageSpec(2, 'd8', 1, { crit: true });
  assert.deepEqual(crit, {
    qty: 2,
    sides: 8,
    flatBonus: 1,
    crit: true,
    critMax: 16,
    diceOnlyNotation: '2d8',
    normalNotation: '2d8+1',
    fullNotation: '2d8+16+1',
  });

  const negCrit = calcDamageSpec(3, 'd6', -1, { crit: true });
  assert.equal(negCrit.critMax, 18);
  assert.equal(negCrit.fullNotation, '3d6+18-1');

  assert.equal(calcDamageSpec(0, 'd10', 0, { crit: true }).qty, 1);
  assert.equal(calcDamageSpec(9, 'd10', 0, { crit: true }).critMax, 60);
});

test('calcEncounterBudget and calcEncounterSpent match SRD 2.0 combat points', () => {
  assert.equal(calcEncounterBudget(4), 14);
  assert.equal(calcEncounterBudget(5, { harder: true }), 19);
  assert.equal(calcEncounterBudget(3, { easier: true, twoSolos: true }), 8);
  assert.equal(
    calcEncounterSpent([
      { type: 'solo', qty: 1 },
      { type: 'minion', qty: 2 },
      { type: 'standard', qty: 2 },
    ], 4),
    5 + 1 + 4
  );
  /* SRD 2.0 : 1 point par groupe de Sbires égal à la taille du groupe de PJ. */
  assert.equal(calcEncounterSpent([{ type: 'minion', qty: 4 }], 4), 1);
  assert.equal(calcEncounterSpent([{ type: 'minion', qty: 5 }], 4), 2);
  assert.equal(calcEncounterSpent([{ type: 'minion', qty: 8 }], 4), 2);
});

test('sanitizeCharacter deeply fills nested SRD fields without overwriting existing ones', () => {
  const template = {
    name: '',
    traits: { agility: 0, strength: 0, finesse: 0, instinct: 0, presence: 0, knowledge: 0 },
    hp: { max: 6, current: 6, active: 6, unlocked: 0 },
    stress: { max: 6, current: 0, active: 6, unlocked: 0 },
    hope: { max: 6, current: 2 },
    goldTrack: { handfuls: 0, bags: 0, chests: 0 },
    thresholds: { bonus: 0 },
    armorSlots: { max: 12, used: 0 },
    armorCard: { compendiumId: null, name: '', baseScore: 0, baseMajor: 0, baseSevere: 0, feature: '' },
    experiences: [{ name: '', mod: 2 }],
    scars: 0,
    conditions: [],
    cardUses: {},
    cardTokens: {},
    shortRestsSinceLong: 0,
  };
  const legacy = {
    name: 'Kairos',
    hp: { current: 4 },
    traits: { agility: 2 },
    goldTrack: { handfuls: 5 },
  };
  const result = sanitizeCharacter(legacy, template);
  assert.equal(result.name, 'Kairos');
  assert.equal(result.hp.current, 4);
  assert.equal(result.hp.max, 6);
  assert.equal(result.hp.active, 6);
  assert.equal(result.traits.agility, 2);
  assert.equal(result.traits.knowledge, 0);
  assert.equal(result.goldTrack.handfuls, 5);
  assert.equal(result.goldTrack.bags, 0);
  assert.equal(result.armorCard.baseScore, 0);
  assert.equal(result.scars, 0);
  assert.deepEqual(result.conditions, []);
  assert.deepEqual(result.cardUses, {});
  assert.deepEqual(result.cardTokens, {});
  assert.deepEqual(result.extraDomains, []);
  assert.deepEqual(result.traitMarks, []);
  assert.deepEqual(result.backgroundAnswers, {});
  assert.equal(result.shortRestsSinceLong, 0);
});

test('All data/*.json datasets are valid and cross-references resolve', () => {
  const classes = readJson('data/classes.json');
  const subclasses = readJson('data/subclasses.json');
  const domains = readJson('data/domains.json');
  const domainCards = readJson('data/domainCards.json');
  const ancestries = readJson('data/ancestries.json');
  const communities = readJson('data/communities.json');
  const weapons = readJson('data/weapons.json');
  const armors = readJson('data/armors.json');
  const generalItems = readJson('data/generalItems.json');
  const adversaries = readJson('data/adversaries.json');
  const environments = readJson('data/environments.json');
  const beastforms = readJson('data/beastforms.json');
  const transformations = readJson('data/transformations.json');

  assert.equal(classes.length, 13);
  assert.equal(subclasses.length, 26);
  assert.equal(ancestries.length, 24);
  assert.equal(communities.length, 15);
  assert.equal(domainCards.length, 210);
  assert.equal(weapons.length, 400);
  assert.equal(armors.length, 85);
  assert.equal(generalItems.length, 246);
  assert.equal(adversaries.length, 264);
  assert.equal(environments.length, 47);
  assert.equal(beastforms.length, 24);
  assert.equal(transformations.length, 6);

  const classIds = new Set(classes.map(c => c.id));
  const domainKeys = new Set(Object.keys(domains));

  for (const cl of classes) {
    assert.ok(cl.id && cl.fr, `Invalid class: ${cl?.id}`);
    for (const d of cl.domains) {
      assert.ok(domainKeys.has(d), `Unknown domain ${d} in class ${cl.fr}`);
    }
  }
  for (const s of subclasses) {
    assert.ok(s.id && s.fr, `Invalid subclass: ${s?.id}`);
    assert.ok(classIds.has(s.classId), `Orphaned subclass ${s.fr} (${s.classId})`);
  }
  for (const card of domainCards) {
    assert.ok(card.id && card.fr, `Invalid card: ${card?.id}`);
    assert.ok(domainKeys.has(card.domain), `Unknown domain ${card.domain} in card ${card.fr}`);
  }
  for (const list of [ancestries, communities, weapons, armors, generalItems, adversaries, environments, beastforms, transformations]) {
    const ids = new Set();
    for (const item of list) {
      assert.ok(item.id && (item.fr || item.en), `Missing id/name in ${JSON.stringify(item).slice(0, 60)}`);
      assert.ok(!ids.has(item.id), `Duplicate id: ${item.id}`);
      ids.add(item.id);
    }
  }
});

test('Every local asset listed in sw.js exists on disk', () => {
  const swText = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const matches = [...swText.matchAll(/'(\.\/[^']+)'/g)].map(m => m[1]);
  assert.ok(matches.length > 50, 'Expected precached asset list in sw.js');
  for (const rel of matches) {
    const clean = rel.replace(/^\.\//, '');
    assert.ok(fs.existsSync(path.join(ROOT, clean)), `Missing sw.js precache file: ${clean}`);
  }
});

/* ---- armorThresholdBonus : features d'armure SRD 2.0 accordant des bonus de seuils ---- */

test('armorThresholdBonus: Enchantée (Mage Robes) = trait d\'Incantation', () => {
  const r = armorThresholdBonus({ feature: 'Enchantée : Bonus aux seuils de dégâts égal à votre trait d\'Incantation.', spellcastValue: 2, tier: 1, armorMax: 0, armorUsed: 0 });
  assert.equal(r.bonus, 2);
  assert.deepEqual(r.parts, ['Incantation']);
});

test('armorThresholdBonus: Enchanted (EN) détection bilingue', () => {
  const r = armorThresholdBonus({ feature: 'Enchanted: Gain a bonus to your damage thresholds equal to your Spellcast trait.', spellcastValue: 3, tier: 1 });
  assert.equal(r.bonus, 3);
});

test('armorThresholdBonus: Éclatante (Coffinwood) = emplacements libres', () => {
  const r = armorThresholdBonus({ feature: 'Éclatante : Bonus aux seuils de dégâts égal à vos emplacements d\'armure non cochés.', armorMax: 3, armorUsed: 1 });
  assert.equal(r.bonus, 2);
  // tous cochés → 0
  const r2 = armorThresholdBonus({ feature: 'Éclatante : ...', armorMax: 3, armorUsed: 3 });
  assert.equal(r2.bonus, 0);
});

test('armorThresholdBonus: Splintering (EN) = unused armor slots', () => {
  const r = armorThresholdBonus({ feature: 'Splintering: Gain a bonus to your damage thresholds equal to your unmarked Armor Slots.', armorMax: 4, armorUsed: 0 });
  assert.equal(r.bonus, 4);
});

test('armorThresholdBonus: Harmonisée (Rune-Forged) = palier', () => {
  const r = armorThresholdBonus({ feature: 'Harmonisée :Votre maximum ... bonus aux seuils de dégâts égal à votre palier.', tier: 3 });
  assert.equal(r.bonus, 3);
});

test('armorThresholdBonus: Renforcée (Irontree) = +2 seulement au dernier emplacement coché', () => {
  const f = 'Renforcée : Lorsque vous cochez votre dernier emplacement d\'armure, augmentez vos seuils de dégâts de +2.';
  assert.equal(armorThresholdBonus({ feature: f, armorMax: 3, armorUsed: 2 }).bonus, 0);
  assert.equal(armorThresholdBonus({ feature: f, armorMax: 3, armorUsed: 3 }).bonus, 2);
});

test('armorThresholdBonus: armure sans feature de seuils → 0', () => {
  const r = armorThresholdBonus({ feature: 'Protégée : Réduisez les dégâts magiques subis de votre Score d\'armure.', spellcastValue: 5, tier: 4, armorMax: 6, armorUsed: 0 });
  assert.equal(r.bonus, 0);
  assert.deepEqual(r.parts, []);
});

test('sanitizeCharacter: préserve les anciens PV max sans active/unlocked', () => {
  const out = sanitizeCharacter({ hp: { max: 8, current: 8 } }, newCharacter());
  assert.equal(out.hp.active, 8);
  assert.equal(out.hp.unlocked, 0);
  assert.equal(out.hp.current, 8);
});

test('sanitizeCharacter: neutralise les types invalides d’un import', () => {
  const out = sanitizeCharacter({
    name: 42,
    level: '99',
    proficiency: 'x',
    evasion: 'x',
    scars: '99',
    hp: { max: 'x', current: -1, active: 99, unlocked: '4' },
    stress: { current: 'x', max: 0 },
    hope: { current: 99 },
    traits: { agility: '2' },
    experiences: [null, { name: 42, mod: 'x' }],
    weapons: [null, 'oops'],
    inventory: [null],
    domainCards: [null, { cardId: 'card' }],
    journal: [null],
    conditions: [null, 'Caché'],
    cardUses: [],
  }, newCharacter());
  assert.equal(out.name, '42');
  assert.equal(out.level, 10);
  assert.equal(out.proficiency, 1);
  assert.equal(out.evasion, 10);
  assert.equal(out.scars, 6);
  assert.equal(out.weapons.length, 0);
  assert.equal(out.inventory.length, 0);
  assert.deepEqual(out.domainCards, [{ cardId: 'card' }]);
  assert.deepEqual(out.conditions, ['Caché']);
  assert.deepEqual(out.cardUses, {});
  assert.ok(out.hp.current >= 0 && out.hp.current <= 12);
});

test('sanitizeCharacter: bloque les portraits non sûrs, les clés prototype et normalise armes/compagnon/jetons', () => {
  const malicious = JSON.parse('{"name":"Test","id":"\\" onclick=\\"alert(1)","portrait":"javascript:alert(1)","__proto__":{"polluted":true},"weapons":[{"uid":"bad\\"id","dice":"d99<script>","trait":"invalid","dmgBonus":"999"}],"companion":{"evasion":"10\\" onfocus=\\"alert(1)","dice":"d8<img","stress":{"max":"99","current":"50"}},"cardTokens":{"c1":"<img src=x onerror=alert(1)>"}}');
  const out = sanitizeCharacter(malicious, newCharacter());
  assert.equal(({}).polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(out, '__proto__'), false);
  assert.equal(out.portrait, '');
  assert.ok(/^[a-zA-Z0-9_-]+$/.test(out.id));
  assert.equal(out.weapons[0].dice, 'd6');
  assert.equal(out.weapons[0].trait, 'agility');
  assert.ok(/^[a-zA-Z0-9_-]+$/.test(out.weapons[0].uid));
  assert.equal(out.companion.evasion, 10);
  assert.equal(out.companion.dice, 'd6');
  assert.equal(out.companion.stress.max, 8);
  assert.equal(out.companion.stress.current, 8);
  assert.equal(out.cardTokens.c1, 0);

  const svgPortrait = sanitizeCharacter({ portrait: 'data:image/svg+xml;base64,PHN2Zz4=' }, newCharacter());
  assert.equal(svgPortrait.portrait, '');

  const validPortrait = sanitizeCharacter({ portrait: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' }, newCharacter());
  assert.equal(validPortrait.portrait, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');
});

test('sanitizeCharacter: liste blanche supprime les clés inconnues et préserve tierUses + drapeaux custom', () => {
  const out = sanitizeCharacter({
    name: 'Lyra',
    arbitraryInjectedKey: 'should-be-stripped',
    __unexpectedObj: { a: 1 },
    className: 'Magicien',
    tierUses: { '2': { hitPointSlots: 1, bad: -5 }, badTier: { x: 2 } },
    weapons: [{
      uid: 'w1', name: 'Épée forgée', dice: 'd10', trait: 'strength', dmgBonus: 3,
      customName: true, customStats: true, customFeature: true,
    }],
    armorCard: {
      id: 'chainmail', name: 'Cotte runique', score: 4, thresholds: [8, 16],
      customName: true, customStats: true, customFeature: true,
    },
  }, newCharacter());

  assert.equal('arbitraryInjectedKey' in out, false);
  assert.equal('__unexpectedObj' in out, false);
  assert.equal(out.className, 'Magicien');
  assert.deepEqual(out.tierUses, { '2': { hitPointSlots: 1 } });
  assert.equal(out.weapons[0].customName, true);
  assert.equal(out.weapons[0].customStats, true);
  assert.equal(out.weapons[0].customFeature, true);
  assert.equal(out.armorCard.customName, true);
  assert.equal(out.armorCard.customStats, true);
  assert.equal(out.armorCard.customFeature, true);
});

test('equipmentPenalty: handles EN Bulky, FR Massive, Heavy, Very Heavy, and Cumbersome', () => {
  const enBulky = equipmentPenalty(['Bulky: −1 to Evasion; when you take Severe damage, you must mark a Stress.']);
  assert.equal(enBulky.evasion, -1);

  const frMassive = equipmentPenalty(['Massive : −1 en Évasion ; lorsque vous subissez des dégâts Graves, marquez 1 Stress.']);
  assert.equal(frMassive.evasion, -1);

  const combo = equipmentPenalty([
    'Very Heavy: −2 to Evasion; −1 to Agility',
    'Encombrante : −1 en Finesse.',
  ]);
  assert.equal(combo.evasion, -2);
  assert.equal(combo.agility, -1);
  assert.equal(combo.finesse, -1);
});

test('armorThresholdBonus & calcThresholds: negative Spellcast trait, multiclass Spellcast, and equipped-only gearPenalty', () => {
  const neg = armorThresholdBonus({
    feature: 'Enchanted: Gain a bonus to your damage thresholds equal to your Spellcast trait.',
    spellcastValue: -1,
    tier: 1,
  });
  assert.equal(neg.bonus, -1);

  const subclasses = [
    { id: 'sub-wiz', classId: 'cl-wiz', spellcastTrait: 'knowledge' },
    { id: 'sub-war', classId: 'cl-war', spellcastTrait: null },
  ];
  const charNeg = {
    level: 2,
    subclassId: 'sub-wiz',
    traits: { knowledge: -1, agility: 0, strength: 0, finesse: 0, instinct: 0, presence: 0 },
    armorCard: { baseScore: 3, baseMajor: 5, baseSevere: 11, feature: 'Enchanted: Gain a bonus to your damage thresholds equal to your Spellcast trait.' },
    armorSlots: { used: 0 },
    thresholds: { bonus: 1 },
    weapons: [],
  };
  assert.deepEqual(calcThresholds(charNeg, { subclasses }), { major: 7, severe: 13 });

  /* Warrior (no Spellcast) multiclassed into Wizard (+2 Knowledge), with unequipped Cumbersome weapon ignored */
  const charMc = {
    level: 5,
    subclassId: 'sub-war',
    multiclassed: true,
    multiclassClassId: 'cl-wiz',
    traits: { knowledge: 2, agility: 0, strength: 2, finesse: 1, instinct: 0, presence: 0 },
    armorCard: { baseScore: 4, baseMajor: 7, baseSevere: 17, feature: 'Enchantée : Bonus aux seuils de dégâts égal à votre trait d\'Incantation.' },
    armorSlots: { used: 0 },
    thresholds: { bonus: 0 },
    weapons: [
      { state: 'active', primary: false, secondary: false, feature: 'Cumbersome: −1 to Finesse' },
    ],
  };
  const detail = calcThresholdsDetail(charMc, { subclasses });
  assert.equal(detail.autoBonus, 2);
  assert.equal(detail.major, 14);
  assert.equal(detail.severe, 24);
});

test('unlockedSubclassFeatures groups multi-feature subclasses by rank across cards 1..3', () => {
  const subclasses = readJson('data/subclasses.json');
  const stalwart = subclasses.find(s => s.id === 'rKRxFBlkbh9cDK8K'); // [2, 2, 2]
  const nightwalker = subclasses.find(s => s.id === 'h161OSIK24Up4qNd'); // [1, 2, 2]
  const renewal = subclasses.find(s => s.id === 'xp0XMjYT85Q7E90o'); // [2, 2, 1]
  const beastbound = subclasses.find(s => s.id === 'TIUsIlTS1WkK5vr2'); // [1, 2, 2]
  assert.ok(stalwart && nightwalker && renewal && beastbound);

  assert.equal(unlockedSubclassFeatures(stalwart, 1).length, 2);
  assert.equal(unlockedSubclassFeatures(stalwart, 2).length, 4);
  assert.equal(unlockedSubclassFeatures(stalwart, 3).length, 6);
  assert.deepEqual(unlockedSubclassFeatures(stalwart, 3).map(f => f.rankIndex), [0, 0, 1, 1, 2, 2]);

  assert.equal(unlockedSubclassFeatures(nightwalker, 1).length, 1);
  assert.equal(unlockedSubclassFeatures(nightwalker, 2).length, 3);
  assert.equal(unlockedSubclassFeatures(nightwalker, 3).length, 5);
  assert.deepEqual(unlockedSubclassFeatures(nightwalker, 3).map(f => f.rankIndex), [0, 1, 1, 2, 2]);

  assert.equal(unlockedSubclassFeatures(renewal, 1).length, 2);
  assert.equal(unlockedSubclassFeatures(renewal, 2).length, 4);
  assert.equal(unlockedSubclassFeatures(renewal, 3).length, 5);
  assert.deepEqual(unlockedSubclassFeatures(renewal, 3).map(f => f.rankIndex), [0, 0, 1, 1, 2]);

  assert.equal(unlockedSubclassFeatures(beastbound, 1).length, 1);
  assert.equal(unlockedSubclassFeatures(beastbound, 2).length, 3);
  assert.equal(unlockedSubclassFeatures(beastbound, 3).length, 5);
});

test('Galapa Shell and Earthkin Stoneskin apply dynamic armor score and threshold bonuses', () => {
  const ancestriesFr = readJson('data/ancestries.json');
  const ancestriesEn = readJson('data/en/ancestries.json');
  const galapa = ancestriesFr.find(a => a.id === 'eZNG5Iv0yfbHs5CO');
  const earthkinEn = ancestriesEn.find(a => a.id === 'UfSkmzJu8trnSbJW');
  assert.ok(galapa && earthkinEn);

  /* Pure Galapa at proficiency 3 (+3 thresholds) */
  const galapaChar = {
    level: 5,
    proficiency: 3,
    ancestry: { id: galapa.id, fr: galapa.fr, abilities: galapa.abilities },
    armorCard: { baseScore: 3, baseMajor: 7, baseSevere: 15, feature: '' },
    armorSlots: { used: 0 },
    thresholds: { bonus: 0 },
  };
  assert.equal(hasAncestryAbility(galapaChar, 'Shell', 'Carapace'), true);
  assert.equal(calcArmorScore(galapaChar), 3);
  const gDetail = calcThresholdsDetail(galapaChar);
  assert.equal(gDetail.autoBonus, 3);
  assert.equal(gDetail.major, 15);
  assert.equal(gDetail.severe, 23);

  /* Mixed Earthkin (Stoneskin ability) with Splintering & Reinforced armor interaction */
  const stoneskinAb = earthkinEn.abilities.find(ab => ab.en === 'Stoneskin' || ab.fr === 'Stoneskin');
  assert.ok(stoneskinAb);
  const earthkinSplinter = {
    level: 2,
    proficiency: 1,
    ancestry: { id: 'mix', fr: 'Mixed', abilities: [stoneskinAb] },
    armorCard: {
      baseScore: 3,
      baseMajor: 5,
      baseSevere: 11,
      feature: 'Splintering: Gain a bonus to your damage thresholds equal to your unmarked Armor Slots.',
    },
    armorSlots: { used: 1 },
    thresholds: { bonus: 0 },
  };
  /* Base armor 3 + Stoneskin 1 = 4 score -> 3 unmarked slots -> +3 Splintering + 1 Stoneskin = +4 autoBonus */
  assert.equal(calcArmorScore(earthkinSplinter), 4);
  const eDetail = calcThresholdsDetail(earthkinSplinter);
  assert.equal(eDetail.autoBonus, 4);
  assert.equal(eDetail.major, 11);
  assert.equal(eDetail.severe, 17);

  /* Reinforced triggers on last slot (used === 4 with Stoneskin, not 3) */
  const earthkinReinforced = {
    ...earthkinSplinter,
    armorCard: {
      baseScore: 3,
      baseMajor: 5,
      baseSevere: 11,
      feature: "Renforcée : Lorsque vous cochez votre dernier emplacement d'armure, augmentez vos seuils de dégâts de +2.",
    },
    armorSlots: { used: 3 },
  };
  assert.equal(calcThresholdsDetail(earthkinReinforced).autoBonus, 1);
  earthkinReinforced.armorSlots.used = 4;
  assert.equal(calcThresholdsDetail(earthkinReinforced).autoBonus, 3);
});

test('sanitizeCharacter preserves multiclassTier and transformationId', () => {
  const out = sanitizeCharacter({
    name: 'Vex',
    multiclassTier: '3',
    transformationId: 'vampire',
  }, newCharacter());
  assert.equal(out.multiclassTier, 3);
  assert.equal(out.transformationId, 'vampire');

  const invalidMc = sanitizeCharacter({ multiclassTier: 1 }, newCharacter());
  assert.equal(invalidMc.multiclassTier, 2);
  assert.equal(sanitizeCharacter({}, newCharacter()).multiclassTier, null);
});

test('batch 4 rules: Bare Bones, Vitality permanent vault, and Attuned loadout cap', () => {
  /* Bare Bones active & unarmored across Tiers 1..4 */
  const c = newCharacter({
    level: 5, // Tier 3 -> 13/31
    traits: { strength: 2, agility: 0, finesse: 0, instinct: 0, presence: 0, knowledge: 0 },
    domainCards: [{ cardId: BARE_BONES_CARD_ID, inHand: true }],
  });
  assert.equal(hasBareBonesActive(c), true);
  assert.equal(calcArmorScore(c), 5); // 3 + Strength(2)
  const bbT3 = calcThresholdsDetail(c);
  assert.equal(bbT3.bareBones, true);
  assert.equal(bbT3.baseMajor, 13);
  assert.equal(bbT3.baseSevere, 31);
  assert.equal(bbT3.major, 18); // 13 + level 5
  assert.equal(bbT3.severe, 36); // 31 + level 5

  /* Wearing armor disables Bare Bones override */
  c.armorId = 'some-armor';
  c.armorCard = { compendiumId: 'some-armor', name: 'Gambeson', baseScore: 3, baseMajor: 5, baseSevere: 11, feature: '' };
  assert.equal(calcArmorScore(c), 3);
  assert.equal(calcThresholdsDetail(c).bareBones, false);

  /* Vitality permanently vaulted even when hand has room */
  assert.equal(isPermanentVaultCard(VITALITY_CARD_ID), true);
  const vitChar = newCharacter({ domainCards: [] });
  assert.equal(addToHand(vitChar, VITALITY_CARD_ID, 5), false);
  assert.deepEqual(vitChar.domainCards, [{ cardId: VITALITY_CARD_ID, inHand: false }]);

  /* Attuned armor reduces max loadout hand from 5 to 4 */
  const attunedChar = newCharacter({
    armorId: 'att',
    armorCard: { compendiumId: 'att', name: 'Rune-Forged', baseScore: 4, baseMajor: 8, baseSevere: 18, feature: 'Attuned', modifiers: { maxHandDelta: -1, thresholdTierBonus: true } },
    domainCards: [
      { cardId: 'c1', inHand: true },
      { cardId: 'c2', inHand: true },
      { cardId: 'c3', inHand: true },
      { cardId: 'c4', inHand: true },
    ],
  });
  assert.equal(calcMaxLoadout(attunedChar), 4);
  assert.equal(addToHand(attunedChar, 'c5', calcMaxLoadout(attunedChar)), false);
  assert.equal(attunedChar.domainCards.find(d => d.cardId === 'c5').inHand, false);
});

test('batch 4 rules: structured weapon/armor modifiers & Pompous/Reliable/Double Duty/Bonded/Sharpwing', () => {
  const c = newCharacter({
    level: 4,
    traits: { agility: 2, strength: 1, finesse: 0, instinct: 0, presence: 1, knowledge: 0 },
    armorId: 'arm-gilded',
    armorCard: {
      compendiumId: 'arm-gilded',
      name: 'Gilded Armor',
      baseScore: 4,
      baseMajor: 7,
      baseSevere: 16,
      feature: 'Gilded: +1 Presence',
      modifiers: { traits: { presence: 1 }, evasion: 1 },
    },
    weapons: [
      {
        uid: 'wp1', name: 'Broadblade', trait: 'agility', range: 'Mêlée', dice: 'd8', dmgBonus: 2, dmgType: 'phy',
        modifiers: { attackBonus: 1, damageLevelBonus: true, damageAgilityBonus: true },
        hands: 'one', state: 'active', primary: true, secondary: false,
      },
      {
        uid: 'ws1', name: 'Tower Shield', trait: 'strength', range: 'Mêlée', dice: 'd4', dmgBonus: 0, dmgType: 'phy',
        modifiers: { armorScore: 2, evasion: -1, primaryMeleeDamage: 1, primaryAttackBonus: 1 },
        hands: 'one', state: 'active', primary: false, secondary: true,
      },
      {
        uid: 'wpomp', name: 'Pompous Blade', trait: 'presence', range: 'Mêlée', dice: 'd8', dmgBonus: 0, dmgType: 'phy',
        modifiers: { maxPresence: 0 },
        hands: 'one', state: 'active', primary: false, secondary: false,
      },
    ],
  });
  const mods = computeEquipmentModifiers(c);
  assert.equal(mods.evasion, 0); // +1 armor - 1 shield
  assert.equal(mods.traits.presence, 1);
  assert.equal(calcArmorScore(c, { equipMods: mods }), 6); // 4 base + 2 shield

  const wpStats = resolveWeaponCombatStats(c, c.weapons[0], { equipMods: mods });
  // Agility 2 + Reliable(1) + secondary primaryAttackBonus(1) = +4
  assert.equal(wpStats.totalAtkMod, 4);
  // dmgBonus 2 + Bonded(level 4) + Sharpwing(Agility 2) + Double Duty primaryMeleeDamage(1) = 9
  assert.equal(wpStats.totalDmgBonus, 9);
  assert.equal(wpStats.pompousBlocked, false);

  const pompStats = resolveWeaponCombatStats(c, c.weapons[2], { equipMods: mods });
  assert.equal(pompStats.pompousBlocked, true); // effective presence is 1+1 = 2 > 0
});

test('batch 4 rules: companion stats start at 1 die and scale via upgrades, multiclass spellcast, and hybrid beastform', () => {
  const ranger = newCharacter({
    proficiency: 4,
    companion: {
      name: 'Fenris',
      evasion: 10,
      dice: 'd6',
      range: 'Mêlée',
      stress: { max: 3, current: 0 },
      upgrades: ['viciousDie', 'viciousCount', 'aware', 'resilient', 'intelligent', 'light', 'viciousRange', 'bonded'],
    },
  });
  const cs = calcCompanionStats(ranger);
  assert.equal(cs.diceCount, 2); // 1 base + 1 viciousCount (NOT proficiency=4)
  assert.equal(cs.dice, 'd8');
  assert.equal(cs.evasion, 12);
  assert.equal(cs.stressMax, 4);
  assert.equal(cs.expBonus, 1);
  assert.equal(cs.hopeBonus, 1);
  assert.equal(cs.range, 'Très proche');
  assert.equal(cs.dmgBonus, 1);

  /* Base companion with no upgrades has 1 damage die */
  const baseComp = calcCompanionStats({ proficiency: 5, companion: { dice: 'd6', evasion: 10, range: 'Mêlée', stress: { max: 3, current: 0 }, upgrades: [] } });
  assert.equal(baseComp.diceCount, 1);

  /* Multiclass Spellcast resolution & eligibility */
  const subclasses = [
    { id: 's-war', classId: 'c-war', spellcastTrait: null },
    { id: 's-wiz', classId: 'c-wiz', spellcastTrait: 'knowledge' },
    { id: 's-brd', classId: 'c-brd', spellcastTrait: 'presence' },
  ];
  const mcMartial = newCharacter({
    subclassId: 's-war',
    multiclassed: true,
    multiclassClassId: 'c-wiz',
    multiclassSubclassId: 's-wiz',
    multiclassSpellcastTrait: 'knowledge',
    traits: { knowledge: 2, presence: 3, agility: 0, strength: 0, finesse: 0, instinct: 0 },
  });
  assert.equal(hasSpellcast(mcMartial, subclasses), true);
  assert.equal(resolveSpellcastValue(mcMartial, { subclasses }), 2);

  /* Hybrid beastform resolution */
  const beastforms = readJson('data/beastforms.json');
  const legHybrid = beastforms.find(b => b.id === 'legendary-hybrid');
  const agile = beastforms.find(b => b.id === 'agile-scout');
  const stalker = beastforms.find(b => b.id === 'stalking-arachnid');
  const resolved = resolveBeastform(legHybrid, {
    id: 'legendary-hybrid',
    baseIds: [agile.id, stalker.id],
    trait: 'finesse',
    advantages: [...agile.advantages.slice(0, 2), ...stalker.advantages.slice(0, 2)],
    features: [agile.features[0], stalker.features[0]],
  }, beastforms, {});
  assert.equal(resolved.trait, 'finesse');
  assert.equal(resolved.advantages.length, 4);
  assert.equal(resolved.features.length, 3); // 1 Hybrid Features + 2 picked features
  assert.deepEqual(resolved.baseIds, [agile.id, stalker.id]);
});

test('audit 2: migrate() populates armorCard before computing legacy thresholds.bonus', () => {
  const armors = readJson('data/armors.json');
  const armor = armors.find(a => a.major > 0);
  const c = newCharacter({
    level: 2,
    armorId: armor.id,
    armorCard: null,
    thresholds: { major: armor.major + 2 + 1, severe: armor.severe + 2 + 1 }, // bonus should be 1, NOT armor.major + 1
  });
  delete c.thresholds.bonus;
  migrate(c, [], armors, [], []);
  assert.equal(c.armorCard.compendiumId, armor.id);
  assert.equal(c.armorCard.baseMajor, armor.major);
  assert.equal(c.thresholds.bonus, 1);
  assert.deepEqual(calcThresholds(c), { major: armor.major + 3, severe: armor.severe + 3 });
});

test('audit 2: sanitizeCompanion allows stress.current above 8 with resilient upgrades', () => {
  const raw = {
    name: 'Fenris',
    scars: 7,
    hope: { max: 6, current: 7 },
    companion: {
      name: 'Fenris',
      evasion: 10,
      dice: 'd6',
      range: 'Mêlée',
      stress: { max: 8, current: 10 },
      upgrades: ['resilient', 'resilient', 'light'],
    },
  };
  const clean = sanitizeCharacter(raw, newCharacter());
  assert.equal(clean.companion.stress.max, 8);
  assert.equal(clean.companion.stress.current, 10);
  assert.equal(clean.scars, 7);
  assert.equal(clean.hope.current, 7);

  /* Without resilient, stress.current clamps to base stress.max (8) */
  const noRes = sanitizeCharacter({
    companion: { name: 'Wolf', stress: { max: 8, current: 10 }, upgrades: [] },
  }, newCharacter());
  assert.equal(noRes.companion.stress.current, 8);
});

test('audit 2: hybrid beastform allowedTraits excludes strength when bases do not use strength', () => {
  const beastforms = readJson('data/beastforms.json');
  const legHybrid = beastforms.find(b => b.id === 'legendary-hybrid');
  const agile = beastforms.find(b => b.id === 'agile-scout');       // agility
  const stalker = beastforms.find(b => b.id === 'stalking-arachnid'); // finesse
  assert.notEqual(agile.trait, 'strength');
  assert.notEqual(stalker.trait, 'strength');
  const resolved = resolveBeastform(legHybrid, {
    id: 'legendary-hybrid',
    baseIds: [agile.id, stalker.id],
    trait: 'strength', // invalid when neither base uses strength
  }, beastforms, {});
  assert.equal(resolved.trait, agile.trait);
});

test('audit 2: Vitality is excluded from level-up swap list and guarded on apply', () => {
  assert.equal(isPermanentVaultCard(VITALITY_CARD_ID), true);
  const src = fs.readFileSync(path.join(ROOT, 'js/views/levelup.js'), 'utf8');
  assert.match(src, /if \(isPermanentVaultCard\(dc\.cardId\)\) return '';/);
  assert.match(src, /!isPermanentVaultCard\(c\.domainCards\[wiz\.swapIndex\]\.cardId\)/);
});

test('audit 2: sanitizeEncounterInst preserves qty and sanitizeEncounter expands qty > 1', () => {
  const one = sanitizeEncounterInst({ name: 'Rat', type: 'minion', hpMax: 1, qty: 4 });
  assert.equal(one.qty, 4);
  const enc = sanitizeEncounter({
    pcCount: 4,
    active: [{ uid: 'r1', name: 'Rat', type: 'minion', hpMax: 1, qty: 4, conditions: ['Vulnérable'] }],
  });
  assert.equal(enc.active.length, 4);
  assert.equal(new Set(enc.active.map(x => x.uid)).size, 4);
  assert.equal(enc.active[0].uid, 'r1');
  assert.equal(enc.active[0].qty, undefined);
  assert.deepEqual(enc.active[3].conditions, ['Vulnérable']);
  assert.equal(enc.savedId, undefined);
  const linked = sanitizeEncounter({ pcCount: 4, active: [], savedId: 'sc-123' });
  assert.equal(linked.savedId, 'sc-123');
});

test('saved encounters: sanitizeSavedEncounter strips nested savedId, validates names, deduplicates IDs, and caps length', () => {
  assert.equal(sanitizeSavedEncounter(null), null);
  assert.equal(sanitizeSavedEncounter({ id: 'x', name: '   ' }), null);
  const sc = sanitizeSavedEncounter({
    id: 'sc-1',
    name: '  Embuscade au pont  ',
    updatedAt: 123456,
    encounter: {
      pcCount: 5,
      savedId: 'should-be-stripped',
      adj: { harder: true, fake: true },
      active: [{ uid: 'a1', name: 'Bandit', type: 'standard', hpMax: 4, hpMarked: 1, qty: 2 }],
      environmentId: 'env-bridge',
    },
  });
  assert.equal(sc.id, 'sc-1');
  assert.equal(sc.name, 'Embuscade au pont');
  assert.equal(sc.updatedAt, 123456);
  assert.equal(sc.encounter.savedId, undefined);
  assert.equal(sc.encounter.pcCount, 5);
  assert.deepEqual(sc.encounter.adj, { harder: true });
  assert.equal(sc.encounter.active.length, 2);
  assert.equal(sc.encounter.environmentId, 'env-bridge');

  const many = Array.from({ length: MAX_SAVED_ENCOUNTERS + 5 }, (_, i) => ({
    id: i < 2 ? 'dup' : `s-${i}`,
    name: `Scene ${i}`,
    encounter: { pcCount: 4, active: [] },
  }));
  const cleaned = sanitizeSavedEncounters(many);
  assert.equal(cleaned.length, MAX_SAVED_ENCOUNTERS);
  assert.equal(new Set(cleaned.map(x => x.id)).size, MAX_SAVED_ENCOUNTERS);
});

test('audit 2: dice3d withTimeout rejects stalled promises and init assigns diceBox after init()', async () => {
  await assert.rejects(
    () => withTimeout(new Promise(() => {}), 20, 'test stall'),
    /test stall timeout after 20ms/,
  );
  const ok = await withTimeout(Promise.resolve(42), 100, 'fast');
  assert.equal(ok, 42);
  const diceSrc = fs.readFileSync(path.join(ROOT, 'js/dice3d.js'), 'utf8');
  assert.match(diceSrc, /await withTimeout\(instance\.init\(\), INIT_TIMEOUT_MS/);
  assert.match(diceSrc, /diceBox = instance;/);
  assert.match(diceSrc, /diceBox = null; initPromise = null;/);
  assert.match(diceSrc, /s\.fear = Math\.min\(12, s\.fear \+ 1\)/);
});

test('audit 2: legacy multiclass hasSpellcast aligns with resolveSpellcastValue', () => {
  const subclasses = [
    { id: 's-war', classId: 'c-war', spellcastTrait: null },
    { id: 's-wiz', classId: 'c-wiz', spellcastTrait: 'knowledge' },
  ];
  const legacyMc = newCharacter({
    subclassId: 's-war',
    multiclassed: true,
    multiclassClassId: 'c-wiz',
    multiclassSubclassId: null,
    multiclassSpellcastTrait: null,
    traits: { knowledge: 3, agility: 0, strength: 0, finesse: 0, instinct: 0, presence: 0 },
  });
  assert.equal(hasSpellcast(legacyMc, subclasses), true);
  assert.equal(resolveSpellcastValue(legacyMc, { subclasses }), 3);
});

test('audit 2: data/en/adversaries.json spellbound-armor Tireless has no duplicated Clatter text', () => {
  const advEn = readJson('data/en/adversaries.json');
  const sa = advEn.find(x => x.id === 'spellbound-armor');
  const tireless = sa.features.find(f => f.nameEn === 'Tireless');
  assert.doesNotMatch(tireless.desc, /Clatter & Recombobulate/);
});




