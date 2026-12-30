/* Outils du MJ : pool de Peur, comptes à rebours, tracker d'affrontement actif,
   référence complète des règles SRD 2.0, bestiaire (statblocks complets) et environnements */
import { $, $$, el, esc, go, T, data, toast, confirmModal, uid, getState, setState, MAX_SAVED_ENCOUNTERS, sanitizeEncounter } from '../core.js';
import {
  RULES_CONDITIONS, RULES_REST, RULES_ENCOUNTER, RULES_MULTICLASS,
  RULES_THRESHOLDS, RULES_DEATH, RULES_TEAMWORK, RULES_HAZARDS, RULES_CAMPAIGN_FRAMES,
} from '../gmRules.js';
import {
  ADVERSARY_POINT_COST, calcEncounterBudget, calcEncounterSpent, formatAtkBonus,
  computeEquipmentModifiers, calcArmorScore, calcThresholdsDetail, resolveBeastform, calcCompanionStats,
} from '../rules.js';
import { rollDice } from '../dice3d.js';

import { t, getLang } from '../i18n.js';
import { uiIcon } from '../icons.js';
let gmUi = { tab: 'fear', tier: null, type: null, q: '', envTier: null, envQ: '', scenesOpen: null };
const openEncDetails = new Set();
let gmSeq = 0;

const TYPES = ['bruiser', 'horde', 'leader', 'minion', 'ranged', 'skulk', 'social', 'solo', 'standard', 'support'];
/* Noms de types bilingues : ils restaient figés en français même en mode EN. */
const TYPE_KEYS = {
  bruiser: 'gmTypeBruiser', horde: 'gmTypeHorde', leader: 'gmTypeLeader', minion: 'gmTypeMinion',
  ranged: 'gmTypeRanged', skulk: 'gmTypeSkulk', social: 'gmTypeSocial', solo: 'gmTypeSolo',
  standard: 'gmTypeStandard', support: 'gmTypeSupport',
};
const typeLabel = (type) => (TYPE_KEYS[type] ? t(TYPE_KEYS[type]) : type);
const ADV_CONDS = ['Vulnérable', 'Entravé', 'Caché', 'Empoisonné', 'Inconscient'];
/* Libellé de l'onglet Affrontement, partagé par le rendu et la mise à jour live. */
const encTabLabel = (n) => `${t('gmTabEncounter')}${n ? ` (${n})` : ''}`;

export async function render(main, params) {
  const seq = ++gmSeq;
  main.classList.add('wide');
  const st = getState();

  main.innerHTML = `
  <div class="view">
    <h1 class="page-title">${t('gmTitle')}</h1>
    <p class="page-sub">${t('gmSub')}</p>

    <div class="filter-row" id="gm-tabs" style="margin:.8rem 0">
      ${[
        ['fear', 'hourglass', t('gmTabFear')],
        ['encounter', 'crossedSwords', encTabLabel(st.encounter?.active?.length || 0)],
        ['bestiary', 'skull', t('gmTabBestiary')],
        ['environments', 'tree', t('gmTabEnvironments')],
        ['rules', 'rules', t('gmTabRules')],
      ].map(([id, icon, label]) => `<button class="filter-chip ${gmUi.tab === id ? 'active' : ''}" data-gmtab="${id}">${uiIcon(icon)} ${label}</button>`).join('')}
    </div>
    <div id="gm-body"></div>
  </div>`;

  $$('#gm-tabs [data-gmtab]', main).forEach(b => b.addEventListener('click', () => {
    gmUi.tab = b.dataset.gmtab;
    render(main);
  }));

  const body = $('#gm-body', main);
  if (gmUi.tab === 'fear') await drawFear(body, st);
  else if (gmUi.tab === 'encounter') await drawEncounter(body, main, st, seq);
  else if (gmUi.tab === 'bestiary') await drawBestiary(body, main, seq);
  else if (gmUi.tab === 'environments') await drawEnvironments(body, main, seq);
  else if (gmUi.tab === 'rules') await drawRules(body, main);
}

/* ---------- Pool de Peur & comptes à rebours ---------- */
async function drawFear(main, st) {
  main.innerHTML = `
    <div class="section-title" style="margin-top:0">${t('gmFearPool')}</div>
    <div class="card">
      <div class="fear-pool" id="fear-pool"></div>
      <div style="display:flex;gap:.5rem;margin-top:.9rem;flex-wrap:wrap">
        <button class="btn small" id="fear-add">${esc(t('gmFearQuickRoll'))}</button>
        <button class="btn ghost small" id="fear-rem">${esc(t('gmFearQuickSpotlight'))}</button>
        <button class="btn ghost small" id="fear-spend-2">${esc(t('gmFearQuickMajor'))}</button>
        <button class="btn ghost small" id="fear-reset">${t('gmReset')}</button>
      </div>
      <p class="ch-desc" style="margin-top:.7rem;font-size:.78rem">${t('gmFearHint')}</p>
    </div>

    <div class="section-title">${t('gmCountdowns')}</div>
    <div id="cds"></div>
    <div class="card">
      <div style="display:flex;gap:.5rem;flex-wrap:wrap">
        <input type="text" id="cd-new" placeholder="${esc(t('gmCdNamePlaceholder'))}" style="flex:1 1 180px;min-width:0;max-width:100%;background:var(--panel-3);border:1px solid var(--border);color:var(--text);border-radius:10px;padding:.55rem .7rem">
        <select id="cd-max" style="background:var(--panel-3);border:1px solid var(--border);color:var(--text);border-radius:10px;padding:.55rem">
          ${[3, 4, 5, 6, 8, 10, 12].map(n => `<option>${n}</option>`).join('')}
        </select>
        <button class="btn small" id="cd-add">${t('gmAdd')}</button>
      </div>
    </div>

    <div class="section-title">${t('gmGmActs')}</div>
    <div class="card">
      <p class="ch-desc"><b style="color:var(--golden)">${t('gmSpotlight')}</b> — un adversaire agit immédiatement après la mise en avant d'un PJ.</p>
      <p class="ch-desc" style="margin-top:.4rem"><b style="color:var(--golden)">${t('gmFearAct')}</b> — ${t('gmFearActDesc')}</p>
      <p class="ch-desc" style="margin-top:.4rem"><b style="color:var(--golden)">${t('gmStandardAct')}</b> — n'importe quel adversaire agit une fois lorsque les projecteurs passent au MJ.</p>
    </div>`;

  const pool = $('#fear-pool', main);
  const HEX = 'M18 1.5 L34.9 11.25 L34.9 30.75 L18 40.5 L1.1 30.75 L1.1 11.25 Z';
  const HEX_IN = 'M18 9.3 L28.1 15.15 L28.1 26.85 L18 32.7 L7.9 26.85 L7.9 15.15 Z';
  const drawFearPips = () => {
    /* gradient partagé par tous les pips (défini une fois, référencé via url(#fg-hex)) */
    let html = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
      <linearGradient id="fg-hex" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#b8b1ff"/><stop offset="1" stop-color="#7b71e6"/>
      </linearGradient></defs></svg>`;
    for (let i = 0; i < Math.max(st.fear, 12); i++) {
      const on = i < st.fear;
      html += `<button type="button" class="fear-pip ${on ? 'on' : ''}${i === 11 ? ' cap12' : ''}" data-fear="${i}"
        aria-label="${esc(t(on ? 'gmFearPipOff' : 'gmFearPipOn', { n: i + 1 }))}">
        <svg viewBox="0 0 36 42" focusable="false">
          <path class="hex-body" d="${HEX}"/>
          <path class="hex-inner" d="${HEX_IN}"/>
        </svg></button>`;
      if (i === 11) {
        html += `<span class="fear-cap-sep" title="${esc(t('gmFearRecMax'))}" aria-hidden="true">${t('gmFearMax12')}</span>`;
      }
    }
    pool.innerHTML = html;
    $$('.fear-pip', pool).forEach(p => p.addEventListener('click', () => {
      const i = +p.dataset.fear;
      setState(s => { s.fear = (i < s.fear) ? i : i + 1; });
      drawFearPips();
    }));
  };
  drawFearPips();
  $('#fear-add', main).addEventListener('click', () => {
    let n = 0;
    setState(s => { s.fear = Math.min(12, s.fear + 1); n = s.fear; });
    toast(t('gmFearQuickAddToast', { n }));
    drawFearPips();
  });
  $('#fear-rem', main).addEventListener('click', () => {
    let n = 0;
    setState(s => { s.fear = Math.max(0, s.fear - 1); n = s.fear; });
    toast(t('gmFearQuickSpendToast', { d: 1, n }));
    drawFearPips();
  });
  $('#fear-spend-2', main)?.addEventListener('click', () => {
    let spent = 0, n = 0;
    setState(s => {
      spent = Math.min(2, s.fear);
      s.fear = Math.max(0, s.fear - 2);
      n = s.fear;
    });
    if (spent > 0) toast(t('gmFearQuickSpendToast', { d: spent, n }));
    drawFearPips();
  });
  $('#fear-reset', main).addEventListener('click', () => { setState(s => { s.fear = 0; }); drawFearPips(); });

  const cds = $('#cds', main);
  const drawCds = () => {
    cds.innerHTML = '';
    if (!st.countdowns.length) {
      cds.innerHTML = '<div class="empty" style="margin:0 0 .8rem"><div class="e-title">' + t('gmNoCountdown') + '</div><div class="e-sub">' + t('gmTrackEvents') + '</div></div>';
    }
    for (const cd of st.countdowns) {
      const box = el(`<div class="card" style="margin-bottom:.6rem">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:.5rem">
          <span class="li-name">${esc(cd.name)} <span class="tag">${esc(cd.value)}/${esc(cd.max)}</span></span>
          <button class="icon-btn" style="width:30px;height:30px" data-cd-del="${esc(cd.id)}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
        </div>
        <div class="pip-track">
          ${Array.from({ length: cd.max }, (_, i) => `<span class="pip ${i < cd.value ? 'on stress' : ''}" data-cd="${esc(cd.id)}" data-i="${i}"></span>`).join('')}
        </div>
      </div>`);
      cds.appendChild(box);
    }
    $$('.pip[data-cd]', cds).forEach(p => p.addEventListener('click', () => {
      const cd = st.countdowns.find(x => x.id === p.dataset.cd);
      const i = +p.dataset.i;
      cd.value = (i < cd.value) ? i : i + 1;
      if (cd.value >= cd.max) toast(t('gmCountdownDone', { name: cd.name }));
      setState(() => {});
      drawCds();
    }));
    $$('[data-cd-del]', cds).forEach(b => b.addEventListener('click', () => {
      setState(s => { s.countdowns = s.countdowns.filter(x => x.id !== b.dataset.cdDel); });
      drawCds();
    }));
  };
  drawCds();

  $('#cd-add', main).addEventListener('click', () => {
    const name = $('#cd-new', main).value.trim();
    if (!name) { toast(t('gmNameCd')); return; }
    const max = +$('#cd-max', main).value;
    setState(s => { s.countdowns.push({ id: uid(), name, max, value: 0 }); });
    $('#cd-new', main).value = '';
    drawCds();
  });
}

/* ---------- Scènes d'affrontement enregistrées : helpers ---------- */
function cloneEncounterSnapshot(enc, { resetCombat = false } = {}) {
  const clean = sanitizeEncounter(enc);
  delete clean.savedId;
  if (resetCombat) {
    clean.active = clean.active.map(it => ({
      ...it,
      hpMarked: 0,
      stressMarked: 0,
      conditions: [],
    }));
  }
  return JSON.parse(JSON.stringify(clean));
}

function encounterSignature(enc) {
  const clean = sanitizeEncounter(enc);
  const adjKeys = Object.keys(clean.adj || {}).filter(k => clean.adj[k]).sort();
  return JSON.stringify({
    pcCount: clean.pcCount,
    adj: adjKeys,
    environmentId: clean.environmentId || null,
    active: clean.active.map(it => ({
      advId: it.advId || null,
      name: it.name,
      type: it.type,
      tier: it.tier,
      difficulty: it.difficulty,
      hpMax: it.hpMax,
      hpMarked: it.hpMarked,
      stressMax: it.stressMax,
      stressMarked: it.stressMarked,
      major: it.major,
      severe: it.severe,
      atkBonus: it.atkBonus,
      atkName: it.atkName,
      atkDamage: it.atkDamage,
      conditions: [...(it.conditions || [])].sort(),
      notes: it.notes || '',
    })),
  });
}

function hasCombatProgress(enc) {
  return (enc?.active || []).some(it => (it.hpMarked || 0) > 0 || (it.stressMarked || 0) > 0 || (it.conditions || []).length > 0);
}

function suggestSceneName(enc, activeEnv) {
  if (activeEnv) return String(getLang() === 'en' ? (activeEnv.en || activeEnv.fr) : (activeEnv.fr || activeEnv.en)).slice(0, 80);
  const first = enc?.active?.[0]?.name;
  if (first) return String(first).replace(/\s+#\d+$/, '').slice(0, 80);
  return '';
}

function openSceneNameModal({ title, initialName = '', showResetOpt = false, metaText = '', onConfirm }) {
  const back = el(`<div class="modal-back" role="dialog" aria-modal="true"></div>`);
  const sheet = el(`<div class="modal-sheet"></div>`);
  back.appendChild(sheet);
  document.body.appendChild(back);
  const close = () => back.remove();
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  sheet.innerHTML = `
    <h3>${esc(title)}</h3>
    ${metaText ? `<div class="ms-meta" style="margin-bottom:.55rem">${esc(metaText)}</div>` : ''}
    <div class="field">
      <label for="sc-name-in">${esc(t('gmSceneNameLabel'))}</label>
      <input type="text" id="sc-name-in" maxlength="80" placeholder="${esc(t('gmSceneNamePlaceholder'))}">
    </div>
    ${showResetOpt ? `
      <label style="display:flex;align-items:center;gap:.45rem;font-size:.82rem;color:var(--text-dim);margin:.4rem 0 .2rem;cursor:pointer">
        <input type="checkbox" id="sc-reset-cb" style="accent-color:var(--golden)">
        <span>${esc(t('gmSceneResetOnSave'))}</span>
      </label>` : ''}
    <div style="display:flex;gap:.5rem;justify-content:flex-end;margin-top:.85rem">
      <button class="btn ghost small" id="sc-cancel">${t('cancel')}</button>
      <button class="btn small" id="sc-ok">${uiIcon('save')} ${esc(t('gmSceneSave'))}</button>
    </div>`;
  const input = $('#sc-name-in', sheet);
  input.value = initialName;
  const submit = () => {
    const name = input.value.trim().slice(0, 80);
    if (!name) { toast(t('gmSceneNeedName')); input.focus(); return; }
    const resetCombat = !!$('#sc-reset-cb', sheet)?.checked;
    close();
    onConfirm(name, resetCombat);
  };
  $('#sc-cancel', sheet).addEventListener('click', close);
  $('#sc-ok', sheet).addEventListener('click', submit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submit(); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  setTimeout(() => { input.focus(); input.select(); }, 20);
}

/* ---------- Tracker d'Affrontement & Calculateur de Points de Combat ---------- */
async function drawEncounter(body, main, st, seq = gmSeq) {
  const [adversaries, environments, weapons, armors, subclasses, beastforms] = await Promise.all([
    data('adversaries'), data('environments'), data('weapons'), data('armors'), data('subclasses'), data('beastforms'),
  ]);
  if (seq !== gmSeq || !body.isConnected) return;
  st.encounter = st.encounter || { pcCount: 4, adj: {}, active: [], environmentId: null };
  st.savedEncounters = Array.isArray(st.savedEncounters) ? st.savedEncounters : [];
  const enc = st.encounter;
  const savedList = st.savedEncounters;
  const linkedScene = enc.savedId ? savedList.find(s => s.id === enc.savedId) || null : null;
  const isSceneDirty = linkedScene
    ? encounterSignature(enc) !== encounterSignature(linkedScene.encounter)
    : (enc.active.length > 0 || !!enc.environmentId);
  const canSaveInPlace = !!linkedScene && isSceneDirty;
  const canSaveAs = enc.active.length > 0 || !!enc.environmentId || !!linkedScene;
  const scenesOpen = gmUi.scenesOpen === null ? (savedList.length > 0 && !enc.active.length) : gmUi.scenesOpen;
  const pcCount = enc.pcCount || 4;
  const adj = enc.adj || {};
  const budget = calcEncounterBudget(pcCount, adj);
  const spent = calcEncounterSpent(enc.active, pcCount);
  const activeEnv = enc.environmentId ? environments.find(e => e.id === enc.environmentId) : null;
  const envLabel = (env) => getLang() === 'en' ? (env.en || env.fr) : (env.fr || env.en);
  const partyChars = Array.isArray(st.characters) ? st.characters : [];
  const partyCardsHtml = partyChars.length ? partyChars.map(c => {
    const bfMeta = c.beastform?.id ? beastforms.find(b => b.id === c.beastform.id) : null;
    const activeBf = resolveBeastform(bfMeta, c.beastform, beastforms, c.traits || {});
    const equipMods = computeEquipmentModifiers(c, { weapons, armors });
    const effTrait = (k) => (c.traits?.[k] || 0) + (activeBf && activeBf.trait === k ? (activeBf.traitBonus || 0) : 0) + (equipMods.traits?.[k] || 0);
    const eva = Math.max(0, (c.evasion || 0) + (activeBf?.evasionBonus || 0) + (equipMods.evasion || 0));
    const armMax = calcArmorScore(c, { weapons, armors, equipMods, effTrait });
    const thr = calcThresholdsDetail(c, { subclasses, effTrait, weapons, armors, equipMods });
    const compStats = calcCompanionStats(c);
    const hopeMax = Math.max(0, 6 + (compStats?.hopeBonus || 0) - (c.scars || 0));
    const conds = Array.isArray(c.conditions) ? c.conditions : [];
    return `<button type="button" class="card" data-party-char="${esc(c.id)}" style="text-align:left;padding:.55rem .7rem;cursor:pointer;display:flex;flex-direction:column;gap:.25rem;min-width:0">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:.4rem">
        <b style="color:var(--golden);font-size:.86rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.name || t('unnamed'))}</b>
        <span class="tag" style="font-size:.66rem">Niv. ${esc(c.level || 1)}</span>
      </div>
      <div style="font-size:.72rem;color:var(--text-dim)">Éva <b>${eva}</b> · ${esc(t('cmpThresholds'))} <b>${thr.major}/${thr.severe}</b> · Arm <b>${c.armorSlots?.used || 0}/${armMax}</b></div>
      <div style="font-size:.72rem;color:var(--text-dim)">♥ <b>${c.hp?.current ?? 0}/${c.hp?.max ?? 6}</b> · Stress <b>${c.stress?.current ?? 0}/${c.stress?.max ?? 6}</b> · ✦ <b>${c.hope?.current ?? 0}/${hopeMax}</b></div>
      ${conds.length ? `<div style="display:flex;flex-wrap:wrap;gap:.25rem;margin-top:.1rem">${conds.map(cd => `<span class="tag" style="font-size:.64rem;background:rgba(166,46,60,.25);border-color:#d46868;color:#ffb4b4">${esc(cd)}</span>`).join('')}</div>` : ''}
    </button>`;
  }).join('') : '';

  body.innerHTML = `
    ${partyChars.length ? `
    <details class="card" open style="margin-bottom:.85rem">
      <summary style="cursor:pointer;font-size:.84rem;font-weight:700;color:var(--golden)">${esc(t('gmPartySummary'))} (${partyChars.length})</summary>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:.5rem;margin-top:.65rem">${partyCardsHtml}</div>
    </details>` : ''}
    <div class="section-title" style="margin-top:0">${t('gmSavedScenes')}</div>
    <div class="card" style="margin-bottom:.85rem">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:.6rem;flex-wrap:wrap">
        <div style="display:flex;align-items:center;gap:.45rem;flex-wrap:wrap;min-width:0">
          <span style="font-size:.82rem;color:var(--text-dim)">${esc(t('gmSceneActiveLabel'))}</span>
          ${linkedScene
            ? `<b style="color:var(--golden);word-break:break-word">${esc(linkedScene.name)}</b>`
            : `<span style="font-size:.82rem;color:var(--text-faint)">${esc(t('gmSceneDraft'))}</span>`}
          ${linkedScene && isSceneDirty
            ? `<span class="tag" style="border-color:var(--golden);color:var(--golden)">${esc(t('gmSceneModified'))}</span>`
            : ''}
        </div>
        <div style="display:flex;gap:.4rem;flex-wrap:wrap">
          ${canSaveInPlace ? `<button class="btn small" id="enc-scene-save">${uiIcon('save')} ${esc(t('gmSceneSave'))}</button>` : ''}
          <button class="btn ${canSaveInPlace ? 'ghost' : ''} small" id="enc-scene-saveas" ${!canSaveAs ? 'disabled' : ''}>${uiIcon('save')} ${esc(t('gmSceneSaveAs'))}</button>
          <button class="btn ghost small" id="enc-scenes-toggle" aria-expanded="${scenesOpen ? 'true' : 'false'}">${uiIcon('folder')} ${esc(t('gmSavedScenesCount', { n: savedList.length }))}</button>
        </div>
      </div>
      ${scenesOpen ? `
        <div id="enc-scenes-list" style="margin-top:.75rem;padding-top:.75rem;border-top:1px solid var(--border)">
          ${!savedList.length ? `
            <div class="empty" style="margin:0;padding:.9rem .7rem">
              <div class="e-title">${esc(t('gmSceneNoSaved'))}</div>
              <div class="e-sub">${esc(t('gmSceneNoSavedSub'))}</div>
            </div>
          ` : savedList.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).map(sc => {
            const sEnc = sc.encounter || { pcCount: 4, adj: {}, active: [], environmentId: null };
            const sPcs = sEnc.pcCount || 4;
            const sBudget = calcEncounterBudget(sPcs, sEnc.adj || {});
            const sSpent = calcEncounterSpent(sEnc.active || [], sPcs);
            const sEnv = sEnc.environmentId ? environments.find(e => e.id === sEnc.environmentId) : null;
            const isActive = linkedScene?.id === sc.id;
            const sid = esc(sc.id);
            return `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:.55rem;flex-wrap:wrap;padding:.55rem .65rem;margin-bottom:.45rem;border-radius:10px;background:var(--panel-3);border:1px solid ${isActive ? 'var(--golden)' : 'var(--border)'}">
                <div style="min-width:0;flex:1 1 180px">
                  <div class="li-name" style="color:${isActive ? 'var(--golden)' : 'var(--text)'};word-break:break-word">${esc(sc.name)}</div>
                  <div class="ms-meta" style="margin-top:.15rem">${esc(t('gmSceneSaveMeta', { adv: (sEnc.active || []).length, spent: sSpent, budget: sBudget, pcs: sPcs }))}${sEnv ? ` · ${esc(envLabel(sEnv))}` : ''}</div>
                </div>
                <div style="display:flex;gap:.35rem;flex-wrap:wrap;align-items:center">
                  <button class="btn small" data-sc-load="${sid}">${esc(t('gmSceneLoad'))}</button>
                  <button class="icon-btn" style="width:32px;height:32px" data-sc-dup="${sid}" title="${esc(t('gmSceneDuplicate'))}">${uiIcon('copy')}</button>
                  <button class="icon-btn" style="width:32px;height:32px" data-sc-ren="${sid}" title="${esc(t('gmSceneRename'))}">${uiIcon('edit')}</button>
                  <button class="icon-btn" style="width:32px;height:32px" data-sc-del="${sid}" title="${esc(t('gmSceneDelete'))}">${uiIcon('trash')}</button>
                </div>
              </div>`;
          }).join('')}
        </div>` : ''}
    </div>

    <div class="section-title">${t('gmCombatBudget')}</div>
    <div class="card">
      <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:.7rem;margin-bottom:.7rem">
        <div style="display:flex;align-items:center;gap:.5rem">
          <span class="li-name">${t('gmPlayers')}</span>
          <button class="btn ghost small btn-pm" id="enc-pc-dec">−</button>
          <b style="color:var(--golden);font-size:1.1rem;min-width:1.6rem;text-align:center">${pcCount}</b>
          <button class="btn ghost small btn-pm" id="enc-pc-inc">+</button>
        </div>
        <div class="tag" style="font-size:.85rem;padding:.35rem .7rem;${spent > budget ? 'border-color:#d46868;color:#ffb4b4' : ''}">
          ${t('gmSpentLabel')} : <b>${spent}</b> / <b>${budget}</b> ${t('gmPts')}
        </div>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:.45rem;font-size:.76rem">
        ${[
          ['easier', t('gmAdjEasier')],
          ['twoSolos', t('gmAdjTwoSolos')],
          ['extraDmg', t('gmAdjExtraDmg')],
          ['lowerTier', t('gmAdjLowerTier')],
          ['noHeavy', t('gmAdjNoHeavy')],
          ['harder', t('gmAdjHarder')],
        ].map(([k, lbl]) => `
          <label class="filter-chip ${adj[k] ? 'active' : ''}" style="cursor:pointer;display:inline-flex;align-items:center;gap:.35rem">
            <input type="checkbox" data-enc-adj="${k}" ${adj[k] ? 'checked' : ''} style="accent-color:var(--golden)"> ${lbl}
          </label>`).join('')}
      </div>
    </div>

    <div class="section-title">${t('gmActiveEnv')}</div>
    <div class="card">
      <div style="display:flex;gap:.5rem;flex-wrap:wrap;align-items:center">
        <select id="enc-env-sel" style="flex:1 1 200px;min-width:0;max-width:100%;width:100%;background:var(--panel-3);border:1px solid var(--border);color:var(--text);border-radius:10px;padding:.55rem .7rem">
          <option value="">${t('gmNoEnv')}</option>
          ${environments.slice().sort((a, b) => a.tier - b.tier || (a.fr || a.en).localeCompare(b.fr || b.en, 'fr')).map(e =>
            `<option value="${esc(e.id)}" ${enc.environmentId === e.id ? 'selected' : ''}>P${e.tier} · ${esc(e.fr || e.en)}${e.difficulty ? ` (Diff ${e.difficulty})` : ''}</option>`
          ).join('')}
        </select>
        ${activeEnv ? `<button class="btn ghost small" id="enc-env-clear">${t('gmRemoveFromEncounter')}</button>` : ''}
      </div>
      ${activeEnv ? `
        <div style="margin-top:.7rem;padding-top:.7rem;border-top:1px solid var(--border)">
          <div style="display:flex;gap:.5rem;align-items:center;flex-wrap:wrap">
            <b style="color:var(--golden)">${esc(activeEnv.fr || activeEnv.en)}</b>
            <span class="tag">${esc(activeEnv.category)}</span>
            <span class="tag">${T.tiers[activeEnv.tier]}</span>
            ${activeEnv.difficulty ? `<span class="tag">Diff. ${activeEnv.difficulty}</span>` : ''}
          </div>
          <p class="ch-desc" style="margin-top:.35rem">${esc(getLang() === 'en' ? (activeEnv.desc || activeEnv.descFr) : (activeEnv.descFr || activeEnv.desc))}</p>
          ${(getLang() === 'en' ? activeEnv.impulses : activeEnv.impulsesFr) ? `<p class="ch-desc" style="margin-top:.3rem"><b style="color:var(--golden)">${t('gmImpulses')} :</b> ${esc(getLang() === 'en' ? activeEnv.impulses : (activeEnv.impulsesFr || activeEnv.impulses))}</p>` : ''}
          <details style="margin-top:.45rem"><summary style="cursor:pointer;font-size:.8rem;color:var(--golden)">${esc(t('gmEnvFeatures', { n: activeEnv.features.length }))}</summary>
            <div style="margin-top:.45rem">${activeEnv.features.map(f => `<p class="ch-desc" style="margin-bottom:.4rem"><b>${esc(f.name)}</b> <span class="tag">${esc(f.kind)}</span> — ${esc(f.desc)}</p>`).join('')}</div>
          </details>
        </div>` : ''}
    </div>

    <div class="section-title">${esc(t('gmActiveAdv', { n: enc.active.length }))}</div>
    <div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:.8rem">
      <button class="btn small" id="enc-pick-adv">${t('gmAddFromBestiary')}</button>
      <button class="btn ghost small" id="enc-add-custom">${uiIcon('edit')} ${t('gmQuickAdv')}</button>
      ${enc.active.length ? `<button class="btn danger small" id="enc-clear">${t('gmClearScene')}</button>` : ''}
    </div>
    <div id="enc-list"></div>`;

  const listEl = $('#enc-list', body);
  if (!enc.active.length) {
    listEl.innerHTML = `<div class="empty"><div class="e-title">${esc(t('gmSceneEmpty'))}</div><div class="e-sub">${esc(t('gmSceneEmptySub'))}</div></div>`;
  } else {
    for (const inst of enc.active) {
      const def = inst.advId ? adversaries.find(a => a.id === inst.advId) : null;
      const defeated = inst.hpMax > 0 && inst.hpMarked >= inst.hpMax;
      const cost = ADVERSARY_POINT_COST[inst.type] ?? 2;
      const atkHasDice = inst.atkDamage && /\d*d\d+/i.test(String(inst.atkDamage));
      const atkBadge = inst.atkDamage
        ? (atkHasDice
            ? `<button class="btn ghost small" data-enc-dmg="${esc(inst.uid)}" title="Lancer les dégâts (${esc(inst.atkDamage)})">${uiIcon('dice')} ${esc(inst.atkDamage)}</button>`
            : `<span class="tag" style="align-self:center">${uiIcon('crossedSwords')} ${esc(inst.atkDamage)} (fixe)</span>`)
        : '';
      const atkFmt = formatAtkBonus(inst.atkBonus);
      const safeUid = esc(inst.uid);
      const card = el(`<div class="card" style="margin-bottom:.75rem;${defeated ? 'opacity:.62;border-color:rgba(212,104,104,.4)' : ''}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:.5rem;flex-wrap:wrap">
          <div>
            <span class="li-name">${esc(inst.name)}</span>
            <span class="tag">${esc(typeLabel(inst.type))} (${esc(inst.type === 'minion' ? t('gmMinionCost', { n: pcCount }) : t(cost > 1 ? 'gmPoints' : 'gmPoint', { n: cost }))})</span>
            ${defeated ? '<span class="tag" style="background:rgba(166,46,60,.3);border-color:#d46868;color:#ffb4b4">' + t('gmDefeated') + '</span>' : ''}
            <div class="ms-meta" style="margin-top:.2rem">${t('gmDiffShort')} ${esc(inst.difficulty ?? '—')} · ${t('cmpThresholds')} ${esc(inst.major ?? '—')}/${esc(inst.severe ?? '—')}${atkFmt ? ` · ${t('gmAtkShort')} ${esc(atkFmt)}` : ''}</div>
          </div>
          <div style="display:flex;gap:.35rem;flex-wrap:wrap">
            ${atkFmt ? `<button class="btn small" data-enc-atk="${safeUid}" title="${t('gmAtkRoll20')}">${uiIcon('crossedSwords')} ${t('gmAtkShort')} ${esc(atkFmt)}</button>` : ''}
            ${atkBadge}
            <button class="icon-btn" style="width:32px;height:32px" data-enc-del="${safeUid}" title="Retirer"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
          </div>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(170px,100%),1fr));gap:.6rem;margin-top:.65rem">
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:.75rem;color:var(--text-dim);margin-bottom:.25rem">
              <span>${t('gmHpMarked')} : <b style="color:var(--golden)">${esc(inst.hpMarked)}</b> / ${esc(inst.hpMax)}</span>
              <span style="display:inline-flex;gap:.3rem"><button class="btn ghost small btn-pm" data-enc-hp="${safeUid}:-1">−</button><button class="btn ghost small btn-pm" data-enc-hp="${safeUid}:1">+</button></span>
            </div>
            <div class="pip-track">${Array.from({ length: Math.min(20, Math.max(1, inst.hpMax)) }, (_, i) => `<span class="pip ${i < inst.hpMarked ? 'on' : ''}" data-enc-hppip="${safeUid}:${i}"></span>`).join('')}</div>
          </div>
          ${inst.stressMax > 0 ? `
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:.75rem;color:var(--text-dim);margin-bottom:.25rem">
              <span>${t('stress')} : <b style="color:var(--golden)">${esc(inst.stressMarked)}</b> / ${esc(inst.stressMax)}</span>
              <span style="display:inline-flex;gap:.3rem"><button class="btn ghost small btn-pm" data-enc-st="${safeUid}:-1">−</button><button class="btn ghost small btn-pm" data-enc-st="${safeUid}:1">+</button></span>
            </div>
            <div class="pip-track">${Array.from({ length: Math.min(12, inst.stressMax) }, (_, i) => `<span class="pip ${i < inst.stressMarked ? 'on stress' : ''}" data-enc-stpip="${safeUid}:${i}"></span>`).join('')}</div>
          </div>` : ''}
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:.35rem;margin-top:.6rem">
          ${ADV_CONDS.map(cond => {
            const on = (inst.conditions || []).includes(cond);
            return `<button class="filter-chip ${on ? 'active' : ''}" style="padding:.2rem .55rem;font-size:.72rem" data-enc-cond="${safeUid}:${esc(cond)}">${esc(cond)}</button>`;
          }).join('')}
        </div>

        <div style="margin-top:.55rem">
          <input type="text" data-enc-notes="${safeUid}" value="${esc(inst.notes || '')}" maxlength="400" placeholder="${esc(t('gmAdvNotesPlaceholder'))}" style="width:100%;background:var(--panel-3);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:.4rem .6rem;font-size:.78rem">
        </div>

        ${def?.features?.length ? `
          <details style="margin-top:.55rem" data-enc-det="${safeUid}" ${openEncDetails.has(inst.uid) ? 'open' : ''}>
            <summary style="cursor:pointer;font-size:.76rem;color:var(--text-faint)">${esc(t('gmStatblock', { n: def.features.length }))}</summary>
            <div style="margin-top:.4rem">
              ${def.motives ? `<p class="ch-desc" style="font-size:.78rem"><b style="color:var(--golden)">${t('gmMotives')}</b> ${esc(def.motives)}</p>` : ''}
              ${def.features.map(f => `<p class="ch-desc" style="font-size:.78rem;margin-top:.3rem"><b>${esc(f.name)}</b> <span class="tag">${esc(f.kind)}</span> — ${esc(f.desc)}</p>`).join('')}
            </div>
          </details>` : ''}
      </div>`);
      listEl.appendChild(card);
    }
    $$('[data-enc-det]', listEl).forEach(det => det.addEventListener('toggle', () => {
      if (det.open) openEncDetails.add(det.dataset.encDet);
      else openEncDetails.delete(det.dataset.encDet);
    }));
  }

  $('#enc-scenes-toggle', body).addEventListener('click', () => {
    gmUi.scenesOpen = !scenesOpen;
    render(main);
  });
  $('#enc-scene-save', body)?.addEventListener('click', () => {
    if (!linkedScene) return;
    setState(s => {
      const target = (s.savedEncounters || []).find(x => x.id === linkedScene.id);
      if (!target) return;
      target.encounter = cloneEncounterSnapshot(s.encounter);
      target.updatedAt = Date.now();
    });
    toast(t('gmSceneUpdatedToast', { name: linkedScene.name }));
    render(main);
  });
  $('#enc-scene-saveas', body)?.addEventListener('click', () => {
    if (savedList.length >= MAX_SAVED_ENCOUNTERS) {
      toast(t('gmSceneLimitReached', { max: MAX_SAVED_ENCOUNTERS }));
      return;
    }
    const metaText = `${t('gmSceneSaveMeta', { adv: enc.active.length, spent, budget, pcs: pcCount })}${activeEnv ? ` · ${envLabel(activeEnv)}` : ''}`;
    openSceneNameModal({
      title: t('gmSceneSaveModalTitle'),
      initialName: linkedScene ? linkedScene.name : suggestSceneName(enc, activeEnv),
      showResetOpt: hasCombatProgress(enc),
      metaText,
      onConfirm: (name, resetCombat) => {
        const newId = uid();
        const snap = cloneEncounterSnapshot(getState().encounter, { resetCombat });
        setState(s => {
          s.savedEncounters = Array.isArray(s.savedEncounters) ? s.savedEncounters : [];
          s.savedEncounters.push({ id: newId, name, updatedAt: Date.now(), encounter: snap });
          s.encounter.savedId = newId;
        });
        gmUi.scenesOpen = true;
        toast(t('gmSceneSavedToast', { name }));
        render(main);
      },
    });
  });
  $$('[data-sc-load]', body).forEach(b => b.addEventListener('click', async () => {
    const sc = getState().savedEncounters.find(x => x.id === b.dataset.scLoad);
    if (!sc) return;
    const cur = getState().encounter;
    const hasCurrent = (cur.active?.length || 0) > 0 || !!cur.environmentId;
    const curLinked = cur.savedId ? getState().savedEncounters.find(x => x.id === cur.savedId) : null;
    const curDirty = curLinked
      ? encounterSignature(cur) !== encounterSignature(curLinked.encounter)
      : hasCurrent;
    if (hasCurrent && curDirty) {
      const ok = await confirmModal(t('gmSceneLoadConfirm', { name: sc.name }), { danger: true });
      if (!ok) return;
    }
    openEncDetails.clear();
    const loaded = cloneEncounterSnapshot(sc.encounter);
    loaded.savedId = sc.id;
    setState(s => { s.encounter = loaded; });
    toast(t('gmSceneLoadedToast', { name: sc.name }));
    render(main);
  }));
  $$('[data-sc-dup]', body).forEach(b => b.addEventListener('click', () => {
    const sc = getState().savedEncounters.find(x => x.id === b.dataset.scDup);
    if (!sc) return;
    if (getState().savedEncounters.length >= MAX_SAVED_ENCOUNTERS) {
      toast(t('gmSceneLimitReached', { max: MAX_SAVED_ENCOUNTERS }));
      return;
    }
    const suffix = ` (${t('gmSceneCopySuffix')})`;
    const copyName = (sc.name.slice(0, 80 - suffix.length) + suffix).trim();
    setState(s => {
      s.savedEncounters.push({
        id: uid(),
        name: copyName,
        updatedAt: Date.now(),
        encounter: cloneEncounterSnapshot(sc.encounter),
      });
    });
    toast(t('gmSceneDuplicatedToast', { name: copyName }));
    render(main);
  }));
  $$('[data-sc-ren]', body).forEach(b => b.addEventListener('click', () => {
    const sc = getState().savedEncounters.find(x => x.id === b.dataset.scRen);
    if (!sc) return;
    openSceneNameModal({
      title: t('gmSceneRenameModalTitle'),
      initialName: sc.name,
      showResetOpt: false,
      onConfirm: (name) => {
        setState(s => {
          const target = s.savedEncounters.find(x => x.id === sc.id);
          if (target) { target.name = name; target.updatedAt = Date.now(); }
        });
        toast(t('gmSceneRenamedToast', { name }));
        render(main);
      },
    });
  }));
  $$('[data-sc-del]', body).forEach(b => b.addEventListener('click', async () => {
    const sc = getState().savedEncounters.find(x => x.id === b.dataset.scDel);
    if (!sc) return;
    if (!await confirmModal(t('gmSceneDeleteConfirm', { name: sc.name }), { danger: true })) return;
    setState(s => {
      s.savedEncounters = s.savedEncounters.filter(x => x.id !== sc.id);
      if (s.encounter?.savedId === sc.id) delete s.encounter.savedId;
    });
    toast(t('gmSceneDeletedToast', { name: sc.name }));
    render(main);
  }));

  $('#enc-pc-dec', body).addEventListener('click', () => { setState(s => { s.encounter.pcCount = Math.max(1, (s.encounter.pcCount || 4) - 1); }); render(main); });
  $('#enc-pc-inc', body).addEventListener('click', () => { setState(s => { s.encounter.pcCount = Math.min(10, (s.encounter.pcCount || 4) + 1); }); render(main); });
  $$('[data-enc-adj]', body).forEach(cb => cb.addEventListener('change', () => {
    const k = cb.dataset.encAdj;
    setState(s => { s.encounter.adj = s.encounter.adj || {}; s.encounter.adj[k] = cb.checked; });
    render(main);
  }));
  $('#enc-env-sel', body).addEventListener('change', (e) => {
    setState(s => { s.encounter.environmentId = e.target.value || null; });
    render(main);
  });
  $('#enc-env-clear', body)?.addEventListener('click', () => {
    setState(s => { s.encounter.environmentId = null; });
    render(main);
  });
  $('#enc-pick-adv', body).addEventListener('click', () => { gmUi.tab = 'bestiary'; render(main); });
  $('#enc-add-custom', body).addEventListener('click', () => openCustomAdversaryModal(() => render(main)));
  $('#enc-clear', body)?.addEventListener('click', async () => {
    if (!await confirmModal(t('gmClearEncConfirm'), { danger: true })) return;
    openEncDetails.clear();
    setState(s => { s.encounter.active = []; });
    render(main);
  });

  $$('[data-enc-del]', body).forEach(b => b.addEventListener('click', () => {
    openEncDetails.delete(b.dataset.encDel);
    setState(s => { s.encounter.active = s.encounter.active.filter(x => x.uid !== b.dataset.encDel); });
    render(main);
  }));
  $$('[data-enc-hp]', body).forEach(b => b.addEventListener('click', () => {
    const [u, d] = b.dataset.encHp.split(':');
    setState(s => {
      const it = s.encounter.active.find(x => x.uid === u);
      if (it) it.hpMarked = Math.max(0, Math.min(it.hpMax, (it.hpMarked || 0) + Number(d)));
    });
    render(main);
  }));
  $$('[data-enc-hppip]', body).forEach(p => p.addEventListener('click', () => {
    const [u, idx] = p.dataset.encHppip.split(':');
    const i = +idx;
    setState(s => {
      const it = s.encounter.active.find(x => x.uid === u);
      if (it) it.hpMarked = (i < it.hpMarked) ? i : i + 1;
    });
    render(main);
  }));
  $$('[data-enc-st]', body).forEach(b => b.addEventListener('click', () => {
    const [u, d] = b.dataset.encSt.split(':');
    setState(s => {
      const it = s.encounter.active.find(x => x.uid === u);
      if (it) it.stressMarked = Math.max(0, Math.min(it.stressMax, (it.stressMarked || 0) + Number(d)));
    });
    render(main);
  }));
  $$('[data-enc-stpip]', body).forEach(p => p.addEventListener('click', () => {
    const [u, idx] = p.dataset.encStpip.split(':');
    const i = +idx;
    setState(s => {
      const it = s.encounter.active.find(x => x.uid === u);
      if (it) it.stressMarked = (i < it.stressMarked) ? i : i + 1;
    });
    render(main);
  }));
  $$('[data-enc-cond]', body).forEach(b => b.addEventListener('click', () => {
    const [u, cond] = b.dataset.encCond.split(':');
    setState(s => {
      const it = s.encounter.active.find(x => x.uid === u);
      if (!it) return;
      it.conditions = it.conditions || [];
      if (it.conditions.includes(cond)) it.conditions = it.conditions.filter(x => x !== cond);
      else it.conditions.push(cond);
    });
    render(main);
  }));
  $$('[data-enc-atk]', body).forEach(b => b.addEventListener('click', () => {
    const it = st.encounter.active.find(x => x.uid === b.dataset.encAtk);
    if (!it) return;
    const bonus = parseInt(it.atkBonus, 10) || 0;
    const note = bonus ? `1d20${bonus >= 0 ? '+' + bonus : bonus}` : '1d20';
    rollDice(note, { label: `${t('d3dAttackLabel', { name: it.name })}${it.atkName ? ' (' + it.atkName + ')' : ''}` });
  }));
  $$('[data-party-char]', body).forEach(b => b.addEventListener('click', () => {
    go('sheet', b.dataset.partyChar);
  }));
  $$('[data-enc-notes]', body).forEach(inp => inp.addEventListener('change', () => {
    const u = inp.dataset.encNotes;
    const val = inp.value.slice(0, 400);
    setState(s => {
      const it = s.encounter.active.find(x => x.uid === u);
      if (it) it.notes = val;
    });
  }));
  $$('[data-enc-dmg]', body).forEach(b => b.addEventListener('click', () => {
    const it = st.encounter.active.find(x => x.uid === b.dataset.encDmg);
    if (!it || !it.atkDamage) return;
    const raw = String(it.atkDamage).replace(/\s+/g, '');
    const terms = raw.match(/[+-]?(?:\d*d\d+|\d+)/gi);
    if (!terms || !terms.some(x => /d/i.test(x))) { toast(t('gmNotRollable', { x: it.atkDamage })); return; }
    rollDice(terms.join('').replace(/^\+/, ''), { label: t('d3dDamageLabel', { name: it.name }) });
  }));
}

function addAdversaryToEncounter(a) {
  const displayName = getLang() === 'en' ? a.en : (a.fr || a.en);
  setState(s => {
    s.encounter = s.encounter || { pcCount: 4, adj: {}, active: [], environmentId: null };
    const sameCount = s.encounter.active.filter(x => x.advId === a.id).length;
    s.encounter.active.push({
      uid: uid(),
      advId: a.id,
      name: sameCount ? `${displayName} #${sameCount + 1}` : displayName,
      type: a.type || 'standard',
      tier: a.tier || 1,
      difficulty: a.difficulty ?? 12,
      hpMax: Number(a.hp) || 4,
      hpMarked: 0,
      stressMax: Number(a.stress) || 0,
      stressMarked: 0,
      major: a.major ?? null,
      severe: a.severe ?? null,
      atkBonus: a.atkBonus ?? null,
      atkName: a.atkName || '',
      atkDamage: a.atkDamage || '',
      conditions: [],
      notes: '',
    });
  });
  toast(t('gmAdvAdded', { name: displayName }));
}

function openCustomAdversaryModal(onDone) {
  const back = el(`<div class="modal-back" role="dialog" aria-modal="true"></div>`);
  const sheet = el(`<div class="modal-sheet"></div>`);
  back.appendChild(sheet);
  document.body.appendChild(back);
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });
  sheet.innerHTML = `
    <h3>${t('gmNewQuickAdv')}</h3>
    <div class="field"><label>${t('gmName')}</label><input type="text" id="ca-name" placeholder="${esc(t('gmNamePlaceholder'))}"></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:.6rem">
      <div class="field"><label>${t('gmType')}</label>
        <select id="ca-type" style="background:var(--panel-3);border:1px solid var(--border);color:var(--text);border-radius:10px;padding:.5rem;width:100%">
          ${TYPES.map(kind => `<option value="${kind}" ${kind === 'standard' ? 'selected' : ''}>${esc(typeLabel(kind))}</option>`).join('')}
        </select></div>
      <div class="field"><label>${t('sheetDifficulty')}</label><input type="number" id="ca-diff" value="12" min="1" max="30"></div>
      <div class="field"><label>${t('gmHpMax')}</label><input type="number" id="ca-hp" value="5" min="1" max="40"></div>
      <div class="field"><label>${t('gmStressMax')}</label><input type="number" id="ca-st" value="3" min="0" max="20"></div>
      <div class="field"><label>${t('sheetThM')}</label><input type="number" id="ca-maj" value="7" min="1" max="50"></div>
      <div class="field"><label>${t('sheetTh')}</label><input type="number" id="ca-sev" value="14" min="1" max="80"></div>
      <div class="field"><label>${t('gmAtkBonus')}</label><input type="number" id="ca-atk" value="2" min="-5" max="20"></div>
      <div class="field"><label>${t('gmDmgEx')}</label><input type="text" id="ca-dmg" value="1d8+2"></div>
    </div>
    <div style="display:flex;gap:.5rem;justify-content:flex-end;margin-top:.7rem">
      <button class="btn ghost small" id="ca-cancel">${t('cancel')}</button>
      <button class="btn small" id="ca-ok">${t('gmAdd')}</button>
    </div>`;
  $('#ca-cancel', sheet).addEventListener('click', () => back.remove());
  $('#ca-ok', sheet).addEventListener('click', () => {
    const name = $('#ca-name', sheet).value.trim();
    if (!name) { toast(t('gmNeedName')); return; }
    setState(s => {
      s.encounter = s.encounter || { pcCount: 4, adj: {}, active: [], environmentId: null };
      s.encounter.active.push({
        uid: uid(), advId: null, name,
        type: $('#ca-type', sheet).value,
        tier: 1,
        difficulty: parseInt($('#ca-diff', sheet).value, 10) || 12,
        hpMax: parseInt($('#ca-hp', sheet).value, 10) || 5,
        hpMarked: 0,
        stressMax: parseInt($('#ca-st', sheet).value, 10) || 0,
        stressMarked: 0,
        major: parseInt($('#ca-maj', sheet).value, 10) || 7,
        severe: parseInt($('#ca-sev', sheet).value, 10) || 14,
        atkBonus: parseInt($('#ca-atk', sheet).value, 10) || 0,
        atkName: t('sheetAttack'),
        atkDamage: $('#ca-dmg', sheet).value.trim() || '1d8',
        conditions: [],
      });
    });
    back.remove();
    onDone();
  });
}

/* ---------- Bestiaire : statblocks complets SRD 2.0 ---------- */
async function drawBestiary(body, main, seq = gmSeq) {
  const all = (await data('adversaries')).sort((a, b) => (a.fr || a.en).localeCompare(b.fr || b.en, 'fr'));
  if (seq !== gmSeq || !body.isConnected) return;

  body.innerHTML = `
    <div class="search-bar" style="margin-bottom:.6rem">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
      <input type="text" id="gm-q" placeholder="${esc(t('gmSearchAdv'))}" value="${esc(gmUi.q)}">
    </div>
    <div class="filter-row" style="margin-bottom:.4rem">
      <button class="filter-chip ${gmUi.tier === null ? 'active' : ''}" data-btier="">${t('sheetAllTiers')}</button>
      ${[1, 2, 3, 4].map(n => `<button class="filter-chip ${gmUi.tier === n ? 'active' : ''}" data-btier="${n}">${esc(t('gmTier', { n }))}</button>`).join('')}
    </div>
    <div class="filter-row" style="margin-bottom:.8rem">
      <button class="filter-chip ${gmUi.type === null ? 'active' : ''}" data-btype="">${t('gmAllTypes')}</button>
      ${TYPES.map(kind => `<button class="filter-chip ${gmUi.type === kind ? 'active' : ''}" data-btype="${kind}">${esc(typeLabel(kind))}</button>`).join('')}
    </div>
    <p class="page-sub" id="gm-adv-count"></p>
    <div id="gm-adv-list"></div>`;

  const renderList = () => {
    const list = all
      .filter(a => (!gmUi.tier || a.tier === gmUi.tier) && (!gmUi.type || a.type === gmUi.type))
      .filter(a => !gmUi.q || ((a.fr || '') + ' ' + a.en + ' ' + a.desc).toLowerCase().includes(gmUi.q));
    $('#gm-adv-count', body).textContent = `${list.length} ${t('gmAdversariesCount')}`;
    const advList = $('#gm-adv-list', body);
    advList.innerHTML = '';
    for (const a of list) {
      const atkFmt = formatAtkBonus(a.atkBonus);
      const box = el(`<details class="rules-block adv-block">
        <summary><b>${esc(getLang() === 'en' ? a.en : (a.fr || a.en))}</b> <span class="tag">${esc(typeLabel(a.type))}</span> <span class="ms-meta" style="display:inline">${T.tiers[a.tier]} · ${t('gmDiffShort')} ${a.difficulty ?? '—'} · ${t('hitPoints')} ${a.hp ?? '—'} · ${t('stress')} ${a.stress ?? '—'}</span></summary>
        <div style="display:flex;gap:.5rem;margin-bottom:.55rem;flex-wrap:wrap">
          <button class="btn small" data-add-enc="${a.id}">${t('gmAddEnc')}</button>
          ${atkFmt ? `<button class="btn ghost small" data-adv-atk="${a.id}">${uiIcon('dice')} ${t('gmAtkShort')} ${esc(atkFmt)}</button>` : ''}
        </div>
        <div class="statblock">
          <div class="sb-row"><span class="sb-k">${t('hitPoints')}</span><span class="sb-v">${a.hp ?? '—'}</span><span class="sb-k">${t('stress')}</span><span class="sb-v">${a.stress ?? '—'}</span><span class="sb-k">${t('cmpThresholds')}</span><span class="sb-v">${a.major ?? '—'} / ${a.severe ?? '—'}</span>${a.horde ? `<span class="sb-k">${t('gmHorde')}</span><span class="sb-v">${a.horde}/${t('hitPoints')}</span>` : ''}</div>
          ${a.atkName ? `<div class="sb-row"><span class="sb-k">${t('gmAtkShort')}</span><span class="sb-v">${esc(atkFmt || '—')}</span><span class="sb-k">${t('sheetAttack')}</span><span class="sb-v">${esc(a.atkName)} (${esc(a.atkRange)})</span><span class="sb-k">${t('sheetDamage')}</span><span class="sb-v">${esc(a.atkDamage || '—')}</span></div>` : ''}
          ${a.experience ? `<div class="sb-row"><span class="sb-k">${t('sheetExperience')}</span><span class="sb-v">${esc(a.experience)}</span></div>` : ''}
        </div>
        <p class="ch-desc">${esc(a.desc)}</p>
        ${a.motives ? `<p class="ch-desc"><b style="color:var(--golden)">${t('sheetMotives')} :</b> ${esc(a.motives)}</p>` : ''}
        <div class="section-title" style="margin-top:.6rem">${t('sheetFeatures')}</div>
        ${a.features.map(f => `<p class="ch-desc" style="margin-bottom:.5rem"><b>${esc(f.name)}</b> <span class="tag">${esc(f.kind)}</span> — ${esc(f.desc)}</p>`).join('')}
      </details>`);
      advList.appendChild(box);
    }
    $$('[data-add-enc]', advList).forEach(b => b.addEventListener('click', () => {
      const a = all.find(x => x.id === b.dataset.addEnc);
      if (a) {
        addAdversaryToEncounter(a);
        const encTab = $('[data-gmtab="encounter"]', main);
        if (encTab) {
          const textNode = Array.from(encTab.childNodes).find(n => n.nodeType === 3 && n.textContent.trim());
          if (textNode) textNode.textContent = ' ' + encTabLabel(getState().encounter.active.length);
          else encTab.innerHTML = `${uiIcon('crossedSwords')} ${encTabLabel(getState().encounter.active.length)}`;
        }
      }
    }));
    $$('[data-adv-atk]', advList).forEach(b => b.addEventListener('click', () => {
      const a = all.find(x => x.id === b.dataset.advAtk);
      if (!a) return;
      const bonus = parseInt(a.atkBonus, 10) || 0;
      rollDice(bonus ? `1d20${bonus >= 0 ? '+' + bonus : bonus}` : '1d20', { label: t('d3dAttackLabel', { name: getLang() === 'en' ? a.en : (a.fr || a.en) }) });
    }));
  };
  renderList();

  $('#gm-q', body).addEventListener('input', (e) => { gmUi.q = e.target.value.toLowerCase(); renderList(); });
  $$('[data-btier]', body).forEach(b => b.addEventListener('click', () => {
    gmUi.tier = b.dataset.btier ? +b.dataset.btier : null;
    $$('[data-btier]', body).forEach(x => x.classList.toggle('active', (x.dataset.btier ? +x.dataset.btier : null) === gmUi.tier));
    renderList();
  }));
  $$('[data-btype]', body).forEach(b => b.addEventListener('click', () => {
    gmUi.type = b.dataset.btype || null;
    $$('[data-btype]', body).forEach(x => x.classList.toggle('active', (x.dataset.btype || null) === gmUi.type));
    renderList();
  }));
}

/* ---------- Environnements SRD 2.0 ---------- */
async function drawEnvironments(body, main, seq = gmSeq) {
  const all = (await data('environments')).sort((a, b) => a.tier - b.tier || (a.fr || a.en).localeCompare(b.fr || b.en, 'fr'));
  if (seq !== gmSeq || !body.isConnected) return;

  body.innerHTML = `
    <div class="search-bar" style="margin-bottom:.6rem">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
      <input type="text" id="gm-env-q" placeholder="${esc(t('gmSearchEnv'))}" value="${esc(gmUi.envQ)}">
    </div>
    <div class="filter-row" style="margin-bottom:.8rem">
      <button class="filter-chip ${gmUi.envTier === null ? 'active' : ''}" data-etier="">${t('sheetAllTiers')}</button>
      ${[1, 2, 3, 4].map(n => `<button class="filter-chip ${gmUi.envTier === n ? 'active' : ''}" data-etier="${n}">${esc(t('gmTier', { n }))}</button>`).join('')}
    </div>
    <p class="page-sub" id="gm-env-count"></p>
    <div id="gm-env-list"></div>`;

  const renderList = () => {
    const list = all
      .filter(e => (!gmUi.envTier || e.tier === gmUi.envTier))
      .filter(e => !gmUi.envQ || ((e.fr || '') + ' ' + e.en + ' ' + (e.descFr || '') + ' ' + e.desc).toLowerCase().includes(gmUi.envQ));
    $('#gm-env-count', body).textContent = `${list.length} ${t('gmEnvironmentsCount')}`;
    const envList = $('#gm-env-list', body);
    envList.innerHTML = '';
    for (const e of list) {
      const box = el(`<details class="rules-block adv-block">
        <summary><b>${esc(e.fr || e.en)}</b>${e.fr && getLang() !== 'en' ? ` <span class="ms-meta" style="display:inline">(${esc(e.en)})</span>` : ''} <span class="tag">${esc(e.category)}</span> <span class="ms-meta" style="display:inline">${T.tiers[e.tier]}${e.difficulty ? ' · ' + t('gmDifficulty') + ' ' + e.difficulty : ''}</span></summary>
        <div style="margin-bottom:.55rem">
          <button class="btn small" data-set-env="${e.id}">${t('gmActivateEnv')}</button>
        </div>
        <p class="ch-desc">${esc(getLang() === 'en' ? (e.desc || e.descFr) : (e.descFr || e.desc))}</p>
        ${(getLang() === 'en' ? e.impulses : e.impulsesFr) ? `<p class="ch-desc"><b style="color:var(--golden)">${t('gmImpulses')} :</b> ${esc(getLang() === 'en' ? e.impulses : (e.impulsesFr || e.impulses))}</p>` : ''}
        ${e.adversaries ? `<p class="ch-desc"><b style="color:var(--golden)">${t('gmPotentialAdv')} :</b> ${esc(e.adversaries)}</p>` : ''}
        <div class="section-title" style="margin-top:.6rem">${t('sheetFeatures')}</div>
        ${e.features.map(f => `<p class="ch-desc" style="margin-bottom:.5rem"><b>${esc(f.name)}</b> <span class="tag">${esc(f.kind)}</span> — ${esc(f.desc)}</p>`).join('')}
      </details>`);
      envList.appendChild(box);
    }
    $$('[data-set-env]', envList).forEach(b => b.addEventListener('click', () => {
      const e = all.find(x => x.id === b.dataset.setEnv);
      if (!e) return;
      setState(s => { s.encounter = s.encounter || { pcCount: 4, adj: {}, active: [], environmentId: null }; s.encounter.environmentId = e.id; });
      toast(t('gmEnvActivated', { name: e.fr || e.en }));
    }));
  };
  renderList();

  $('#gm-env-q', body).addEventListener('input', (e) => { gmUi.envQ = e.target.value.toLowerCase(); renderList(); });
  $$('[data-etier]', body).forEach(b => b.addEventListener('click', () => {
    gmUi.envTier = b.dataset.etier ? +b.dataset.etier : null;
    $$('[data-etier]', body).forEach(x => x.classList.toggle('active', (x.dataset.etier ? +x.dataset.etier : null) === gmUi.envTier));
    renderList();
  }));
}

/* ---------- Référence complète de règles SRD 2.0 ---------- */
async function drawRules(body, main) {
  body.innerHTML = `
    <details class="rules-block" open>
      <summary>${t('gmThresholdsArmor')}</summary>
      <div class="card"><p class="ch-desc">${esc(RULES_THRESHOLDS.desc)}</p></div>
    </details>

    <details class="rules-block">
      <summary>${t('gmDeathMoves')}</summary>
      ${RULES_DEATH.map(r => `<div class="card" style="margin-bottom:.5rem"><b style="color:var(--golden)">${esc(r.name)}</b> <span class="tag">${esc(r.tag)}</span><p class="ch-desc" style="margin-top:.3rem">${esc(r.desc)}</p></div>`).join('')}
    </details>

    <details class="rules-block">
      <summary>${t('gmTeamwork')}</summary>
      ${RULES_TEAMWORK.map(r => `<div class="card" style="margin-bottom:.5rem"><b style="color:var(--golden)">${esc(r.name)}</b> <span class="tag">${esc(r.tag)}</span><p class="ch-desc" style="margin-top:.3rem">${esc(r.desc)}</p></div>`).join('')}
    </details>

    <details class="rules-block">
      <summary>${t('gmConditions')}</summary>
      ${RULES_CONDITIONS.map(c => `<div class="card" style="margin-bottom:.5rem"><b style="color:var(--golden)">${esc(c.name)}</b> <span class="tag">${esc(c.tag)}</span><p class="ch-desc" style="margin-top:.3rem">${esc(c.desc)}</p></div>`).join('')}
    </details>

    <details class="rules-block">
      <summary>${t('gmRestDowntime')}</summary>
      ${RULES_REST.map(r => `<div class="card" style="margin-bottom:.5rem"><b style="color:var(--golden)">${esc(r.name)}</b> <span class="tag">${esc(r.tag)}</span><p class="ch-desc" style="margin-top:.3rem">${esc(r.desc)}</p></div>`).join('')}
    </details>

    <details class="rules-block">
      <summary>${t('gmDangers')}</summary>
      ${RULES_HAZARDS.map(r => `<div class="card" style="margin-bottom:.5rem"><b style="color:var(--golden)">${esc(r.name)}</b> <span class="tag">${esc(r.tag)}</span><p class="ch-desc" style="margin-top:.3rem">${esc(r.desc)}</p></div>`).join('')}
    </details>

    <details class="rules-block">
      <summary>${t('gmBalancedEnc')}</summary>
      <div class="card"><p class="ch-desc">${esc(RULES_ENCOUNTER.points)}</p>
        <ul class="rules-list">${RULES_ENCOUNTER.spend.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
        <p class="ch-desc" style="margin-top:.4rem">${esc(RULES_ENCOUNTER.defeated)}</p></div>
    </details>

    <details class="rules-block">
      <summary>${t('gmMulticlass')}</summary>
      <div class="card"><p class="ch-desc">${esc(RULES_MULTICLASS.when)}</p>
        <ul class="rules-list">${RULES_MULTICLASS.what.map(w => `<li>${esc(w)}</li>`).join('')}</ul>
        <p class="ch-desc" style="margin-top:.4rem">${esc(RULES_MULTICLASS.cards)}</p></div>
    </details>

    <details class="rules-block">
      <summary>${t('gmCampaignFrames')}</summary>
      ${RULES_CAMPAIGN_FRAMES.map(r => `<div class="card" style="margin-bottom:.5rem"><b style="color:var(--golden)">${esc(r.name)}</b> <span class="tag">${esc(r.tag)}</span><p class="ch-desc" style="margin-top:.3rem">${esc(r.desc)}</p></div>`).join('')}
    </details>`;
}
