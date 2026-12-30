import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ==================== Lightweight DOM & Browser Mock for Integration Tests ==================== */
function camel(s) {
  return s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

const VOID_TAGS = new Set(['img', 'input', 'br', 'hr', 'meta', 'link']);

function parseAttrs(raw) {
  const attrs = {};
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(raw))) {
    const k = m[1];
    const v = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[k] = v;
  }
  return attrs;
}

class MockElement {
  constructor(tag = 'div', attrs = {}) {
    this.tagName = tag.toUpperCase();
    this.attributes = { ...attrs };
    this.children = [];
    this.parentNode = null;
    this.listeners = {};
    this._innerHTML = '';
    this._textContent = '';
    this.style = {};
    this.value = attrs.value ?? '';
    this.checked = 'checked' in attrs;
    this.disabled = 'disabled' in attrs;
    this.open = 'open' in attrs;
    this.dataset = new Proxy({}, {
      get: (_, k) => {
        const attrKey = 'data-' + String(k).replace(/[A-Z]/g, c => '-' + c.toLowerCase());
        return this.attributes[attrKey];
      },
      set: (_, k, v) => {
        const attrKey = 'data-' + String(k).replace(/[A-Z]/g, c => '-' + c.toLowerCase());
        this.attributes[attrKey] = String(v);
        return true;
      },
    });
    this.classList = {
      _set: () => new Set((this.attributes.class || '').split(/\s+/).filter(Boolean)),
      _save: (set) => { this.attributes.class = [...set].join(' '); },
      add: (...cls) => { const s = this.classList._set(); cls.forEach(c => s.add(c)); this.classList._save(s); },
      remove: (...cls) => { const s = this.classList._set(); cls.forEach(c => s.delete(c)); this.classList._save(s); },
      contains: (c) => this.classList._set().has(c),
      toggle: (c, force) => {
        const s = this.classList._set();
        const add = force !== undefined ? !!force : !s.has(c);
        if (add) s.add(c); else s.delete(c);
        this.classList._save(s);
        return add;
      },
    };
  }

  get id() { return this.attributes.id || ''; }
  set id(v) { this.attributes.id = String(v); }
  get className() { return this.attributes.class || ''; }
  set className(v) { this.attributes.class = String(v); }
  get isConnected() {
    let cur = this;
    while (cur) {
      if (cur === globalThis.document?.body) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  contains(node) {
    if (!node) return false;
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  get innerHTML() {
    if (!this.children.length) return this._innerHTML;
    const ser = (node) => {
      const attrs = Object.entries(node.attributes).map(([k, v]) => ` ${k}="${v}"`).join('');
      const tag = node.tagName.toLowerCase();
      if (VOID_TAGS.has(tag)) return `<${tag}${attrs}>`;
      const inner = node.children.length ? node.children.map(ser).join('') : node._textContent || node._innerHTML;
      return `<${tag}${attrs}>${node._textContent && node.children.length ? node._textContent + ' ' : ''}${inner}</${tag}>`;
    };
    return this.children.map(ser).join('');
  }
  set innerHTML(html) {
    this._innerHTML = String(html ?? '');
    this._textContent = '';
    this.children = [];
    parseHtmlInto(this._innerHTML, this);
    /* Special-case template content */
    if (this.tagName === 'TEMPLATE') {
      this.content = { firstElementChild: this.children[0] || null };
    }
  }

  get textContent() {
    if (this._textContent) return this._textContent;
    const raw = this._innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return raw;
  }
  set textContent(t) {
    this._textContent = String(t ?? '');
    this._innerHTML = this._textContent;
    this.children = [];
  }

  appendChild(child) {
    if (!child) return child;
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  insertAdjacentHTML(pos, html) {
    if (pos === 'beforeend') parseHtmlInto(String(html ?? ''), this);
    else if (pos === 'afterbegin') {
      const tmp = new MockElement('div');
      parseHtmlInto(String(html ?? ''), tmp);
      for (const ch of tmp.children) ch.parentNode = this;
      this.children = [...tmp.children, ...this.children];
    }
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter(c => c !== this);
    this.parentNode = null;
  }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  focus() { document.activeElement = this; }

  addEventListener(type, fn) {
    this.listeners[type] = this.listeners[type] || [];
    this.listeners[type].push(fn);
  }
  dispatchEvent(ev) {
    const target = ev.target || this;
    let cur = this;
    while (cur) {
      const event = {
        type: ev.type,
        target,
        currentTarget: cur,
        key: ev.key,
        _stopped: false,
        stopPropagation() { this._stopped = true; },
        preventDefault() {},
        ...ev,
        target,
      };
      const fns = cur.listeners[event.type] || [];
      for (const fn of fns) fn.call(cur, event);
      if (event._stopped) break;
      cur = cur.parentNode;
    }
  }
  click() {
    this.dispatchEvent({ type: 'click', target: this });
  }
  closest(sel) {
    let cur = this;
    while (cur) {
      if (matchesSimple(cur, sel)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    const groups = sel.split(',').map(s => s.trim()).filter(Boolean);
    const visit = (node) => {
      for (const ch of node.children) {
        if (groups.some(g => matchesSelector(ch, g))) out.push(ch);
        visit(ch);
      }
    };
    visit(this);
    return out;
  }
}

function matchesSimple(el, sel) {
  if (!el || !sel) return false;
  let rest = sel.trim();
  const tagM = rest.match(/^[a-zA-Z0-9_-]+/);
  if (tagM) {
    if (el.tagName !== tagM[0].toUpperCase()) return false;
    rest = rest.slice(tagM[0].length);
  }
  while (rest.length) {
    if (rest[0] === '#') {
      const m = rest.slice(1).match(/^[^\s.#\[:]+/);
      if (!m || el.id !== m[0]) return false;
      rest = rest.slice(1 + m[0].length);
    } else if (rest[0] === '.') {
      const m = rest.slice(1).match(/^[^\s.#\[:]+/);
      if (!m || !el.classList.contains(m[0])) return false;
      rest = rest.slice(1 + m[0].length);
    } else if (rest[0] === '[') {
      const end = rest.indexOf(']');
      if (end < 0) return false;
      const expr = rest.slice(1, end);
      const eq = expr.indexOf('=');
      if (eq < 0) {
        if (!(expr in el.attributes)) return false;
      } else {
        const k = expr.slice(0, eq).trim();
        const v = expr.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        if (el.attributes[k] !== v) return false;
      }
      rest = rest.slice(end + 1);
    } else {
      return false;
    }
  }
  return true;
}

function matchesSelector(el, sel) {
  const parts = sel.split(/\s+/).filter(Boolean);
  if (!parts.length) return false;
  if (!matchesSimple(el, parts[parts.length - 1])) return false;
  let cur = el.parentNode;
  for (let i = parts.length - 2; i >= 0; i--) {
    while (cur && !matchesSimple(cur, parts[i])) cur = cur.parentNode;
    if (!cur) return false;
    cur = cur.parentNode;
  }
  return true;
}

function parseHtmlInto(html, root) {
  const stack = [root];
  const tagRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)([^>]*?)(\/?)>/g;
  let lastIdx = 0;
  let m;
  while ((m = tagRe.exec(html))) {
    if (m.index > lastIdx && stack.length) {
      const txt = html.slice(lastIdx, m.index).trim();
      if (txt) stack[stack.length - 1]._textContent = (stack[stack.length - 1]._textContent ? stack[stack.length - 1]._textContent + ' ' : '') + txt;
    }
    lastIdx = tagRe.lastIndex;
    if (m[0].startsWith('<!--')) continue;
    if (m[1]) {
      const closing = m[1].toUpperCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName === closing) { stack.length = i; break; }
      }
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const attrs = parseAttrs(m[3] || '');
      const el = new MockElement(tag, attrs);
      stack[stack.length - 1].appendChild(el);
      if (!m[4] && !VOID_TAGS.has(tag)) stack.push(el);
    }
  }
}

const lsStore = new Map();
globalThis.localStorage = {
  getItem: (k) => (lsStore.has(k) ? lsStore.get(k) : null),
  setItem: (k, v) => lsStore.set(k, String(v)),
  removeItem: (k) => lsStore.delete(k),
  clear: () => lsStore.clear(),
};
globalThis.document = {
  body: new MockElement('body'),
  activeElement: null,
  baseURI: 'http://localhost:3000/',
  createElement: (tag) => new MockElement(tag),
  addEventListener: () => {},
  removeEventListener: () => {},
  querySelector: (s) => globalThis.document.body.querySelector(s),
  querySelectorAll: (s) => globalThis.document.body.querySelectorAll(s),
};
globalThis.window = {
  innerWidth: 1200,
  scrollY: 0,
  scrollTo: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => {},
  confirm: () => true,
  URL,
};
globalThis.history = {
  pushState: () => {},
  back: () => {},
};
globalThis.confirm = () => true;
globalThis.location = { hash: '#home', protocol: 'http:' };
if (!globalThis.navigator) globalThis.navigator = { userAgent: 'NodeTest' };
globalThis.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
globalThis.Blob = class { constructor(parts) { this.size = parts.join('').length; } };
globalThis.Event = class { constructor(type) { this.type = type; } };
globalThis.fetch = async (url) => {
  const rel = String(url).split('?')[0].replace(/^\//, '');
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) return { ok: false, status: 404, async json() { return {}; } };
  const text = fs.readFileSync(full, 'utf8');
  return { ok: true, status: 200, async json() { return JSON.parse(text); } };
};

/* Dynamic imports AFTER globals are configured */
const core = await import('../js/core.js');
const i18n = await import('../js/i18n.js');
const dice3d = await import('../js/dice3d.js');
const { openLevelUp } = await import('../js/views/levelup.js');
const { unlockedSubclassFeatures } = await import('../js/rules.js');
const views = {
  home: await import('../js/views/home.js'),
  chars: await import('../js/views/chars.js'),
  create: await import('../js/views/create.js'),
  sheet: await import('../js/views/sheet.js'),
  dice: await import('../js/views/dice.js'),
  compendium: await import('../js/views/compendium.js'),
  gm: await import('../js/views/gm.js'),
  settings: await import('../js/views/settings.js'),
};
const { initFab } = await import('../js/fab.js');

/* Wait helper for dice3d / async callbacks */
function resetTestState() {
  globalThis.document.body.children = [];
  core.setState(s => {
    s.characters = [];
    s.rolls = [];
    s.fear = 0;
    s.countdowns = [];
    s.encounter = { pcCount: 4, adj: {}, active: [], environmentId: null };
    s.settings = { diceAnim: false, massiveDamageRule: false };
  });
}

/* ==================== Core & Backup Tests ==================== */
test('core: importCharacterFromText validates schema and handles empty names cleanly', () => {
  resetTestState();
  const imported = core.importCharacterFromText(JSON.stringify({
    name: '   ',
    traits: { agility: 1, strength: 0, finesse: 2, instinct: 0, presence: 1, knowledge: -1 },
  }));
  assert.equal(imported.name, 'Sans nom');
  assert.equal(imported.hp.max, 6);
  assert.equal(imported.experiences.length, 5);
  assert.equal(core.getState().characters.length, 1);

  assert.throws(() => core.importCharacterFromText(JSON.stringify({ traits: {} })), /Format/);
  assert.throws(() => core.importCharacterFromText('{bad json'), SyntaxError);
});

test('core: importFullBackupFromText supports merge and replace modes', () => {
  resetTestState();
  const existing = core.newCharacter({ id: 'c-1', name: 'Kaliros', level: 2 });
  core.saveChar(existing);

  const backup = core.exportBackupPayload();
  backup.data.characters[0].name = 'Kaliros Évolué';
  backup.data.characters.push({ id: 'c-2', name: 'Vaelen', traits: { agility: 2 } });

  backup.data.savedEncounters = [
    { id: 'sc-1', name: 'Embuscade', updatedAt: 200, encounter: { pcCount: 4, adj: {}, active: [{ name: 'Loup', type: 'standard', hpMax: 4 }], environmentId: null } },
  ];

  const mergeRes = core.importFullBackupFromText(JSON.stringify(backup), 'merge');
  assert.equal(mergeRes.updated, 1);
  assert.equal(mergeRes.added, 1);
  assert.equal(mergeRes.total, 2);
  assert.equal(core.getChar('c-1').name, 'Kaliros Évolué');
  assert.equal(core.getChar('c-2').hp.max, 6);
  assert.equal(core.getState().savedEncounters.length, 1);
  assert.equal(core.getState().savedEncounters[0].name, 'Embuscade');

  const olderDup = {
    schema: 'daggerborne-backup-v1',
    data: {
      characters: [],
      savedEncounters: [
        { id: 'sc-1', name: 'Ancien nom', updatedAt: 100, encounter: { pcCount: 4, adj: {}, active: [], environmentId: null } },
        { id: 'sc-2', name: 'Boss', updatedAt: 300, encounter: { pcCount: 4, adj: { harder: true }, active: [], environmentId: null } },
      ],
    },
  };
  core.importFullBackupFromText(JSON.stringify(olderDup), 'merge');
  assert.equal(core.getState().savedEncounters.length, 2);
  assert.equal(core.getState().savedEncounters.find(x => x.id === 'sc-1').name, 'Embuscade');
  assert.equal(core.getState().savedEncounters.find(x => x.id === 'sc-2').name, 'Boss');

  const replacePayload = {
    schema: 'daggerborne-backup-v1',
    data: {
      characters: [{ id: 'c-only', name: 'Solo', traits: { strength: 2 } }],
      fear: 7,
      savedEncounters: [{ id: 'sc-r', name: 'Remplacée', updatedAt: 400, encounter: { pcCount: 3, adj: {}, active: [], environmentId: null } }],
    },
  };
  const replaceRes = core.importFullBackupFromText(JSON.stringify(replacePayload), 'replace');
  assert.equal(replaceRes.total, 1);
  assert.equal(core.getState().fear, 7);
  assert.equal(core.getChar('c-only').name, 'Solo');
  assert.equal(core.getState().savedEncounters.length, 1);
  assert.equal(core.getState().savedEncounters[0].name, 'Remplacée');
});

test('core: addToHand enforces strict 5-card limit before sending extras to vault', () => {
  const c = core.newCharacter({ name: 'Mage' });
  for (let i = 1; i <= 5; i++) {
    assert.equal(core.addToHand(c, `card-${i}`), true);
  }
  assert.equal(core.addToHand(c, 'card-6'), false);
  assert.equal(c.domainCards.filter(x => x.inHand).length, 5);
  assert.equal(c.domainCards.filter(x => !x.inHand).length, 1);
});

/* ==================== Dice Engine & Non-WebGL Fallback Tests ==================== */
test('dice3d: rollDuality & rollDice work reliably with diceAnim disabled and apply game effects', async () => {
  resetTestState();
  const c = core.newCharacter({
    id: 'dice-pc',
    name: 'Lyra',
    traits: { agility: 2, strength: 1, finesse: 0, instinct: 1, presence: 0, knowledge: -1 },
    scars: 2, /* hope cap becomes 4 */
    hope: { max: 6, current: 3 },
    stress: { max: 6, current: 2, active: 6, unlocked: 0 },
    proficiency: 2,
    weapons: [{ uid: 'w-1', name: 'Lame', trait: 'agility', dice: 'd8', dmgBonus: 2 }],
  });
  core.saveChar(c);

  const r = await dice3d.rollDuality({ mod: 2, label: 'Agilité', charId: 'dice-pc', advantage: true });
  assert.ok(r);
  assert.ok(r.hope >= 1 && r.hope <= 12);
  assert.ok(r.fear >= 1 && r.fear <= 12);
  assert.ok(r.adv >= 1 && r.adv <= 6);
  assert.equal(r.total, r.hope + r.fear + 2 + r.adv);
  assert.ok(c.hope.current <= 4, 'Hope gain must respect scarred cap (4)');
  assert.equal(core.getState().rolls.length, 1);

  const multi = await dice3d.rollDice('1d8 + 2d6 + 3', { label: 'Dégâts mixtes' });
  assert.ok(multi);
  assert.equal(multi.rolls.length, 3);
  assert.equal(multi.mod, 3);
  assert.equal(multi.total, multi.rolls[0] + multi.rolls[1] + multi.rolls[2] + 3);

  const atk = await dice3d.rollAttack('dice-pc', 'w-1');
  assert.ok(atk && atk.total >= 2);
  const dmg = await dice3d.rollDamage('dice-pc', 'w-1');
  assert.ok(dmg && dmg.rolls.length === 2 && dmg.mod === 2);

  const critDmg = await dice3d.rollDamage('dice-pc', 'w-1', { crit: true });
  assert.ok(critDmg);
  assert.equal(critDmg.critMax, 16);
  assert.equal(critDmg.mod, 18);
  assert.equal(critDmg.total, critDmg.rolls[0] + critDmg.rolls[1] + 16 + 2);
});

test('dice3d: critical success (double 2d12) grants +1 Hope, -1 Stress, keeps Spotlight, and chains to critical damage', async () => {
  resetTestState();
  const c = core.newCharacter({
    id: 'crit-pc',
    name: 'Vaelen',
    traits: { agility: 2, strength: 0, finesse: 0, instinct: 0, presence: 0, knowledge: 0 },
    hope: { max: 6, current: 2 },
    stress: { max: 6, current: 2, active: 6, unlocked: 0 },
    proficiency: 2,
    weapons: [{ uid: 'w-1', name: 'Arc long', trait: 'agility', dice: 'd8', dmgBonus: 1 }],
  });
  core.saveChar(c);

  const origRandom = Math.random;
  Math.random = () => 0.4; /* floor(0.4 * 12) + 1 = 5 on both Hope and Fear */
  try {
    const atk = await dice3d.rollAttack('crit-pc', 'w-1');
    assert.ok(atk);
    assert.equal(atk.hope, 5);
    assert.equal(atk.fear, 5);
    assert.equal(atk.result, 'crit');
    assert.equal(c.hope.current, 3, 'Critical success must grant +1 Hope');
    assert.equal(c.stress.current, 1, 'Critical success must clear 1 Stress');
    assert.equal(core.getState().fear, 0, 'Critical success keeps Spotlight (no Fear gained)');

    const dmgBtn = globalThis.document.body.querySelector('.d3d-banner [data-b="dmg"]');
    assert.ok(dmgBtn, 'Chained critical damage button must appear in banner');
    assert.ok(dmgBtn.textContent.includes('critiques'), 'Button must indicate critical damage');
    dmgBtn.click();
    await new Promise(r => setTimeout(r, 20));

    const lastRoll = core.getState().rolls[0];
    assert.equal(lastRoll.notation, '2d8+16+1');
    assert.equal(lastRoll.total, 4 + 4 + 16 + 1);
    const detailTxt = globalThis.document.body.querySelector('.d3d-banner .d3d-detail')?.textContent || '';
    assert.ok(detailTxt.includes('Max 16 (2d8) + [4 + 4] + 1 = 25'), `Unexpected crit detail text: ${detailTxt}`);
  } finally {
    Math.random = origRandom;
  }
});

test('dice3d: automatically falls back to RNG when diceAnim is true but WebGL fails in headless/restricted environment', async () => {
  resetTestState();
  core.setState(s => { s.settings.diceAnim = true; });
  const r = await dice3d.rollDuality({ mod: 1, label: 'Fallback 3D' });
  assert.ok(r, 'Expected RNG fallback result instead of null when 3D canvas init fails');
  assert.ok(r.hope >= 1 && r.hope <= 12);
  const plain = await dice3d.rollDice('2d6', { label: 'Fallback multi' });
  assert.ok(plain && plain.rolls.length === 2);
});

/* ==================== Views Rendering & Fixed Anomalies Tests ==================== */
test('all views render cleanly with real SRD data and expose no formatting artifacts', async () => {
  resetTestState();
  const classes = await core.data('classes');
  const subclasses = await core.data('subclasses');
  const beastforms = await core.data('beastforms');
  const druidClass = classes.find(cl => cl.fr === 'Druide') || classes[0];
  const beastSub = subclasses.find(s => s.en === 'Beastbound') || subclasses[0];

  const c = core.newCharacter({
    id: 'pc-test',
    name: 'Kaliros',
    classId: druidClass.id,
    className: druidClass.fr,
    subclassId: beastSub.id,
    level: 5,
    scars: 1,
    hope: { max: 6, current: 3 },
    traits: { agility: 2, strength: 1, finesse: 0, instinct: -1, presence: 1, knowledge: 0 },
    experiences: [
      { name: 'Pistage', mod: 2 },
      { name: 'Herboristerie', mod: 2 },
      { name: 'Chasse', mod: 2 },
      { name: 'Ruse', mod: 2 },
      { name: 'Survie', mod: 2 },
      { name: 'Sixième Sens', mod: 2 },
    ],
    beastform: { id: 'mythic-beast', fr: 'Bête mythique', baseId: 'agile-scout' },
    weapons: [{
      uid: 'w1', name: 'Épée longue', trait: 'strength', range: 'Mêlée',
      dice: 'd8', dmgBonus: 2, dmgType: 'phy', hands: 'one', state: 'active', primary: true, secondary: false,
    }],
    domainCards: [{ cardId: (await core.data('domainCards'))[0].id, inHand: true }],
  });
  core.saveChar(c);

  const main = new MockElement('main');
  globalThis.document.body.appendChild(main);
  for (const name of ['home', 'chars', 'create', 'dice', 'compendium', 'gm', 'settings']) {
    main.className = '';
    main.innerHTML = '';
    await views[name].render(main, null);
    assert.ok(main.innerHTML.length > 100, `Expected view "${name}" to render non-empty HTML`);
    /* garde-fou : une interpolation oubliée dans une chaîne simple s'affiche
       telle quelle ("${t('...')}") au lieu du libellé attendu. */
    assert.ok(!main.innerHTML.includes('${'), `Vue "${name}" : interpolation de template non résolue`);
  }

  /* Sheet view + variable Beastform + negative Instinct companion + 6th experience */
  main.innerHTML = '';
  await views.sheet.render(main, 'pc-test');
  assert.ok(!main.innerHTML.includes('undefined'), 'sheet.js rendered "undefined"');
  assert.ok(!main.innerHTML.includes('${'), 'sheet.js rendered an unresolved template interpolation');
  assert.ok(!main.innerHTML.includes('+-1'), 'sheet.js rendered "+-1" for negative instinct');
  assert.ok(!main.innerHTML.includes('1variable'), 'sheet.js rendered unresolved "variable" dice');
  assert.ok(main.innerHTML.includes('Sixième Sens'), 'Expected 6th experience to render on sheet');
  assert.ok(main.innerHTML.includes('d6'), 'Expected mythic-beast evolved agile-scout d4->d6 step');

  const critBtn = main.querySelector('#dha-crit');
  assert.ok(critBtn, 'Actions & Attaques should render #dha-crit toggle');
  critBtn.click();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(main.querySelector('#dha-crit')?.classList.contains('on'), 'Toggling #dha-crit activates critical damage mode');
  assert.ok(main.innerHTML.includes('16+2d8+2') || main.innerHTML.includes('8+1d8+2'), 'Critical damage formula preview must appear when #dha-crit is active');
  main.querySelector('#dha-crit')?.click();
  await new Promise(r => setTimeout(r, 20));

  /* Compendium adversary sign check + card detail domain label check */
  await views.compendium.render(main, null);
  const advTab = main.querySelector('[data-tab="adversaries"]');
  assert.ok(advTab, 'Compendium adversary tab present');
  advTab.click();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(main.innerHTML.includes('adversaire(s)'), 'Compendium adversary list should render');
  assert.ok(!main.innerHTML.includes('++'), 'Compendium adversary rendered "++"');
  assert.ok(!main.innerHTML.includes('+null'), 'Compendium adversary rendered "+null"');

  /* Compendium transformations: must not shadow the translation function */
  const transTab = main.querySelector('[data-tab="transformations"]');
  assert.ok(transTab, 'Compendium transformations tab present');
  transTab.click();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(main.innerHTML.includes('transformation(s)'), 'Compendium transformations list should render');

  /* GM bestiary sign check & encounter tab */
  await views.gm.render(main, null);
  const gmBestiary = main.querySelector('[data-gmtab="bestiary"]');
  assert.ok(gmBestiary);
  gmBestiary.click();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(main.innerHTML.includes('adversaire(s) — SRD 2.0'), 'GM bestiary should render');
  assert.ok(!main.innerHTML.includes('++'), 'GM bestiary rendered "++"');
  assert.ok(!main.innerHTML.includes('+null'), 'GM bestiary rendered "+null"');

  /* Settings dice3d toggle binding */
  await views.settings.render(main, null);
  const opt3d = main.querySelector('#opt-dice3d');
  assert.ok(opt3d, 'Settings should render #opt-dice3d toggle');
  assert.ok(beastforms.length === 24);
});

test('sheet: remplace la Fondation FR par EN sans doublon lors du changement de langue', async () => {
  resetTestState();
  const classes = await core.data('classes', 'fr');
  const subFr = (await core.data('subclasses', 'fr'))[0];
  const subEn = (await core.data('subclasses', 'en'))[0];
  const cl = classes.find(x => x.id === subFr.classId);
  const c = core.newCharacter({
    id: 'lang-pc',
    name: 'Lang',
    classId: subFr.classId,
    className: cl?.fr || '',
    subclassId: subFr.id,
    subclassText: subFr.fr,
    subcardCount: 1,
    classFeature: `✦ ${subFr.features[0].name} — ${subFr.features[0].desc}`,
  });
  core.saveChar(c);
  const main = new MockElement('main');
  globalThis.document.body.appendChild(main);
  try {
    i18n.setLang('en');
    await views.sheet.render(main, 'lang-pc');
    assert.ok(c.classFeature.includes(subEn.features[0].name), 'Fondation EN attendue');
    assert.ok(!c.classFeature.includes(subFr.features[0].name), 'Fondation FR encore présente');
    assert.equal((c.classFeature.match(/✦/g) || []).length, unlockedSubclassFeatures(subEn, 1).length, 'Toutes les aptitudes de Fondation EN sans doublon attendues');
  } finally {
    i18n.setLang('fr');
    main.remove();
  }
});

/* ==================== Level-Up Wizard Tests ==================== */
test('levelup: enforces 2-point budget, allows multiclass 2-pt option, and updates hp.current on slot gain', async () => {
  resetTestState();
  const classes = await core.data('classes');
  const subclasses = await core.data('subclasses');
  const cl = classes[0];
  const sub = subclasses.find(s => s.classId === cl.id);

  const c = core.newCharacter({
    id: 'lu-pc',
    name: 'Aelar',
    classId: cl.id,
    className: cl.fr,
    subclassId: sub.id,
    level: 4, /* leveling to 5 -> Palier 3 -> proficiency +1 bonus unlocks multiclass */
    hp: { max: 6, current: 6, active: 6, unlocked: 0 },
    stress: { max: 6, current: 0, active: 6, unlocked: 0 },
  });
  core.saveChar(c);

  let doneCalled = false;
  await openLevelUp(c, { onDone: () => { doneCalled = true; } });
  const modal = globalThis.document.body.querySelector('.dh-lvlup');
  assert.ok(modal, 'Level-up modal should mount');

  /* Step 1 (Tier 3 reward: name new Experience) -> Step 2 */
  const expIn = modal.querySelector('#lu-expname');
  assert.ok(expIn, 'Level 4->5 step 1 should ask for new experience');
  expIn.value = 'Pisteur des ombres';
  expIn.dispatchEvent({ type: 'input', target: expIn });
  modal.querySelector('[data-lu-main]').click();
  assert.ok(modal.innerHTML.includes('Points d\'amélioration'), 'Step 2 should render');

  /* Pick hitPointSlots (1 pt) and ensure 2-pt option gets disabled cleanly */
  const hpBtn = modal.querySelector('[data-luopt="hitPointSlots"]');
  const multiBtn = modal.querySelector('[data-luopt="multiclass"]');
  assert.ok(hpBtn && multiBtn);
  assert.equal(multiBtn.disabled, false);

  hpBtn.click();
  assert.equal(modal.querySelector('[data-luopt="multiclass"]').disabled, true, '2-pt option must lock once 1 pt is spent');

  /* Pick stressSlots as 2nd point */
  modal.querySelector('[data-luopt="stressSlots"]').click();
  assert.equal(modal.querySelector('[data-luopt="evasion"]').disabled, true, 'Remaining options must lock at 2 pts');

  /* Step 2 -> Step 3 -> pick a domain card -> Step 4 -> Step 5 -> Apply */
  modal.querySelector('[data-lu-main]').click();
  const cardBtn = modal.querySelector('[data-lupick]');
  assert.ok(cardBtn, 'Step 3 should list eligible domain cards');
  cardBtn.click();
  modal.querySelector('[data-lu-main]').click(); /* step 3 -> 4 */
  modal.querySelector('[data-lu-main]').click(); /* step 4 (skip) -> 5 */
  modal.querySelector('[data-lu-main]').click(); /* step 5 apply */

  assert.equal(doneCalled, true);
  assert.equal(c.level, 5);
  assert.equal(c.hp.active, 7);
  assert.equal(c.hp.max, 7);
  assert.equal(c.hp.current, 7, 'hitPointSlots increase must also heal/fill the newly gained HP slot');
  assert.equal(c.stress.active, 7);
  assert.ok(c.experiences.some(e => e.name === 'Pisteur des ombres'));
});

/* ==================== FAB Smoke & Route/Collapse Tests ==================== */
test('fab: mounts cleanly, reacts to dice/create routes, and toggles mobile collapsed state', async () => {
  globalThis.document.body.children = [];
  const fabMod = await import('../js/fab.js');
  initFab();
  const wrap = globalThis.document.body.querySelector('.d3d-fab-wrap');
  assert.ok(wrap, 'Floating dice menu should mount cleanly');

  fabMod.setFabRoute('dice');
  assert.equal(wrap.classList.contains('on-dice'), true);
  assert.equal(wrap.classList.contains('on-create'), false);

  fabMod.setFabRoute('create');
  assert.equal(wrap.classList.contains('on-dice'), false);
  assert.equal(wrap.classList.contains('on-create'), true);

  const toggle = wrap.querySelector('#d3d-dock-toggle');
  assert.ok(toggle);
  const wasCollapsed = wrap.classList.contains('collapsed');
  toggle.click();
  assert.equal(wrap.classList.contains('collapsed'), !wasCollapsed);
  toggle.click();
  assert.equal(wrap.classList.contains('collapsed'), wasCollapsed);
});

/* ==================== Security Import & XSS Escaping Tests ==================== */
test('security: import validation rejects malformed traits/oversized payloads and escapes rendered DOM sinks', async () => {
  resetTestState();
  assert.throws(() => core.importCharacterFromText(JSON.stringify({ name: 'Bad', traits: [] })), /Format de personnage invalide/);
  assert.throws(() => core.importCharacterFromText('x'.repeat(core.MAX_CHAR_IMPORT_BYTES + 1)), /trop volumineux/);
  assert.throws(() => core.importFullBackupFromText('x'.repeat(core.MAX_BACKUP_IMPORT_BYTES + 1)), /trop volumineuse/);

  const evilBackup = JSON.stringify({
    schema: 'daggerborne-backup-v1',
    data: {
      fear: 99,
      countdowns: [{ id: '" onmouseover="alert(1)', name: '<img src=x onerror=alert(1)>', max: '4" onfocus="', value: 2 }],
      rolls: [{ id: 'r1', t: Date.now(), hope: 10, fear: 4, mod: 0, total: 14, result: 'hope', label: '<script>alert(1)</script>' }],
      encounter: {
        pcCount: 4,
        active: [{
          uid: '" onclick="alert(1)',
          name: '<img src=x onerror=alert(1)>',
          type: '<svg onload=alert(1)>',
          difficulty: '12<script>',
          hpMax: 6,
          hpMarked: '2<img src=x>',
          stressMax: 3,
          stressMarked: 1,
          atkBonus: '+2',
          atkDamage: '1d8+2',
          conditions: [],
        }],
      },
      characters: [{
        id: '" onmouseover="alert(1)',
        name: '<script>alert(1)</script>',
        portrait: 'javascript:alert(1)',
        traits: { agility: 1, strength: 0, finesse: 0, instinct: 0, presence: 0, knowledge: 0 },
        weapons: [{ uid: '" onerror="alert(1)', name: '<b>Dagger</b>', trait: 'agility', range: 'Melee', dice: 'd6" onclick="', dmgType: 'phy', hands: 'one', state: 'active', primary: true }],
        companion: { name: 'Wolf', evasion: '10" onmouseover="', dice: 'd8<img', attackName: 'Bite', range: 'Melee', stress: { max: 3, current: 0 }, experiences: [] },
      }],
    },
  });

  const res = core.importFullBackupFromText(evilBackup, 'replace');
  assert.equal(res.added, 1);
  const st = core.getState();
  assert.equal(st.fear, 12);
  assert.equal(st.characters[0].portrait, '');

  const main = globalThis.document.createElement('main');
  await views.chars.render(main, null);
  assert.ok(!main.innerHTML.includes('<script>alert(1)'), 'chars view must escape script tags');
  assert.ok(!main.innerHTML.includes('javascript:alert(1)'), 'chars view must not render unsafe portrait');
  assert.ok(!main.innerHTML.includes('" onmouseover="alert(1)'), 'chars view must sanitize/escape character id');

  await views.sheet.render(main, st.characters[0].id);
  assert.ok(!main.innerHTML.includes('" onerror="alert(1)'), 'sheet view must sanitize/escape weapon uid');
  assert.ok(!main.innerHTML.includes('d6" onclick="'), 'sheet view must sanitize/escape weapon dice');

  await views.gm.render(main, null);
  assert.ok(!main.innerHTML.includes('<img src=x onerror=alert(1)>'), 'gm countdowns must escape name');
  main.querySelector('[data-gmtab="encounter"]').click();
  await new Promise(r => setTimeout(r, 20));
  assert.ok(!main.innerHTML.includes('<svg onload=alert(1)>'), 'gm encounter must escape type');
  assert.ok(!main.innerHTML.includes('" onclick="alert(1)'), 'gm encounter must sanitize/escape uid');

  await views.dice.render(main, null);
  assert.ok(!main.innerHTML.includes('<script>alert(1)</script>'), 'dice history must escape label');
});

/* ==================== UI/UX & Pre-fill Regression Tests ==================== */
test('ui & sheet: pre-fills class+subclass features, preserves custom edits, switches mobile tabs, and renders GM 12-Fear marker', async () => {
  resetTestState();
  const classes = await core.data('classes', 'fr');
  const subclasses = await core.data('subclasses', 'fr');
  const wizClass = classes[0];
  const wizSub = subclasses.find(s => s.classId === wizClass.id);

  /* Migrate / render new character without classFeature: should auto-fill class features + Foundation */
  const pc = core.newCharacter({
    id: 'prefill-pc',
    name: 'Lyra',
    classId: wizClass.id,
    className: wizClass.fr,
    subclassId: wizSub.id,
    subclassText: wizSub.fr,
  });
  core.saveChar(pc);

  const main = new MockElement('main');
  globalThis.document.body.appendChild(main);
  try {
    await views.sheet.render(main, 'prefill-pc');
    assert.ok(pc.classFeature.includes(wizClass.features[0].name), 'Class feature should be pre-filled from SRD');
    assert.ok(pc.classFeature.includes(wizSub.features[0].name), 'Subclass foundation should be pre-filled from SRD');
    assert.equal(pc.customClassFeature, false);

    /* Switching sheet mobile sub-tabs updates data-mtab */
    const mtabLabels = [...main.querySelectorAll('.dh-mtabs [data-mtab]')].map(b => b.dataset.mtab);
    assert.deepEqual(mtabLabels, ['combat', 'traits', 'cards', 'bag']);
    main.querySelector('.dh-mtabs [data-mtab="traits"]').click();
    assert.equal(main.querySelector('.dh-sheet').dataset.mtab, 'traits');
    main.querySelector('.dh-mtabs [data-mtab="bag"]').click();
    assert.equal(main.querySelector('.dh-sheet').dataset.mtab, 'bag');

    /* Manual edit locks customClassFeature so language toggle preserves player text */
    const cfInput = main.querySelector('[data-f="classFeature"]');
    assert.ok(cfInput);
    cfInput.value = 'Note personnalisée du joueur';
    cfInput.dispatchEvent({ type: 'change', target: cfInput });
    assert.equal(pc.customClassFeature, true);

    i18n.setLang('en');
    await views.sheet.render(main, 'prefill-pc');
    assert.equal(pc.classFeature, 'Note personnalisée du joueur');
    const enMtabs = [...main.querySelectorAll('.dh-mtabs [data-mtab]')].map(b => b.textContent.replaceAll('&amp;', '&'));
    assert.deepEqual(enMtabs, ['Combat', 'Traits & Exp.', 'Cards', 'Bag & Gold']);

    /* GM Fear Pool renders visual marker after 12th hex */
    await views.gm.render(main, null);
    main.querySelector('[data-gmtab="fear"]')?.click();
    await new Promise(r => setTimeout(r, 20));
    assert.ok(main.querySelector('.fear-pip.cap12'), '12th Fear pip should carry .cap12');
    assert.ok(main.querySelector('.fear-cap-sep'), 'Visual separator after 12th Fear pip should render');
  } finally {
    i18n.setLang('fr');
    main.remove();
  }
});

test('regressions: levelup swap cap, mixedAncestry & subcardTaken migration, dice Hope deduction, and GM multi-dice', async () => {
  resetTestState();
  const classes = await core.data('classes', 'fr');
  const subclasses = await core.data('subclasses', 'fr');
  const cards = await core.data('domainCards', 'fr');
  const ancestriesFr = await core.data('ancestries', 'fr');
  const ancestriesEn = await core.data('ancestries', 'en');

  const cl = classes[0];
  const sub = subclasses.find(s => s.classId === cl.id && s.features?.length >= 2) || subclasses.find(s => s.classId === cl.id);
  const lowCard = cards.find(cd => cl.domains.includes(cd.domain) && cd.level === 1);
  assert.ok(cl && sub && lowCard);

  const pc = core.newCharacter({
    id: 'reg-pc',
    name: 'Nyra',
    classId: cl.id,
    className: cl.fr,
    subclassId: sub.id,
    subclassText: sub.fr,
    level: 2,
    hope: { max: 6, current: 1 },
    traits: { agility: 1, strength: 0, finesse: 2, instinct: 0, presence: 0, knowledge: 0 },
    experiences: [{ name: 'Acrobatie', mod: 2 }, { name: '', mod: 2 }, { name: '', mod: 2 }, { name: '', mod: 2 }, { name: '', mod: 2 }],
    subcardTaken: { 2: true },
    mixedAncestry: {
      primaryId: ancestriesFr[0].id,
      secondaryId: ancestriesFr[1].id,
      firstFrom: 1,
    },
    ancestry: {
      id: `${ancestriesFr[0].id}+${ancestriesFr[1].id}`,
      fr: `${ancestriesFr[0].fr}-${ancestriesFr[1].fr}`,
      abilities: [ancestriesFr[0].abilities[0], ancestriesFr[1].abilities[1]],
    },
    domainCards: [{ cardId: lowCard.id, inHand: true }],
  });
  core.saveChar(pc);

  const main = new MockElement('main');
  globalThis.document.body.appendChild(main);
  try {
    /* 1. subcardTaken restores subcardCount & mixedAncestry re-localizes FR -> EN */
    i18n.setLang('en');
    await views.sheet.render(main, 'reg-pc');
    assert.equal(pc.subcardCount, 2, 'subcardTaken should restore subcardCount=2');
    assert.equal(pc.ancestry.fr, `${ancestriesEn[0].fr}-${ancestriesEn[1].fr}`, 'mixedAncestry name must localize to EN');
    assert.equal(pc.ancestry.abilities[0].fr, ancestriesEn[0].abilities[0].fr, 'mixedAncestry ability 1 must localize to EN');
    assert.equal(pc.ancestry.abilities[1].fr, ancestriesEn[1].abilities[1].fr, 'mixedAncestry ability 2 must localize to EN');

    /* 2. dice.js: #roll-char selects/clears character & Experience deducts 1 Hope (and blocks at 0 Hope) */
    i18n.setLang('fr');
    await views.dice.render(main, 'reg-pc');
    const charSel = main.querySelector('#roll-char');
    assert.ok(charSel, '#roll-char selector must render');
    const traitSel = main.querySelector('#roll-trait');
    traitSel.value = 'exp0';
    traitSel.dispatchEvent({ type: 'change', target: traitSel });
    const rollBtn = main.querySelector('#btn-roll');
    const origRand = Math.random;
    Math.random = () => 0.1; /* hope=2, fear=2 -> tie/crit would grant +1 hope, so test different rolls via sequential values */
    let calls = 0;
    Math.random = () => (calls++ % 2 === 0 ? 0.1 : 0.8); /* hope=2, fear=10 -> fear roll (no hope gained back) */
    try {
      rollBtn.click();
      await new Promise(r => setTimeout(r, 30));
    } finally {
      Math.random = origRand;
    }
    assert.equal(pc.hope.current, 0, 'Rolling an Experience on a Fear roll must leave 0 Hope after deducting 1');

    /* Second Experience roll at 0 Hope must be blocked and leave Hope at 0 */
    const traitSel2 = main.querySelector('#roll-trait');
    traitSel2.value = 'exp0';
    traitSel2.dispatchEvent({ type: 'change', target: traitSel2 });
    const rollsBefore = core.getState().rolls.length;
    main.querySelector('#btn-roll').click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(core.getState().rolls.length, rollsBefore, 'Roll must abort when Hope < 1');

    /* Clearing #roll-char switches back to free roll */
    const charSel2 = main.querySelector('#roll-char');
    charSel2.value = '';
    charSel2.dispatchEvent({ type: 'change', target: charSel2 });
    assert.equal(main.querySelector('#roll-trait'), null, 'Clearing #roll-char must hide character trait selector');

    /* 3. levelup step 4: replacement cards cannot exceed swapped card level */
    await openLevelUp(pc, { onDone: () => {} });
    const modal = globalThis.document.body.querySelector('.dh-lvlup');
    assert.ok(modal);
    modal.querySelector('[data-lu-main]').click(); /* step 1 -> 2 */
    modal.querySelector('[data-luopt="evasion"]').click();
    modal.querySelector('[data-luopt="hitPointSlots"]').click();
    modal.querySelector('[data-lu-main]').click(); /* step 2 -> 3 */
    modal.querySelector('[data-lupick]').click();
    modal.querySelector('[data-lu-main]').click(); /* step 3 -> 4 */
    modal.querySelector('[data-luswap="0"]').click();
    const swapChoices = [...modal.querySelectorAll('[data-lunew]')];
    assert.ok(swapChoices.length > 0, 'Swap choices should list level 1 alternatives');
    for (const btn of swapChoices) {
      assert.ok(btn.textContent.startsWith('Niv. 1'), `Swapping a level 1 card must not offer >1 card: ${btn.textContent}`);
    }
    modal.closest('.modal-back').click(); /* close modal & release lvlupOpen lock */

    /* 4. GM encounter rolls multi-dice damage formulas (2d8+1d4+2) */
    core.setState(s => {
      s.encounter.active = [{
        uid: 'adv-multi', name: 'Golem', type: 'Solitaire', tier: 2,
        difficulty: 14, hpMax: 8, hpMarked: 0, stressMax: 4, stressMarked: 0,
        atkBonus: '+3', atkDamage: '2d8+1d4+2', conditions: [],
      }];
    });
    await views.gm.render(main, null);
    main.querySelector('[data-gmtab="encounter"]').click();
    await new Promise(r => setTimeout(r, 20));
    const dmgBtn = main.querySelector('[data-enc-dmg="adv-multi"]');
    assert.ok(dmgBtn);
    dmgBtn.click();
    await new Promise(r => setTimeout(r, 20));
    const lastGmRoll = core.getState().rolls[0];
    assert.equal(lastGmRoll.notation, '2d8+1d4+2', '2d8+1d4+2 must preserve full multi-dice notation');
    assert.ok(lastGmRoll.total >= 5 && lastGmRoll.total <= 22, `Unexpected total: ${lastGmRoll.total}`);
    const gmBannerDetail = globalThis.document.body.querySelector('.d3d-banner .d3d-detail')?.textContent || '';
    assert.ok(gmBannerDetail.includes('2d8+1d4+2') && gmBannerDetail.includes('(+2)'), `Expected 2d8+1d4+2 (+2) detail, got: ${gmBannerDetail}`);
  } finally {
    i18n.setLang('fr');
    main.remove();
  }
});

/* ==================== Disabled PDF Export & Google Drive Pro Checks ==================== */
test('compliance: sheet omits #btn-export-pdf and settings omits Google Drive Pro card', async () => {
  resetTestState();
  const c = core.newCharacter({ id: 'clean-char', name: 'Lyra' });
  core.saveChar(c);

  const main = new MockElement('main');
  globalThis.document.body.appendChild(main);
  try {
    await views.sheet.render(main, 'clean-char');
    assert.equal(main.querySelector('#btn-export-pdf'), null, 'Sheet must NOT render #btn-export-pdf');
    assert.equal(core.cloudSync, undefined, 'core.cloudSync Pro placeholder must be removed');
    assert.equal(typeof core.exportBackupPayload, 'function');

    main.innerHTML = '';
    await views.settings.render(main);
    assert.doesNotMatch(main.innerHTML, /Google Drive|Option Pro|pro-upcoming/i, 'Settings must NOT render Google Drive Pro card');
  } finally {
    main.remove();
  }
});

test('batch 2 regressions: migrate idempotency, attack gearPenalty, goldpip overflow guard, and armor unequip reset', async () => {
  resetTestState();
  const classes = await core.data('classes', 'fr');
  const subclasses = await core.data('subclasses', 'fr');
  const communities = await core.data('communities', 'fr');
  const armors = await core.data('armors', 'fr');
  const cl = classes[0];
  const sub = subclasses.find(s => s.classId === cl.id);
  const com = communities[0];
  const fullPlate = armors.find(a => /Très lourde/i.test(a.desc));
  assert.ok(cl && sub && com && fullPlate);

  const pc = core.newCharacter({
    id: 'b2-pc',
    name: 'Kaelen',
    classId: cl.id,
    className: cl.fr,
    subclassId: sub.id,
    subclassText: sub.fr,
    community: { id: com.id, fr: com.fr, ability: JSON.parse(JSON.stringify(com.ability)) },
    traits: { agility: 2, strength: 1, finesse: 1, instinct: 0, presence: 0, knowledge: 0 },
    armorId: fullPlate.id,
    armorCard: {
      compendiumId: fullPlate.id,
      name: fullPlate.fr,
      baseScore: fullPlate.armorScore,
      baseMajor: fullPlate.major,
      baseSevere: fullPlate.severe,
      feature: fullPlate.desc,
    },
    weapons: [
      { uid: 'w-ag', name: 'Arc', trait: 'agility', range: 'Proche', dice: 'd6', dmgBonus: 0, dmgType: 'phy', feature: '', hands: 'two', state: 'active', primary: true, secondary: false },
      /* Unequipped overflow weapon with Cumbersome must not affect Finesse */
      { uid: 'w-ovf', name: 'Marteau', trait: 'finesse', range: 'Mêlée', dice: 'd8', dmgBonus: 0, dmgType: 'phy', feature: 'Encombrante : −1 en Finesse.', hands: 'one', state: 'active', primary: false, secondary: false },
    ],
    inventory: [{ itemId: fullPlate.id, name: fullPlate.fr, qty: 1, desc: fullPlate.desc }],
    goldTrack: { handfuls: 9, bags: 10, chests: 1 },
  });
  core.saveChar(pc);

  const main = new MockElement('main');
  globalThis.document.body.appendChild(main);
  try {
    /* 1. Initial render normalizes; second render must NOT rewrite localStorage */
    await views.sheet.render(main, 'b2-pc');
    const origSetItem = globalThis.localStorage.setItem;
    let writes = 0;
    globalThis.localStorage.setItem = (...args) => { writes++; return origSetItem(...args); };
    try {
      await views.sheet.render(main, 'b2-pc');
    } finally {
      globalThis.localStorage.setItem = origSetItem;
    }
    assert.equal(writes, 0, 'Opening an already-migrated character sheet must not rewrite storage');

    /* 2. Equipped Full Plate (-1 Agility) updates [data-dha-atk] and roll mod; unequipped overflow weapon is ignored */
    const atkBtn = main.querySelector('[data-dha-atk="w-ag"]');
    assert.ok(atkBtn);
    assert.equal(atkBtn.textContent.trim(), '+1', 'Button must show effective Agility (+2 - 1 from Very Heavy armor)');
    const finesseVal = main.querySelector('[data-troll="finesse"] .dh-tr-body');
    assert.equal(finesseVal?.textContent.trim(), '+1', 'Unequipped overflow Cumbersome weapon must not penalize Finesse');
    atkBtn.click();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(core.getState().rolls[0].mod, 1, 'rollAttack must use effective trait modifier (+1) including armor gearPenalty');

    /* 3. [data-goldpip] overflow protection at max capacity (chests=1, then bags=10) */
    pc.goldTrack = { handfuls: 9, bags: 9, chests: 1 };
    core.saveChar(pc);
    await views.sheet.render(main, 'b2-pc');
    main.querySelector('[data-goldpip="handfuls:9"]')?.click();
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(pc.goldTrack, { handfuls: 0, bags: 10, chests: 1 }, '10 handfuls converts to 10th bag without wiping bags into a capped chest');

    main.querySelector('[data-goldpip="handfuls:9"]')?.click();
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(pc.goldTrack, { handfuls: 10, bags: 10, chests: 1 }, 'Handfuls pip at bag cap must not destroy 10 handfuls');

    pc.goldTrack = { handfuls: 10, bags: 9, chests: 1 };
    core.saveChar(pc);
    await views.sheet.render(main, 'b2-pc');
    main.querySelector('[data-goldpip="bags:9"]')?.click();
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(pc.goldTrack, { handfuls: 10, bags: 10, chests: 1 }, 'Bags pip at chest cap must not destroy 10 bags');

    /* 4. [data-inv-eq-armor] unequip resets armorId and armorCard stats to unarmored */
    const unequipBtn = main.querySelector(`[data-inv-eq-armor="${fullPlate.id}"]`);
    assert.ok(unequipBtn);
    unequipBtn.click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(pc.armorId, null);
    assert.deepEqual(pc.armorCard, {
      compendiumId: null, name: '', baseScore: 0, baseMajor: 0, baseSevere: 0, feature: '',
    });
  } finally {
    main.remove();
  }
});

test('batch 3 levelup: Tier 2 restricts proficiency/subclass, multiclassTier allows Tier 4 subclass mastery, and domain caps apply', async () => {
  resetTestState();
  const classes = await core.data('classes', 'fr');
  const subclasses = await core.data('subclasses', 'fr');
  const cards = await core.data('domainCards', 'fr');
  const stalwart = subclasses.find(s => s.id === 'rKRxFBlkbh9cDK8K'); // [2, 2, 2]
  const cl = classes.find(x => x.id === stalwart.classId);
  const mcClass = classes.find(x => x.id !== cl.id);
  const mcDomain = mcClass.domains[0];
  const ownCardLv1 = cards.find(cd => cl.domains.includes(cd.domain) && cd.level === 1);
  assert.ok(stalwart && cl && mcClass && ownCardLv1);

  /* 1. Tier 2 (level 1 -> 2) must NOT offer proficiency or subclass */
  const t2Char = core.newCharacter({
    id: 'b3-t2',
    name: 'T2',
    classId: cl.id,
    className: cl.fr,
    subclassId: stalwart.id,
    subclassText: stalwart.fr,
    level: 1,
    domainCards: [{ cardId: ownCardLv1.id, inHand: true }],
  });
  core.saveChar(t2Char);
  await openLevelUp(t2Char, { onDone: () => {} });
  let modal = globalThis.document.body.querySelector('.dh-lvlup');
  assert.ok(modal);
  modal.querySelector('[data-lu-main]').click(); /* step 1 -> 2 */
  assert.equal(modal.querySelector('[data-luopt="proficiency"]'), null, 'Tier 2 must NOT offer +1 Proficiency');
  assert.equal(modal.querySelector('[data-luopt="subclass"]'), null, 'Tier 2 must NOT offer Upgraded Subclass Card');
  modal.closest('.modal-back').click();

  /* 2. Legacy multiclassed character at level 6 -> migrate backfills multiclassTier=3; Tier 3 blocks subclass, Step 3/4 enforce caps */
  const legacyMc = core.newCharacter({
    id: 'b3-mc',
    name: 'Varyn',
    classId: cl.id,
    className: cl.fr,
    subclassId: stalwart.id,
    subclassText: stalwart.fr,
    level: 5,
    subcardCount: 1,
    multiclassed: true,
    multiclassClassId: mcClass.id,
    extraDomains: [mcDomain],
    domainCards: [{ cardId: ownCardLv1.id, inHand: true }],
  });
  core.saveChar(legacyMc);
  const main = new MockElement('main');
  globalThis.document.body.appendChild(main);
  try {
    await views.sheet.render(main, 'b3-mc');
    assert.equal(legacyMc.multiclassTier, 3, 'migrate should backfill multiclassTier=3 for legacy Tier 3 multiclass');

    /* Level 5 -> 6 (still Tier 3): subclass disabled, Step 3 mcDomain caps filter chips at <= 3, Step 4 swap banner uses cap 1 */
    await openLevelUp(legacyMc, { onDone: () => {} });
    modal = globalThis.document.body.querySelector('.dh-lvlup');
    modal.querySelector('[data-lu-main]').click(); /* step 1 -> 2 */
    assert.equal(modal.querySelector('[data-luopt="subclass"]'), null, 'subclass must be locked/omitted during same tier as multiclass (Tier 3)');
    modal.querySelector('[data-luopt="evasion"]').click();
    modal.querySelector('[data-luopt="hitPointSlots"]').click();
    modal.querySelector('[data-lu-main]').click(); /* step 2 -> 3 */
    const mcDomChip = modal.querySelector(`[data-ludom="${mcDomain}"]`);
    assert.ok(mcDomChip);
    mcDomChip.click();
    const lvlChips = [...modal.querySelectorAll('[data-lulvl]')].map(b => b.dataset.lulvl).filter(Boolean);
    assert.deepEqual(lvlChips, ['1', '2', '3'], 'Multiclass domain at level 6 must cap level chips at 1..3');
    modal.querySelector('[data-lupick]').click();
    modal.querySelector('[data-lu-main]').click(); /* step 3 -> 4 */
    modal.querySelector('[data-luswap="0"]').click();
    assert.ok(modal.innerHTML.includes('égal ou inférieur à 1'), 'Step 4 banner must reflect selected swap card level cap (1)');
    modal.closest('.modal-back').click();

    /* 3. Level 7 -> 8 (Tier 4): subclass IS allowed despite Tier 3 multiclass, and unlocks rank group (2 Specialization features) */
    legacyMc.level = 7;
    core.saveChar(legacyMc);
    let doneT4 = false;
    await openLevelUp(legacyMc, { onDone: () => { doneT4 = true; } });
    modal = globalThis.document.body.querySelector('.dh-lvlup');
    const t4Exp = modal.querySelector('#lu-expname');
    if (t4Exp) {
      t4Exp.value = 'Maître stratège';
      t4Exp.dispatchEvent({ type: 'input', target: t4Exp });
    }
    modal.querySelector('[data-lu-main]').click(); /* step 1 -> 2 */
    const subBtnT4 = modal.querySelector('[data-luopt="subclass"]');
    assert.ok(subBtnT4 && !subBtnT4.disabled, 'Tier 4 must allow subclass upgrade even after Tier 3 multiclass');
    subBtnT4.click();
    modal.querySelector('[data-luopt="evasion"]').click();
    modal.querySelector('[data-lu-main]').click(); /* step 2 -> 3 */
    modal.querySelector('[data-lupick]').click();
    modal.querySelector('[data-lu-main]').click(); /* step 3 -> 4 */
    modal.querySelector('[data-lu-main]').click(); /* step 4 -> 5 */
    assert.ok(!modal.innerHTML.includes('Mineur ·'), 'Level-up recap must omit Minor/Mineur from threshold gain');
    modal.querySelector('[data-lu-main]').click(); /* apply */
    assert.equal(doneT4, true);
    assert.equal(legacyMc.subcardCount, 2);
    /* Stalwart has 2 Foundation + 2 Specialization = 4 unlocked features */
    assert.ok(legacyMc.classFeature.includes(stalwart.features[2].name) && legacyMc.classFeature.includes(stalwart.features[3].name));
  } finally {
    main.remove();
  }
});

test('batch 3 create & sheet: Clank Purposeful Design, transformationId localization, and rank badges', async () => {
  resetTestState();
  const classes = await core.data('classes', 'fr');
  const subclasses = await core.data('subclasses', 'fr');
  const ancestries = await core.data('ancestries', 'fr');
  const communities = await core.data('communities', 'fr');
  const weapons = await core.data('weapons', 'fr');
  const armors = await core.data('armors', 'fr');
  const cards = await core.data('domainCards', 'fr');
  const transformationsFr = await core.data('transformations', 'fr');
  const transformationsEn = await core.data('transformations', 'en');

  const stalwart = subclasses.find(s => s.id === 'rKRxFBlkbh9cDK8K'); // [2, 2, 2]
  const cl = classes.find(x => x.id === stalwart.classId);
  const clank = ancestries.find(a => a.id === 'ed8BoLR4SHOpeV00');
  const trVamp = transformationsFr.find(tr => tr.id === 'vampire');
  const trVampEn = transformationsEn.find(tr => tr.id === 'vampire');
  const primaryW = weapons.find(w => w.tier === 1 && !w.secondary && !w.campaign && w.dmgType !== 'mag');
  const armor1 = armors.find(a => a.tier === 1 && !a.campaign);
  const domCards = cards.filter(cd => cl.domains.includes(cd.domain) && cd.level === 1).slice(0, 2);
  assert.ok(stalwart && cl && clank && trVamp && trVampEn && primaryW && armor1 && domCards.length === 2);

  const main = new MockElement('main');
  globalThis.document.body.appendChild(main);
  try {
    await views.create.render(main, 'reset');
    await views.create.render(main, null);

    /* Step 1 Class */
    main.querySelectorAll('.codex-choice').find(b => b.innerHTML.includes(cl.fr)).click();
    await new Promise(r => setTimeout(r, 15));
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 15));

    /* Step 2 Subclass */
    main.querySelectorAll('.codex-choice').find(b => b.innerHTML.includes(stalwart.fr)).click();
    await new Promise(r => setTimeout(r, 15));
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 15));

    /* Step 3 Ancestry (Clank) */
    main.querySelectorAll('.codex-choice').find(b => b.innerHTML.includes(clank.fr)).click();
    await new Promise(r => setTimeout(r, 15));
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 15));

    /* Step 4 Community */
    main.querySelectorAll('.codex-choice').find(b => b.innerHTML.includes(communities[0].fr)).click();
    await new Promise(r => setTimeout(r, 15));
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 15));

    /* Step 5 Traits: assign +2, +1, +1, 0, 0, -1 */
    const traitKeys = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'];
    const mods = ['2', '1', '1', '0', '0', '-1'];
    for (let i = 0; i < traitKeys.length; i++) {
      const sel = main.querySelector(`select[data-trait="${traitKeys[i]}"]`);
      sel.value = mods[i];
      sel.dispatchEvent({ type: 'change', target: sel });
      await new Promise(r => setTimeout(r, 10));
    }
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 15));

    /* Step 6 Equipment */
    main.querySelector(`#wgrid [data-id="${primaryW.id}"]`).click();
    await new Promise(r => setTimeout(r, 10));
    main.querySelector(`#agrid [data-id="${armor1.id}"]`).click();
    await new Promise(r => setTimeout(r, 10));
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 15));

    /* Step 7 Cards */
    for (const dc of domCards) {
      main.querySelector(`#grid [data-id="${dc.id}"]`).click();
      await new Promise(r => setTimeout(r, 10));
    }
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 15));

    /* Step 8 Experiences: select Clank bonus on Experience #2 */
    const exp0 = main.querySelector('input[data-exp="0"]');
    const exp1 = main.querySelector('input[data-exp="1"]');
    exp0.value = 'Horloger';
    exp0.dispatchEvent({ type: 'input', target: exp0 });
    exp1.value = 'Garde du château';
    exp1.dispatchEvent({ type: 'input', target: exp1 });
    main.querySelector('[data-clank-exp="1"]').click();
    await new Promise(r => setTimeout(r, 15));
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 15));

    /* Step 9 Identity: Name + Transformation */
    const nameIn = main.querySelector('#f-name');
    nameIn.value = 'Bram';
    nameIn.dispatchEvent({ type: 'input', target: nameIn });
    const trSel = main.querySelector('#f-transformation');
    trSel.value = trVamp.id;
    trSel.dispatchEvent({ type: 'change', target: trSel });
    main.querySelector('#w-finish').click();
    await new Promise(r => setTimeout(r, 30));

    const created = core.getState().characters.find(x => x.name === 'Bram');
    assert.ok(created, 'Character Bram must be created');
    assert.equal(created.experiences[0].mod, 2);
    assert.equal(created.experiences[1].mod, 3, 'Clank Purposeful Design must grant +3 to chosen Experience');
    assert.equal(created.transformationId, trVamp.id);
    assert.equal(created.transformation, trVamp.fr);
    /* Creation grants all 2 Foundation features of Stalwart */
    assert.ok(created.classFeature.includes(stalwart.features[0].name) && created.classFeature.includes(stalwart.features[1].name));

    /* Render in EN: transformation localizes & tabFeatures shows true rank badges across subcardCount=3 */
    created.subcardCount = 3;
    core.saveChar(created);
    i18n.setLang('en');
    await views.sheet.render(main, created.id);
    assert.equal(created.transformation, trVampEn.fr, 'Transformation must localize when switching to EN');
    main.querySelector('[data-stab="features"]').click();
    await new Promise(r => setTimeout(r, 20));
    const rankTexts = [...main.querySelectorAll('.fbadge.rank')].map(el => el.textContent.trim());
    assert.deepEqual(rankTexts, ['Foundation', 'Foundation', 'Specialization', 'Specialization', 'Mastery', 'Mastery']);
  } finally {
    i18n.setLang('fr');
    main.remove();
  }
});

test('batch 3 sheet: rest double-picks, Long Rest PC count Fear gain, and level decrement confirmation', async () => {
  resetTestState();
  const c = core.newCharacter({
    id: 'b3-rest',
    name: 'Soren',
    level: 3,
    hp: { max: 8, current: 2, active: 8, unlocked: 0 },
    stress: { max: 6, current: 4, active: 6, unlocked: 0 },
    armorSlots: { max: 4, used: 2 },
  });
  core.saveChar(c);
  core.setState(s => { s.fear = 1; s.encounter.pcCount = 5; });

  const main = new MockElement('main');
  globalThis.document.body.appendChild(main);
  try {
    await views.sheet.render(main, 'b3-rest');

    /* 1. Level -1 confirmation modal: Cancel keeps level 3, Confirm drops to level 2 */
    main.querySelector('[data-lvl="-1"]').click();
    await new Promise(r => setTimeout(r, 15));
    const cancelBtn = globalThis.document.body.querySelector('#cm-cancel');
    assert.ok(cancelBtn, 'Level decrement must open confirmModal');
    cancelBtn.click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(c.level, 3, 'Cancelling confirmation must preserve level');

    main.querySelector('[data-lvl="-1"]').click();
    await new Promise(r => setTimeout(r, 15));
    globalThis.document.body.querySelector('#cm-ok').click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(c.level, 2, 'Confirming must decrement level');

    /* 2. Short Rest: pick 'heal' twice (2 × (1d4 + tier)) */
    const origRand = Math.random;
    Math.random = () => 0; /* 1d4 = 1 -> +1 + tier(2) = +3 HP per pick -> +6 total */
    try {
      main.querySelector('#rest-short').click();
      await new Promise(r => setTimeout(r, 15));
      const modal = globalThis.document.body.querySelector('.modal-sheet');
      assert.ok(modal);
      /* Default short rest has stress=1, armor=1 -> decrement both, then increment heal twice */
      modal.querySelector('[data-rmove-dec="stress"]').click();
      modal.querySelector('[data-rmove-dec="armor"]').click();
      modal.querySelector('[data-rmove-inc="heal"]').click();
      modal.querySelector('[data-rmove-inc="heal"]').click();
      assert.equal(modal.querySelector('[data-rmove-val="heal"]').textContent, '2');
      modal.querySelector('#rest-go').click();
      await new Promise(r => setTimeout(r, 20));
      assert.equal(c.hp.current, 8, 'Picking heal twice on Short Rest must heal twice (2 + 3 + 3 = 8)');
      assert.equal(core.getState().fear, 2, 'Short Rest adds 1d4 (1) Fear');

      /* 3. Long Rest: adjust PC count from 5 -> 6, verify Fear gain = 1d4 (1) + 6 = +7 */
      main.querySelector('#rest-long').click();
      await new Promise(r => setTimeout(r, 15));
      const lrModal = globalThis.document.body.querySelector('.modal-sheet');
      assert.equal(lrModal.querySelector('#rest-pc-val').textContent, '5');
      lrModal.querySelector('#rest-pc-inc').click();
      assert.equal(lrModal.querySelector('#rest-pc-val').textContent, '6');
      lrModal.querySelector('#rest-go').click();
      await new Promise(r => setTimeout(r, 20));
      assert.equal(core.getState().fear, 9, 'Long Rest must add 1d4 + pcCount (1 + 6 = 7) Fear');
      assert.equal(core.getState().encounter.pcCount, 6);
    } finally {
      Math.random = origRand;
    }
  } finally {
    main.remove();
  }
});

test('batch 4 create & levelup: class startingItems, multiclass subclass/spellcast flow & magic weapon unlock', async () => {
  resetTestState();
  const classes = await core.data('classes', 'fr');
  const subclasses = await core.data('subclasses', 'fr');
  const ancestries = await core.data('ancestries', 'fr');
  const communities = await core.data('communities', 'fr');
  const weapons = await core.data('weapons', 'fr');
  const armors = await core.data('armors', 'fr');
  const cards = await core.data('domainCards', 'fr');

  /* Warrior (no spellcast) -> creates with startingItems, then multiclasses into Wizard subclass in Tier 3 */
  const warSub = subclasses.find(s => !s.spellcastTrait);
  const warCl = classes.find(x => x.id === warSub.classId);
  const wizSub = subclasses.find(s => s.spellcastTrait === 'knowledge');
  const wizCl = classes.find(x => x.id === wizSub.classId);
  const primaryW = weapons.find(w => w.tier === 1 && !w.secondary && !w.campaign && w.dmgType !== 'mag');
  const armor1 = armors.find(a => a.tier === 1 && !a.campaign);
  const domCards = cards.filter(cd => warCl.domains.includes(cd.domain) && cd.level === 1).slice(0, 2);
  assert.ok(warSub && warCl && wizSub && wizCl && primaryW && armor1 && domCards.length === 2);

  const main = new MockElement('main');
  globalThis.document.body.appendChild(main);
  try {
    await views.create.render(main, 'reset');
    await views.create.render(main, null);

    main.querySelectorAll('.codex-choice').find(b => b.innerHTML.includes(warCl.fr)).click();
    await new Promise(r => setTimeout(r, 10));
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 10));
    main.querySelectorAll('.codex-choice').find(b => b.innerHTML.includes(warSub.fr)).click();
    await new Promise(r => setTimeout(r, 10));
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 10));
    main.querySelectorAll('.codex-choice').find(b => b.innerHTML.includes(ancestries[0].fr)).click();
    await new Promise(r => setTimeout(r, 10));
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 10));
    main.querySelectorAll('.codex-choice').find(b => b.innerHTML.includes(communities[0].fr)).click();
    await new Promise(r => setTimeout(r, 10));
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 10));
    const traitKeys = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'];
    const mods = ['2', '1', '1', '0', '0', '-1'];
    for (let i = 0; i < traitKeys.length; i++) {
      const sel = main.querySelector(`select[data-trait="${traitKeys[i]}"]`);
      sel.value = mods[i];
      sel.dispatchEvent({ type: 'change', target: sel });
      await new Promise(r => setTimeout(r, 15));
    }
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 20));
    main.querySelector(`#wgrid [data-id="${primaryW.id}"]`).click();
    await new Promise(r => setTimeout(r, 15));
    main.querySelector(`#agrid [data-id="${armor1.id}"]`).click();
    await new Promise(r => setTimeout(r, 15));
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 20));
    for (const dc of domCards) {
      main.querySelector(`#grid [data-id="${dc.id}"]`).click();
      await new Promise(r => setTimeout(r, 15));
    }
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 20));
    const exp0 = main.querySelector('input[data-exp="0"]');
    const exp1 = main.querySelector('input[data-exp="1"]');
    exp0.value = 'Garde'; exp0.dispatchEvent({ type: 'input', target: exp0 });
    exp1.value = 'Éclaireur'; exp1.dispatchEvent({ type: 'input', target: exp1 });
    main.querySelector('#w-next').click();
    await new Promise(r => setTimeout(r, 10));
    const nameIn = main.querySelector('#f-name');
    nameIn.value = 'Doran'; nameIn.dispatchEvent({ type: 'input', target: nameIn });
    main.querySelector('#w-finish').click();
    await new Promise(r => setTimeout(r, 25));

    const doran = core.getState().characters.find(x => x.name === 'Doran');
    assert.ok(doran);
    for (const expectedItem of warCl.startingItems) {
      assert.ok(doran.inventory.some(it => it.name === expectedItem.name), `Missing starting item ${expectedItem.name}`);
    }

    /* Before multiclass: martial Warrior cannot see magic weapons in weaponPicker */
    doran.level = 4;
    core.saveChar(doran);
    await views.sheet.render(main, doran.id);
    main.querySelector('[data-wadd]').click();
    await new Promise(r => setTimeout(r, 15));
    const wpModalBefore = globalThis.document.body.querySelector('.dh-picker');
    assert.ok(wpModalBefore.innerHTML.includes('indisponibles'));
    wpModalBefore.querySelector('#wp-cancel').click();

    /* Level up 4 -> 5 with multiclass -> Wizard -> wizSub + domain */
    let doneMc = false;
    await openLevelUp(doran, { onDone: () => { doneMc = true; } });
    const luModal = globalThis.document.body.querySelector('.dh-lvlup');
    const expIn = luModal.querySelector('#lu-expname');
    expIn.value = 'Arcaniste novice';
    expIn.dispatchEvent({ type: 'input', target: expIn });
    luModal.querySelector('[data-lu-main]').click(); // step 1 -> 2
    luModal.querySelector('[data-luopt="multiclass"]').click();
    luModal.querySelector(`[data-lumc="${wizCl.id}"]`).click();
    luModal.querySelector(`[data-lumcs="${wizSub.id}"]`).click();
    luModal.querySelector(`[data-lumcd="${wizCl.domains[0]}"]`).click();
    luModal.querySelector('[data-lu-main]').click(); // step 2 -> 3
    luModal.querySelector('[data-lupick]').click();
    luModal.querySelector('[data-lu-main]').click(); // step 3 -> 4
    luModal.querySelector('[data-lu-main]').click(); // step 4 -> 5
    luModal.querySelector('[data-lu-main]').click(); // apply
    assert.equal(doneMc, true);
    assert.equal(doran.multiclassSubclassId, wizSub.id);
    assert.equal(doran.multiclassSpellcastTrait, wizSub.spellcastTrait);
    assert.ok(doran.classFeature.includes(wizSub.features[0].name), 'Multiclass Foundation feature must be granted');

    /* Sheet features tab displays multiclass Foundation card & weaponPicker now unlocks magic weapons */
    await views.sheet.render(main, doran.id);
    main.querySelector('[data-stab="features"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.ok(main.innerHTML.includes(wizSub.features[0].name));
    main.querySelector('[data-wadd]').click();
    await new Promise(r => setTimeout(r, 15));
    const wpModalAfter = globalThis.document.body.querySelector('.dh-picker');
    assert.ok(wpModalAfter.innerHTML.includes('autorisées (Incantation)'), 'Multiclassing into Spellcast class must unlock magic weapons');
    wpModalAfter.querySelector('#wp-cancel').click();
  } finally {
    main.remove();
  }
});

test('batch 4 sheet: Bare Bones, Vitality, Attuned 4-card cap, Companion 1d6 + upgrades, Weapon modifiers, and Hybrid Beastform', async () => {
  resetTestState();
  const classes = await core.data('classes', 'fr');
  const subclasses = await core.data('subclasses', 'fr');
  const cards = await core.data('domainCards', 'fr');
  const beastforms = await core.data('beastforms', 'fr');
  const druidCl = classes.find(c => c.id === 'ZNwUTCyGCEcidZFv');
  const beastbound = subclasses.find(s => s.id === 'TIUsIlTS1WkK5vr2');
  const rangerCl = classes.find(c => c.id === beastbound.classId);
  const fillerCards = cards.filter(c => !['l5D9kq901JDESaXw', 'sWUlSPOJEaXyQLCj'].includes(c.id)).slice(0, 4);
  assert.ok(druidCl && beastbound && rangerCl && fillerCards.length === 4);

  const pc = core.newCharacter({
    id: 'b4-sheet',
    name: 'Sylva',
    level: 5,
    proficiency: 3,
    classId: druidCl.id,
    className: druidCl.fr,
    subclassId: beastbound.id,
    subclassText: beastbound.fr,
    traits: { agility: 2, strength: 2, finesse: 0, instinct: 1, presence: 1, knowledge: 0 },
    armorId: null,
    armorCard: { compendiumId: null, name: '', baseScore: 0, baseMajor: 0, baseSevere: 0, feature: '' },
    weapons: [
      {
        uid: 'w-rel', name: 'Lame liée', trait: 'agility', range: 'Mêlée', dice: 'd8', dmgBonus: 1, dmgType: 'phy',
        modifiers: { attackBonus: 1, damageLevelBonus: true },
        hands: 'one', state: 'active', primary: true, secondary: false,
      },
      {
        uid: 'w-dd', name: 'Écu double usage', trait: 'strength', range: 'Mêlée', dice: 'd4', dmgBonus: 0, dmgType: 'phy',
        modifiers: { armorScore: 1, primaryMeleeDamage: 1 },
        hands: 'one', state: 'active', primary: false, secondary: true,
      },
      {
        uid: 'w-pomp', name: 'Rapière pompeuse', trait: 'presence', range: 'Mêlée', dice: 'd8', dmgBonus: 0, dmgType: 'phy',
        modifiers: { maxPresence: 0 },
        hands: 'one', state: 'active', primary: false, secondary: false,
      },
    ],
    domainCards: [
      { cardId: 'l5D9kq901JDESaXw', inHand: true }, // Bare Bones
      { cardId: 'sWUlSPOJEaXyQLCj', inHand: true }, // Vitality (should migrate to inHand: false)
      { cardId: fillerCards[0].id, inHand: true },
      { cardId: fillerCards[1].id, inHand: true },
      { cardId: fillerCards[2].id, inHand: true },
    ],
    companion: {
      name: 'Ombre', species: 'Loup', evasion: 10, dice: 'd6', range: 'Mêlée', dmgType: 'phy',
      attackName: 'Morsure', stress: { max: 3, current: 0 },
      experiences: [{ name: 'Pistage', mod: 2 }, { name: 'Alerte', mod: 2 }],
      upgrades: [],
    },
  });
  core.saveChar(pc);

  const main = new MockElement('main');
  globalThis.document.body.appendChild(main);
  try {
    await views.sheet.render(main, 'b4-sheet');

    /* 1. Vitality migrated permanently to vault; Bare Bones gives 3 + Str(2) + Shield(1) = 6 armor, Tier 3 thresholds 13/31 + lvl 5 = 18/36 */
    assert.equal(pc.domainCards.find(d => d.cardId === 'sWUlSPOJEaXyQLCj').inHand, false, 'Vitality must stay vaulted');
    assert.equal(main.querySelector('[data-f="armorScore"]').value, '6', 'Bare Bones (3+2) + Double Duty (+1) = 6 Armor Score');
    assert.equal(main.querySelector('[data-thr="1"]').textContent.trim(), '18');
    assert.equal(main.querySelector('[data-thr="2"]').textContent.trim(), '36');

    /* 2. Companion starts at 1d6 despite proficiency=3 */
    assert.equal(main.querySelector('[data-comp-dmg]').textContent.trim(), '1d6');

    /* 3. Weapon modifiers: Reliable (+1 atk) + Agility(2) = +3; Bonded (+lvl 5) + Double Duty (+1) + base(1) = +7 */
    assert.equal(main.querySelector('[data-dha-atk="w-rel"]').textContent.trim(), '+3');
    assert.equal(main.querySelector('[data-dha-dmg="w-rel"]').textContent.trim(), '3d8+7');
    /* Pompous weapon warning shown & click blocked */
    assert.ok(main.innerHTML.includes('Présence ≤ 0'), 'Pompous warning must be shown when Presence > 0');
    main.querySelector('[data-wroll="2"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(core.getState().rolls.length, 0, 'Pompous weapon with Presence > 0 must block roll');

    /* 4. Cards tab: Vitality has no return button; equipping Attuned armor lowers loadout cap to 4/4 */
    pc.armorId = 'att-test';
    pc.armorCard = {
      compendiumId: 'att-test', name: 'Armure harmonisée', baseScore: 4, baseMajor: 8, baseSevere: 18,
      feature: 'Harmonisée', modifiers: { maxHandDelta: -1, thresholdTierBonus: true },
    };
    core.saveChar(pc);
    await views.sheet.render(main, 'b4-sheet');
    main.querySelector('[data-stab="cards"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(main.querySelector('[data-return-card="sWUlSPOJEaXyQLCj"]'), null, 'Vitality cannot have return-to-hand button');
    assert.ok(main.querySelector('#stab-body .p-head .tag').textContent.includes('4/4 en main'), 'Attuned armor must show 4/4 loadout cap');

    /* 5. Features tab: Companion Training Upgrades + Hybrid Beastform (legendary-hybrid) */
    main.querySelector('[data-stab="features"]').click();
    await new Promise(r => setTimeout(r, 15));
    main.querySelector('[data-comp-up-add="viciousCount"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(main.querySelector('[data-comp-dmg]').textContent.trim(), '2d6', 'viciousCount upgrade must scale companion from 1d6 to 2d6');

    const bfSel = main.querySelector('#bf-pick');
    bfSel.value = 'legendary-hybrid';
    bfSel.dispatchEvent({ type: 'change', target: bfSel });
    await new Promise(r => setTimeout(r, 15));
    const t12Bases = beastforms.filter(b => b.tier <= 2 && !b.hybrid && !b.evolved && b.trait !== 'variable').slice(0, 2);
    for (const b of t12Bases) {
      const cb = main.querySelector(`[data-bf-hbase="${b.id}"]`);
      cb.checked = true;
      cb.dispatchEvent({ type: 'change', target: cb });
    }
    main.querySelector('#bf-activate').click();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(pc.beastform.id, 'legendary-hybrid');
    assert.deepEqual(pc.beastform.baseIds, t12Bases.map(b => b.id));
    assert.equal(pc.beastform.advantages.length, 4);
    assert.equal(pc.beastform.features.length, 2);
  } finally {
    main.remove();
  }
});

/* ==================== 0.8.4-BETA Feature Tests ==================== */
test('v0.8.4: sheet undo, character duplication, GM party summary/notes/Inconscient/Fear shortcuts, and Fan filter', async () => {
  resetTestState();
  const pc = core.newCharacter({
    id: 'u-pc',
    name: 'Soren',
    level: 2,
    hp: { max: 6, current: 5, active: 6, unlocked: 0 },
    stress: { max: 6, current: 1, active: 6, unlocked: 0 },
    hope: { max: 6, current: 3 },
    armorSlots: { max: 12, used: 1 },
    conditions: ['Vulnérable'],
    goldTrack: { handfuls: 2, bags: 0, chests: 0 },
  });
  core.saveChar(pc);

  const main = new MockElement('main');
  globalThis.document.body.appendChild(main);
  try {
    /* 1. Sheet Undo on HP */
    await views.sheet.render(main, 'u-pc');
    assert.equal(main.querySelector('#btn-undo'), null, 'Undo button should stay hidden before mutations');
    main.querySelector('[data-hpbox="0"]').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(pc.hp.current, 0);
    assert.ok(main.querySelector('#btn-undo'), 'Undo button must appear after HP click');
    main.querySelector('#btn-undo').click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(pc.hp.current, 5, 'Undo must restore previous HP');
    assert.equal(main.querySelector('#btn-undo'), null, 'Undo button hides when stack is emptied');

    /* 2. Character duplication from list view */
    await views.chars.render(main, null);
    const dupBtn = main.querySelector('[data-dup="u-pc"]');
    assert.ok(dupBtn, 'Duplicate button must render on character card row');
    dupBtn.click();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(core.getState().characters.length, 2);
    const cloned = core.getState().characters.find(x => x.id !== 'u-pc');
    assert.ok(cloned && cloned.name.includes('Soren') && cloned.name.includes('copie'));

    /* 3. GM Fear quick spend shortcuts */
    await views.gm.render(main, null);
    main.querySelector('[data-gmtab="fear"]').click();
    await new Promise(r => setTimeout(r, 20));
    main.querySelector('#fear-add').click();
    main.querySelector('#fear-add').click();
    main.querySelector('#fear-add').click();
    assert.equal(core.getState().fear, 3);
    main.querySelector('#fear-spend-2').click();
    assert.equal(core.getState().fear, 1, '−2 Major Move shortcut must subtract 2 Fear');
    main.querySelector('#fear-rem').click();
    assert.equal(core.getState().fear, 0);

    /* 4. GM Encounter: party summary, Inconscient condition, adversary notes */
    core.setState(s => {
      s.encounter.active = [{
        uid: 'adv-n1', name: 'Gobelin', type: 'standard', tier: 1,
        difficulty: 11, hpMax: 4, hpMarked: 0, stressMax: 2, stressMarked: 0,
        atkBonus: '+1', atkDamage: '1d6', conditions: [], notes: '',
      }];
    });
    main.querySelector('[data-gmtab="encounter"]').click();
    await new Promise(r => setTimeout(r, 25));
    assert.ok(main.querySelector('[data-party-char="u-pc"]'), 'GM party summary must display saved PC');
    assert.ok(main.innerHTML.includes('Vulnérable'), 'GM party summary must display active PC conditions');
    assert.ok(main.querySelector('[data-enc-cond="adv-n1:Inconscient"]'), 'GM adversary conditions must include Inconscient');
    const notesIn = main.querySelector('[data-enc-notes="adv-n1"]');
    assert.ok(notesIn, 'Adversary card must render freeform GM notes input');
    notesIn.value = 'Sur le pont';
    notesIn.dispatchEvent({ type: 'change', target: notesIn });
    assert.equal(core.getState().encounter.active[0].notes, 'Sur le pont');

    /* 5. Settings toggles & Official/Fan compendium filter */
    await views.settings.render(main, null);
    assert.ok(main.querySelector('#opt-wakelock'), 'Settings must render Wake Lock checkbox');
    const hideFanCb = main.querySelector('#opt-hidefan');
    assert.ok(hideFanCb, 'Settings must render hideFanContent checkbox');
    hideFanCb.checked = true;
    hideFanCb.dispatchEvent({ type: 'change', target: hideFanCb });
    assert.equal(core.getState().settings.hideFanContent, true);

    await views.compendium.render(main, null);
    const cardsTabBtn = main.querySelector('[data-tab="cards"]');
    if (cardsTabBtn) {
      cardsTabBtn.click();
      await new Promise(r => setTimeout(r, 25));
    }
    const officialChip = main.querySelector('[data-source="official"]');
    const fanChip = main.querySelector('[data-source="fan"]');
    assert.ok(officialChip && fanChip, 'Compendium must render Official/Fan filter chips');
    assert.ok(officialChip.classList.contains('active'), 'Official chip defaults active when hideFanContent=true');
    const allCards = await core.data('domainCards');
    const expectedOfficialCount = allCards.filter(x => !x.fan).length;
    assert.ok(main.innerHTML.includes(`${expectedOfficialCount} carte(s)`), `Expected ${expectedOfficialCount} official cards`);
    fanChip.click();
    await new Promise(r => setTimeout(r, 25));
    const expectedFanCount = allCards.filter(x => !!x.fan).length;
    assert.ok(main.innerHTML.includes(`${expectedFanCount} carte(s)`), `Expected ${expectedFanCount} fan cards`);
    main.querySelector('[data-source="all"]').click();
    await new Promise(r => setTimeout(r, 20));
    core.setState(s => { s.settings.hideFanContent = false; });

    /* 6. Backup sanitizer preserves notes, wakeLock, hideFanContent */
    const bkp = core.exportBackupPayload();
    const res = core.importFullBackupFromText(JSON.stringify({
      ...bkp,
      data: {
        ...bkp.data,
        settings: { diceAnim: true, massiveDamageRule: false, wakeLock: true, hideFanContent: true },
      },
    }), 'replace');
    assert.ok(res.total >= 2);
    assert.equal(core.getState().settings.wakeLock, true);
    assert.equal(core.getState().settings.hideFanContent, true);
    assert.equal(core.getState().encounter.active[0].notes, 'Sur le pont');
  } finally {
    main.remove();
  }
});




