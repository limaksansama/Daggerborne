/* Montée en niveau — assistant interactif en 5 étapes (wizard).
   Règles (livre FR, chap. 2) : récompense de palier aux niveaux 2/5/8
   (nouvelle Expérience à +2, +1 Maîtrise, et aux niveaux 5/8 les coches de
   traits sont effacées) ; seuils de dégâts +1 automatique ; deux
   améliorations au choix parmi les options du palier ; une carte de domaine
   obligatoire ; un échange de carte facultatif.
   Interface : en-tête fixe avec barre de progression, corps défilant unique,
   pied sticky ; geste retour Android = étape précédente (popstate). */
import { $, $$, el, esc, data, toast, saveChar, T, addToHand } from '../core.js';

import { t, getLang } from '../i18n.js';
import { unlockedSubclassFeatures, calcMaxLoadout, isPermanentVaultCard, COMPANION_UPGRADES, BEASTBOUND_SUBCLASS_ID } from '../rules.js';
/* Descriptions bilingues : le contenu était figé en français même en mode EN. */
export const LEVELUP_OPTIONS = {
  attributes: ['Gagnez un bonus de +1 à deux traits non cochés, puis cochez-les.',
               'Gain +1 to two unmarked traits, then mark them.'],
  hitPointSlots: ['Gagnez de façon permanente un emplacement de PV.',
                  'Permanently gain one Hit Point slot.'],
  stressSlots: ['Gagnez de façon permanente un emplacement de Stress.',
                'Permanently gain one Stress slot.'],
  experiences: ['Gagnez de façon permanente un bonus de +1 à deux Expériences.',
                'Permanently gain +1 to two Experiences.'],
  domainCard: ['Choisissez une carte de domaine supplémentaire de votre niveau ou inférieur dans un domaine accessible.',
               'Take an additional domain card of your level or lower from an accessible domain.'],
  evasion: ['Gagnez de façon permanente un bonus de +1 à votre Évasion.',
            'Permanently gain +1 to your Evasion.'],
  subclass: ['Prenez une carte de sous-classe améliorée. Rayez ensuite l\'option de Multiclassage pour ce palier.',
             'Take an upgraded subclass card. Then cross out the Multiclass option for this tier.'],
  proficiency: ['Augmentez votre Maîtrise de +1. (Option à double coût : elle consomme vos 2 points d\'amélioration.)',
                'Increase your Proficiency by 1. (Double-cost option: it uses both upgrade points.)'],
  multiclass: ['Multiclassage : choisissez une classe supplémentaire. Rayez l\'option « carte de sous-classe » et l\'autre multiclassage de ce palier.',
               'Multiclass: choose an additional class. Cross out the subclass card option and the other multiclass option for this tier.'],
};
const optionLabel = (id) => {
  const entry = LEVELUP_OPTIONS[id];
  if (!entry) return id;
  return getLang() === 'en' ? entry[1] : entry[0];
};
/* structure du wizard : une seule fonction render() qui redessine l'étape courante */
const TIER_OF = (lvl) => (lvl <= 1 ? 1 : lvl <= 4 ? 2 : lvl <= 7 ? 3 : 4);
const TRAIT_KEYS = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'];
/* fonction (et non constante) : le titre doit suivre la langue courante */
const stepTitles = () => [
  t('lvlStepReward'), t('lvlStepUpgrades'), t('lvlStepCards'), t('lvlStepSwap'), t('createResume'),
];

/* ---------- validation ---------- */
export function traitsAvailable(c) {
  return TRAIT_KEYS.filter(k => !c.traitMarks?.includes(k));
}
export function canLevelUp(c) { return c.level < 10; }

/* compteur d'utilisation d'une option sur le palier en cours (affiché [n/N]) */
function tierCounts(c, newTier) {
  const used = c.tierUses?.[newTier] || {};
  return {
    attributes: [used.attributes || 0, 3],
    hitPointSlots: [used.hitPointSlots || 0, 2],
    stressSlots: [used.stressSlots || 0, 2],
    experiences: [used.experiences || 0, 2],
    domainCard: [used.domainCard || 0, 1],
    evasion: [used.evasion || 0, 1],
    subclass: [used.subclass || 0, 1],
    proficiency: [used.proficiency || 0, 1],
    multiclass: [used.multiclass || 0, 1],
  };
}

/* ---------- WIZARD ---------- */
/* drapeau synchrone module : un seul wizard à la fois. Un check DOM ne suffit pas :
   entre le 1er clic et l'ajout de la modal il y a un await data() pendant lequel
   un 2e clic (double-tap mobile) passe aussi le garde-fou. */
let lvlupOpen = false;

export async function openLevelUp(c, ctx) {
  if (lvlupOpen) return;
  lvlupOpen = true;
  try {
    await runLevelUpWizard(c, ctx);
  } catch (e) {
    /* échec du chargement/setup : libère le drapeau, sinon plus aucune montée
       de niveau ne serait possible jusqu'au rechargement */
    lvlupOpen = false;
    throw e;
  }
}

async function runLevelUpWizard(c, ctx) {
  const [classes, subclasses, cards, domains, armors, weapons] = await Promise.all([
    data('classes'), data('subclasses'), data('domainCards'), data('domains'), data('armors'), data('weapons'),
  ]);
  const cl = classes.find(x => x.id === c.classId);
  const newLevel = c.level + 1;
  const newTier = TIER_OF(newLevel);
  const reward = newLevel === 2 || newLevel === 5 || newLevel === 8;

  const wiz = {
    step: 1,                       /* étape courante 1..5 */
    expName: '',                   /* ét.1 : nom de la nouvelle Expérience */
    choices: [],                   /* ét.2 : ids d'options (2 points) */
    traitPicks: [],                /* ét.2 : 2 traits pour 'attributes' */
    expPicks: [],                  /* ét.2 : 2 indices d'Expériences */
    profChecks: 0,                 /* ét.2 : cases Maîtrise cochées (0..2) */
    multiclassId: null,
    mcSubId: null,                 /* sous-classe choisie pour le multiclassage */
    mcSpellcastTrait: null,        /* trait d'Incantation choisi si différent */
    mcDomain: null,                /* domaine choisi pour la classe secondaire */
    compUpgrade: null,             /* entraînement compagnon optionnel (Beastbound) */
    cardPicks: [],                 /* ét.3 : ids de cartes sélectionnées */
    swapIndex: null,               /* ét.4 : index de carte à échanger */
    swapPick: null,                /* ét.4 : id de la carte de remplacement */
    q: '', domFilter: '', lvlFilter: '',
    openCard: null,                /* accordéon : id de carte dépliée */
    openSwapList: null,            /* ét.4 : index de carte dont la liste est dépliée */
  };
  const mcSubObj = () => (wiz.mcSubId ? subclasses.find(s => s.id === wiz.mcSubId) : null);
  const primarySubObj = () => (c.subclassId ? subclasses.find(s => s.id === c.subclassId) : null);
  const mcSpellcastChoices = () => {
    const pTrait = primarySubObj()?.spellcastTrait || null;
    const mTrait = mcSubObj()?.spellcastTrait || null;
    if (!pTrait && !mTrait) return [];
    if (pTrait && mTrait && pTrait !== mTrait) return [pTrait, mTrait];
    return [pTrait || mTrait];
  };
  const needsMcSpellcastPick = () => mcSpellcastChoices().length > 1;
  const isBeastboundActive = () => (
    c.subclassId === BEASTBOUND_SUBCLASS_ID
    || c.multiclassSubclassId === BEASTBOUND_SUBCLASS_ID
    || c.multiclassSubId === BEASTBOUND_SUBCLASS_ID
    || wiz.mcSubId === BEASTBOUND_SUBCLASS_ID
    || !!c.companion
  );
  /* quota de cartes pour l'étape 3 : 1 par défaut, 2 si l'option domainCard est prise */
  const cardQuota = () => (wiz.choices.filter(x => x === 'domainCard').length ? 2 : 1);
  /* points d'amélioration consommés : 1 par option, Maîtrise = 2 (via ses deux cases),
     Multiclassage = 2 (option à double coût) */
  const pts = () => wiz.choices.filter(x => x !== 'proficiency' && x !== 'multiclass').length
    + (wiz.choices.includes('proficiency') ? wiz.profChecks : 0)
    + (wiz.choices.includes('multiclass') ? 2 : 0);
  /* validité de l'étape 2 */
  const step2Valid = () => pts() === 2
    && (!wiz.choices.includes('proficiency') || wiz.profChecks === 2)
    && (!wiz.choices.includes('attributes') || wiz.traitPicks.length === 2)
    && (!wiz.choices.includes('experiences') || wiz.expPicks.length === 2)
    && (!wiz.choices.includes('multiclass') || (!!wiz.multiclassId && !!wiz.mcSubId && !!wiz.mcDomain && (!needsMcSpellcastPick() || !!wiz.mcSpellcastTrait)))
    && !(wiz.choices.includes('multiclass') && wiz.choices.includes('subclass'));
  /* liste d'Expériences incluant celle créée à l'étape 1 */
  const expList = () => {
    const list = c.experiences.map((e, i) => ({ ...e, idx: i }));
    if (reward && wiz.expName.trim()) list.push({ name: wiz.expName.trim(), mod: 2, idx: list.length, isNew: true });
    return list;
  };
  const ownedIds = () => c.domainCards.map(x => x.cardId);
  /* domaines accessibles : ceux de la classe (+ domaines de multiclassage déjà acquis),
     et dès le palier courant le domaine choisi via l'option multiclassage (sélectionnable
     à l'étape 3 de la même montée de niveau). */
  const myDomains = () => {
    const d = [...(cl?.domains || [])];
    if (c.extraDomains?.length) d.push(...c.extraDomains);
    if (wiz.choices.includes('multiclass') && wiz.mcDomain && !d.includes(wiz.mcDomain)) d.push(wiz.mcDomain);
    return d;
  };
  /* niveau max des cartes d'un domaine : pleine puissance pour les domaines
     de classe, plafonné à ceil(niveau/2) pour les domaines de multiclassage */
  const domainLevelCap = (dom) => {
    if (cl?.domains?.includes(dom)) return newLevel;
    if (c.extraDomains?.includes(dom) || dom === wiz.mcDomain) return Math.ceil(newLevel / 2);
    return newLevel;
  };
  const effectiveMcTier = c.multiclassTier ?? (
    c.multiclassed
      ? (() => {
          const found = Object.entries(c.tierUses || {}).find(([, u]) => (u?.multiclass || 0) > 0);
          return found ? Number(found[0]) : 3;
        })()
      : null
  );
  const swapCapFor = (swapIdx, pickedId = null) => {
    const old = swapIdx !== null ? cards.find(x => x.id === c.domainCards[swapIdx]?.cardId) : null;
    const picked = pickedId ? cards.find(x => x.id === pickedId) : null;
    if (old) {
      const domCap = picked ? domainLevelCap(picked.domain) : domainLevelCap(old.domain);
      return Math.min(old.level, domCap);
    }
    const maxOwned = (c.domainCards || []).reduce((m, dc) => {
      const cd = cards.find(x => x.id === dc.cardId);
      return Math.max(m, cd?.level || 0);
    }, 0);
    const maxDomCap = Math.max(1, ...myDomains().map(domainLevelCap));
    return Math.min(maxOwned || newLevel, maxDomCap);
  };

  const back = el(`<div class="modal-back" role="dialog" aria-modal="true"></div>`);
  const sheet = el(`<div class="modal-sheet dh-lvlup"></div>`);
  back.appendChild(sheet);
  document.body.appendChild(back);

  /* ---- historique : un état poussé à chaque étape ; retour Android = étape précédente ---- */
  let closed = false;
  const pushHist = () => { try { history.pushState({ dhLvl: wiz.step }, ''); } catch (e) { /* noop */ } };
  const onPop = (e) => {
    if (closed) return;
    if (e.state && Number.isInteger(e.state.dhLvl) && e.state.dhLvl >= 1 && e.state.dhLvl <= 5) {
      wiz.step = e.state.dhLvl;
      render(true);
    } else {
      close(true);
    }
  };
  const onHash = () => close(true);
  window.addEventListener('popstate', onPop);
  window.addEventListener('hashchange', onHash);
  const close = (fromExternal) => {
    if (closed) return;
    closed = true;
    window.removeEventListener('popstate', onPop);
    window.removeEventListener('hashchange', onHash);
    lvlupOpen = false;
    /* remonte l'historique jusqu'à l'état d'avant le wizard */
    const depth = Number.isInteger(history.state?.dhLvl) ? history.state.dhLvl : 0;
    if (!fromExternal && depth > 0) { try { history.go(-depth); } catch (e) { /* noop */ } }
    back.remove();
  };
  back.addEventListener('click', (e) => { if (e.target === back) close(false); });

  /* ---------- pied de page : boutons selon l'étape ---------- */
  const footer = () => {
    const prev = wiz.step === 1
      ? `<button class="btn ghost" data-lu-prev>Annuler</button>`
      : `<button class="btn ghost" data-lu-prev>${t('lvlPrev')}</button>`;
    let main = '', mainDis = false, mainAct = 'next';
    if (wiz.step === 1) { main = 'Suivant'; mainDis = !!(reward && !wiz.expName.trim()); }
    else if (wiz.step === 2) {
      main = 'Suivant';
      mainDis = !step2Valid(); /* Maîtrise double coût : 2 points via ses cases */
    }
    else if (wiz.step === 3) { main = 'Suivant'; mainDis = wiz.cardPicks.length !== cardQuota(); }
    else if (wiz.step === 4) { main = wiz.swapIndex === null ? 'Passer cette étape' : 'Suivant'; mainAct = wiz.swapIndex === null ? 'skip' : 'next'; mainDis = wiz.swapIndex !== null && !wiz.swapPick; }
    else { main = t('lvlApply'); mainAct = 'apply'; }
    return `<div class="lu-foot">
      ${prev}
      <button class="btn" data-lu-main data-act="${mainAct}" ${mainDis ? 'disabled' : ''}>${main}</button>
    </div>`;
  };

  /* ---------- barre de progression ---------- */
  const progress = () => `
    <div class="lu-prog">
      ${[1, 2, 3, 4, 5].map(n => `
        <div class="lu-pseg ${n <= wiz.step ? 'on' : ''} ${n === wiz.step ? 'cur' : ''}"></div>`).join('')}
      <span class="lu-plbl">${t('createStep')} ${wiz.step}/5 · ${esc(stepTitles()[wiz.step - 1])}</span>
    </div>`;

  /* ================= RENDER ================= */
  const render = (resetScroll = false) => {
    const prevBody = $('.lu-body', sheet);
    const prevScroll = prevBody ? prevBody.scrollTop : 0;
    const availTraits = traitsAvailable(c);
    const counts = tierCounts(c, newTier);
    const head = `
      <div class="lu-head">
        <h3>${esc(t('lvlHead', { from: c.level, to: newLevel }))}</h3>
        <div class="ms-meta">${T.tiers[newTier]} · ${esc(cl?.fr || '')}${c.subclassId ? ' · ' + esc(subclasses.find(s => s.id === c.subclassId)?.fr || '') : ''}</div>
        ${progress()}
      </div>`;

    let body = '';
    /* ---------------- ÉTAPE 1 : récompense ---------------- */
    if (wiz.step === 1) {
      body = `
      <div class="lu-reward">
        <div class="lu-r-head">★ ${esc(t('lvlRewardHead', { n: newLevel }))}</div>
        <ul class="lu-r-list">
          <li>✦ ${t('lvlThresholdGain')}</li>
          ${reward ? `
          <li>✦ ${t('lvlExpGain')}</li>
          <li>✦ ${t('lvlProfGain', { die: c.proficiency + 1 })}</li>
          ${newLevel !== 2 ? '<li>✦ ' + t('lvlTraitResetA') + ' <b>' + t('lvlTradeMarkChk') + '</b> ' + t('lvlTraitResetB') + '</li>' : ''}` : ''}
        </ul>
      </div>
      ${reward ? `
      <div class="lu-sub">
        <div class="lu-sub-lbl">${t('lvlNewExp')}</div>
        <input type="text" class="lu-input" id="lu-expname" placeholder="${esc(t('lvlNewExpPh'))}" value="${esc(wiz.expName)}" autocomplete="off">
        <div class="lu-hint">${t('lvlNewExpHint')}</div>
      </div>` : ''}`;
    }
    /* ---------------- ÉTAPE 2 : améliorations ---------------- */
    else if (wiz.step === 2) {
      body = `
      <div class="lu-count">${t('lvlPointsLabel')} <b>${pts()} / 2</b></div>
      <div class="lu-opts">
        ${Object.entries(LEVELUP_OPTIONS).filter(([id]) => {
          if (id === 'proficiency' && newTier < 3) return false;
          if (id === 'subclass' && (newTier < 3 || (c.multiclassed && effectiveMcTier === newTier) || c.subcardTaken?.[newTier] || wiz.choices.includes('multiclass') || (c.subcardCount || 1) >= 3)) return false;
          if (id === 'multiclass' && (c.multiclassed || newTier < 3 || c.subcardTaken?.[newTier] || wiz.choices.includes('subclass'))) return false;
          return true;
        }).map(([id]) => {
          const label = optionLabel(id);
          const selCount = id === 'proficiency' ? wiz.profChecks : wiz.choices.filter(x => x === id).length;
          const isPicked = wiz.choices.includes(id);
          const maxSel = id === 'proficiency' ? 2 : 1;
          const used = counts[id];
          const noTraitLeft = id === 'attributes' && availTraits.length < 2;
          const hasDoubleCost = wiz.choices.includes('proficiency') || wiz.choices.includes('multiclass');
          const noRoom = !isPicked && (pts() >= 2 || hasDoubleCost || ((id === 'multiclass' || id === 'proficiency') && wiz.choices.length > 0));
          const full = selCount >= maxSel || noTraitLeft || used[0] >= used[1] || noRoom;
          return `<button class="lu-opt ${isPicked ? 'sel' : ''}" data-luopt="${id}" ${full ? 'disabled' : ''}>
            <span class="lo-check">${isPicked ? '✓' : ''}</span>
            <span class="lo-txt">${label}<span class="lo-use">[${used[0]}/${used[1]}]</span></span>
          </button>`;
        }).join('')}
      </div>
      ${wiz.choices.includes('attributes') ? `
      <div class="lu-sub">
        <div class="lu-sub-lbl" data-lucnt="attributes">${esc(t('lvlTraitsPick', { n: wiz.traitPicks.length }))}</div>
        <div class="lu-traitpick">
          ${TRAIT_KEYS.map(k => {
            const marked = c.traitMarks?.includes(k);
            const picked = wiz.traitPicks.includes(k);
            return `<button class="lu-tp ${picked ? 'sel' : ''}" data-lutrait="${k}" ${marked ? 'disabled' : ''}>
              ${T.traits[k]} ${c.traits[k] >= 0 ? '+' : ''}${c.traits[k]}${marked ? ' · ' + t('lvlMarked') : ''}</button>`;
          }).join('')}
        </div>
      </div>` : ''}
      ${wiz.choices.includes('experiences') ? `
      <div class="lu-sub">
        <div class="lu-sub-lbl" data-lucnt="experiences">${esc(t('lvlExpPick', { n: wiz.expPicks.length }))}</div>
        <div class="lu-exppick">
          ${expList().map(e => `
            <button class="lu-tp ${wiz.expPicks.includes(e.idx) ? 'sel' : ''}" data-luexp="${e.idx}" ${!e.name.trim() ? 'disabled' : ''}>
              ${esc(e.name) || '—'} (+${e.mod} → +${e.mod + 1})${e.isNew ? ' · nouvelle' : ''}</button>`).join('')}
        </div>
      </div>` : ''}
      ${wiz.choices.includes('proficiency') ? `
      <div class="lu-sub">
        <div class="lu-sub-lbl">${t('lvlMasteryDouble')}</div>
        <div class="lu-traitpick">
          ${[1, 2].map(n => `<button class="lu-tp ${wiz.profChecks >= n ? 'sel' : ''}" data-luprof="${n}">${esc(t('lvlProfBox', { n }))}</button>`).join('')}
        </div>
      </div>` : ''}
      ${wiz.choices.includes('multiclass') ? `
      <div class="lu-sub">
        <div class="lu-sub-lbl">${t('lvlMulticlassLbl')}</div>
        <div class="lu-traitpick">
          ${classes.filter(x => x.id !== c.classId).map(x => `
            <button class="lu-tp ${wiz.multiclassId === x.id ? 'sel' : ''}" data-lumc="${x.id}">${esc(x.fr)}</button>`).join('')}
        </div>
        ${wiz.multiclassId ? `
        <div class="lu-sub-lbl" style="margin-top:.7rem">${t('lvlMcSubclassLbl')}</div>
        <div class="lu-traitpick">
          ${subclasses.filter(s => s.classId === wiz.multiclassId).map(s => `
            <button class="lu-tp ${wiz.mcSubId === s.id ? 'sel' : ''}" data-lumcs="${s.id}">${esc(s.fr)}${s.spellcastTrait ? ` (${esc(T.traits[s.spellcastTrait] || s.spellcastTrait)})` : ''}</button>`).join('')}
        </div>
        ${wiz.mcSubId && needsMcSpellcastPick() ? `
        <div class="lu-sub-lbl" style="margin-top:.7rem">${t('lvlMcSpellcastLbl')}</div>
        <div class="lu-traitpick">
          ${mcSpellcastChoices().map(tr => `
            <button class="lu-tp ${wiz.mcSpellcastTrait === tr ? 'sel' : ''}" data-lumcsc="${tr}">${esc(T.traits[tr] || tr)} (${c.traits[tr] >= 0 ? '+' : ''}${c.traits[tr]})</button>`).join('')}
        </div>` : ''}
        <div class="lu-sub-lbl" style="margin-top:.7rem">Domaine de la classe secondaire (cartes accessibles jusqu'au niveau ${Math.ceil(newLevel / 2)})</div>
        <div class="lu-traitpick">
          ${(classes.find(x => x.id === wiz.multiclassId)?.domains || []).map(d => `
            <button class="lu-tp ${wiz.mcDomain === d ? 'sel' : ''}" data-lumcd="${d}">${esc(domains[d]?.fr || d)}</button>`).join('')}
        </div>
        <div class="lu-hint">${t('lvlMcHintFull')}</div>` : ''}
      </div>` : ''}
      ${isBeastboundActive() ? `
      <div class="lu-sub">
        <div class="lu-sub-lbl">${t('lvlCompanionTrainLbl')}</div>
        <div class="lu-traitpick">
          ${COMPANION_UPGRADES.map(u => `
            <button class="lu-tp ${wiz.compUpgrade === u.id ? 'sel' : ''}" data-lucomp="${u.id}" title="${esc(getLang() === 'en' ? u.descEn : u.descFr)}">${esc(getLang() === 'en' ? u.en : u.fr)}</button>`).join('')}
        </div>
      </div>` : ''}`;
    }
    /* ---------------- ÉTAPE 3 : cartes de domaine ---------------- */
    else if (wiz.step === 3) {
      const filterCap = wiz.domFilter
        ? domainLevelCap(wiz.domFilter)
        : Math.max(1, ...myDomains().map(domainLevelCap));
      if (wiz.lvlFilter && +wiz.lvlFilter > filterCap) wiz.lvlFilter = '';
      body = `
      <div class="lu-count">Cartes sélectionnées : <b>${wiz.cardPicks.length} / ${cardQuota()}</b></div>
      ${wiz.choices.includes('domainCard') ? '<div class="lu-hint">' + t('lvlTwoCardsOpt') + '</div>' : ''}
      <div class="search-bar">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>
        <input type="text" id="lu-q" placeholder="${t('lvlSearchDomains')}" value="${esc(wiz.q)}" autocomplete="off">
      </div>
      <div class="lu-filters">
        ${myDomains().map(d => {
          const dc = domainLevelCap(d);
          return `<button class="lu-chip ${wiz.domFilter === d ? 'on' : ''}" data-ludom="${d}">${esc(domains[d]?.fr || d)}${dc < newLevel ? ` (≤ ${dc})` : ''}</button>`;
        }).join('')}
        <span class="lu-fsep"></span>
        ${['', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'].filter(l => !l || +l <= filterCap).map(l => `<button class="lu-chip ${wiz.lvlFilter === l ? 'on' : ''}" data-lulvl="${l}">${l === '' ? 'Tous niveaux' : 'Niv. ' + l}</button>`).join('')}
      </div>
      <div class="lu-cards" id="lu-cards">${renderCards()}</div>`;
    }
    /* ---------------- ÉTAPE 4 : échange ---------------- */
    else if (wiz.step === 4) {
      const step4Cap = swapCapFor(wiz.swapIndex, wiz.swapPick);
      body = `
      <div class="lu-hint">Échange facultatif : remplacez une carte possédée par une autre de niveau égal ou inférieur à ${step4Cap}. Un seul échange par montée de niveau.</div>
      <div class="lu-cards lu-flat">
        ${(c.domainCards || []).map((dc, i) => {
          if (isPermanentVaultCard(dc.cardId)) return '';
          const cd = cards.find(x => x.id === dc.cardId);
          if (!cd) return '';
          const sel = wiz.swapIndex === i;
          return `<div class="lu-card ${sel ? 'sel' : ''}" data-luswap="${i}">
            <div class="lc-row">
              <span class="lc-lvl">Niv. ${cd.level}</span>
              <span class="lc-body"><b>${esc(cd.fr)}</b><small>${esc(domains[cd.domain]?.fr || '')}${dc.inHand ? ' · en main' : ' · caveau'}</small></span>
              <span class="lc-add">${sel ? '✓' : '⇄'}</span>
            </div>
          </div>
          ${sel ? renderSwapChoices(i) : ''}`;
        }).join('') || '<div class="dh-help">' + t('lvlNoCardsOwned') + '</div>'}
      </div>`;
    }
    /* ---------------- ÉTAPE 5 : récapitulatif ---------------- */
    else {
      body = renderRecap();
    }

    sheet.innerHTML = `${head}<div class="lu-body">${body}</div>${footer()}`;
    bind();
    const b = $('.lu-body', sheet);
    if (b) b.scrollTop = resetScroll ? 0 : prevScroll;
  };

  /* ---------- rendu des cartes (étape 3, accordéon) ---------- */
  const renderCards = () => {
    const owned = ownedIds();
    const list = cards.filter(cd => myDomains().includes(cd.domain) && cd.level <= domainLevelCap(cd.domain) && !owned.includes(cd.id))
      .filter(cd => !wiz.domFilter || cd.domain === wiz.domFilter)
      .filter(cd => !wiz.lvlFilter || String(cd.level) === wiz.lvlFilter)
      .filter(cd => !wiz.q || (cd.fr + ' ' + cd.en).toLowerCase().includes(wiz.q.toLowerCase()))
      .sort((a, b) => a.level - b.level || a.fr.localeCompare(b.fr, 'fr'));
    if (!list.length) return '<div class="dh-help">' + t('lvlNoCardsFilters') + '</div>';
    return list.map(cd => {
      const sel = wiz.cardPicks.includes(cd.id);
      const open = wiz.openCard === cd.id;
      return `<div class="lu-card ${sel ? 'sel' : ''} ${open ? 'open' : ''}" data-lucard="${cd.id}">
        <div class="lc-row" data-luacc="${cd.id}" title="${t('lvlClickExpand')}">
          <span class="lc-lvl">Niv. ${cd.level}</span>
          <span class="lc-body"><b>${esc(cd.fr)}</b><small>${esc(domains[cd.domain]?.fr || cd.domain)} · ${T.cardType[cd.type] || ''}</small></span>
          <span class="lc-chev" aria-hidden="true">${open ? '⌃' : '⌄'}</span>
          <button class="lc-add" data-lupick="${cd.id}" aria-label="${t('lvlSelect')}">${sel ? '✓' : '＋'}</button>
        </div>
        ${open ? `<div class="lc-detail">${esc(cd.desc || '')}<div class="lc-tags"><span class="lc-tag">${T.cardType[cd.type] || cd.type}</span>${cd.recall ? `<span class="lc-tag">Coût de rappel : ${cd.recall}</span>` : ''}</div></div>` : ''}
      </div>`;
    }).join('');
  };

  /* ---------- choix de remplacement (étape 4) ---------- */
  const renderSwapChoices = (swapIdx) => {
    const old = cards.find(x => x.id === c.domainCards[swapIdx]?.cardId);
    const exclude = new Set([...ownedIds(), ...wiz.cardPicks]);
    const oldLvl = old?.level ?? newLevel;
    const list = cards.filter(cd => myDomains().includes(cd.domain) && cd.level <= Math.min(oldLvl, domainLevelCap(cd.domain)) && !exclude.has(cd.id))
      .sort((a, b) => a.level - b.level || a.fr.localeCompare(b.fr, 'fr'));
    const cap = swapCapFor(swapIdx, wiz.swapPick);
    return `<div class="lu-sub lu-swapbox">
      <div class="lu-sub-lbl">Remplacer « ${esc(old?.fr || '')} » par (niveau ≤ ${cap})</div>
      <div class="lu-swaplist">
        ${list.map(cd => `<button class="lu-tp ${wiz.swapPick === cd.id ? 'sel' : ''}" data-lunew="${cd.id}">Niv. ${cd.level} · ${esc(cd.fr)}</button>`).join('') || '<div class="dh-help">' + t('lvlNoCards') + '</div>'}
      </div>
    </div>`;
  };

  /* ---------- récapitulatif (étape 5) ---------- */
  const renderRecap = () => {
    const lines = [];
    const th = (s) => `<div class="lu-r-head">${s}</div>`;
    /* niveaux & seuils */
    lines.push(th('Niveau et défenses'));
    lines.push(`<div class="lu-rec-line">Niveau : <b>${c.level} → ${newLevel}</b> · Seuils de dégâts : <b>+1</b> (Majeur · Sévère)</div>`);
    /* stats */
    const stats = [];
    if (reward) stats.push(`Maîtrise : <b>${c.proficiency} → ${Math.min(6, c.proficiency + 1)}</b> (récompense)`);
    for (const id of wiz.choices) {
      if (id === 'hitPointSlots') stats.push(`PV max : <b>${c.hp.active + (c.hp.unlocked || 0)} → ${c.hp.active + (c.hp.unlocked || 0) + 1}</b>`);
      if (id === 'stressSlots') stats.push(`Stress max : <b>${c.stress.active + (c.stress.unlocked || 0)} → ${c.stress.active + (c.stress.unlocked || 0) + 1}</b>`);
      if (id === 'evasion') stats.push(`Évasion : <b>${c.evasion} → ${Math.min(30, c.evasion + 1)}</b>`);
      if (id === 'proficiency') stats.push(`Maîtrise : <b>${c.proficiency} → ${Math.min(6, c.proficiency + 1)}</b> (double coût)`);
      if (id === 'multiclass') {
        const mc = classes.find(x => x.id === wiz.multiclassId);
        const mcs = mcSubObj();
        stats.push(`Multiclassage : <b>${esc(mc?.fr || '—')}</b>${mcs ? ` · ${esc(mcs.fr)}` : ''} · domaine ${esc(domains[wiz.mcDomain]?.fr || wiz.mcDomain || '—')} (cartes jusqu'au niv. ${Math.ceil(newLevel / 2)})${wiz.mcSpellcastTrait ? ` · Incantation : ${esc(T.traits[wiz.mcSpellcastTrait] || wiz.mcSpellcastTrait)}` : ''}`);
      }
    }
    if (wiz.compUpgrade) {
      const cu = COMPANION_UPGRADES.find(u => u.id === wiz.compUpgrade);
      if (cu) stats.push(`${t('sheetCompanion')} : <b>${esc(getLang() === 'en' ? cu.en : cu.fr)}</b>`);
    }
    if (stats.length) { lines.push(th('Statistiques')); lines.push(...stats.map(s => `<div class="lu-rec-line">${s}</div>`)); }
    /* traits */
    if (wiz.choices.includes('attributes')) {
      lines.push(th('Traits'));
      lines.push(`<div class="lu-rec-line">${wiz.traitPicks.map(k => `${T.traits[k]} : <b>+${c.traits[k]} → +${c.traits[k] + 1}</b>`).join(' · ')}</div>`);
    }
    /* expériences */
    const exps = [];
    if (reward && wiz.expName.trim()) exps.push(`Nouvelle Expérience : <b>« ${esc(wiz.expName.trim())} »</b> à +2`);
    if (wiz.choices.includes('experiences')) {
      exps.push(...wiz.expPicks.map(i => {
        const e = expList()[i];
        return e ? `${esc(e.name)} : <b>+${e.mod} → +${e.mod + 1}</b>` : '';
      }).filter(Boolean));
    }
    if (exps.length) { lines.push(th('Expériences')); lines.push(...exps.map(s => `<div class="lu-rec-line">${s}</div>`)); }
    /* cartes */
    const cardLines = [];
    for (const id of wiz.cardPicks) {
      const cd = cards.find(x => x.id === id);
      if (cd) cardLines.push(`Ajout : <b>${esc(cd.fr)}</b> · ${esc(domains[cd.domain]?.fr || '')} · Niv. ${cd.level}${wiz.choices.includes('domainCard') ? ' (dont 1 via l\'option supplémentaire)' : ''}`);
    }
    if (wiz.swapIndex !== null && wiz.swapPick) {
      const old = cards.find(x => x.id === c.domainCards[wiz.swapIndex]?.cardId);
      const nw = cards.find(x => x.id === wiz.swapPick);
      if (old && nw) cardLines.push(`Échange : <b>${esc(old.fr)}</b> ⇄ <b>${esc(nw.fr)}</b>`);
    }
    if (cardLines.length) { lines.push(th('Cartes de domaine')); lines.push(...cardLines.map(s => `<div class="lu-rec-line">${s}</div>`)); }
    return `<div class="lu-recap">${lines.join('')}</div>`;
  };

  /* ================= BIND ================= */
  const bind = () => {
    /* saisie Expérience (étape 1) */
    const nameIn = $('#lu-expname', sheet);
    if (nameIn) {
      nameIn.addEventListener('input', () => {
        wiz.expName = nameIn.value;
        $('[data-lu-main]', sheet).disabled = !nameIn.value.trim();
      });
    }
    /* options (étape 2) */
    $$('[data-luopt]', sheet).forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.luopt;
      if (wiz.choices.includes(id)) {
        wiz.choices = wiz.choices.filter(x => x !== id);
        if (id === 'proficiency') wiz.profChecks = 0;
        if (id === 'attributes') wiz.traitPicks = [];
        if (id === 'experiences') wiz.expPicks = [];
        if (id === 'multiclass') { wiz.multiclassId = null; wiz.mcSubId = null; wiz.mcSpellcastTrait = null; wiz.mcDomain = null; }
      } else {
        /* exclusion mutuelle Multiclassage ↔ Carte de sous-classe pour ce palier */
        if (id === 'multiclass' && wiz.choices.includes('subclass')) {
          toast('Le multiclassage remplace l\'option « carte de sous-classe » pour ce palier.');
          return;
        }
        if (id === 'subclass' && wiz.choices.includes('multiclass')) {
          toast('La carte de sous-classe remplace le multiclassage pour ce palier.');
          return;
        }
        /* options à double coût : ne prennent la main que si aucun point n'est pris */
        if ((id === 'multiclass' || id === 'proficiency') && wiz.choices.length > 0) {
          toast('Cette option à double coût consomme vos 2 points d\'amélioration.');
          return;
        }
        if (pts() >= 2 || wiz.choices.includes('proficiency') || wiz.choices.includes('multiclass')) {
          toast('Vos 2 points d\'amélioration sont déjà alloués.');
          return;
        }
        wiz.choices.push(id);
        if (id === 'proficiency') wiz.profChecks = 0; /* repart à zéro : l'utilisateur coche ses deux cases */
      }
      render();
    }));
    /* cases Maîtrise (double coût) */
    $$('[data-luprof]', sheet).forEach(b => b.addEventListener('click', () => {
      const n = +b.dataset.luprof;
      wiz.profChecks = wiz.profChecks >= n ? n - 1 : n;
      $$('[data-luprof]', sheet).forEach(x => x.classList.toggle('sel', wiz.profChecks >= +x.dataset.luprof));
      updatePoints();
      updateMain();
    }));
    /* sélecteurs de traits / expériences / multiclassage */
    $$('[data-lutrait]', sheet).forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.lutrait;
      const at = wiz.traitPicks.indexOf(k);
      if (at >= 0) wiz.traitPicks.splice(at, 1);
      else { if (wiz.traitPicks.length >= 2) return; wiz.traitPicks.push(k); }
      b.classList.toggle('sel', wiz.traitPicks.includes(k));
      const cnt = $('[data-lucnt="attributes"]', sheet);
      if (cnt) cnt.textContent = `Deux traits non cochés (+1 chacun) — ${wiz.traitPicks.length}/2`;
      updateMain();
    }));
    $$('[data-luexp]', sheet).forEach(b => b.addEventListener('click', () => {
      const i = +b.dataset.luexp;
      const at = wiz.expPicks.indexOf(i);
      if (at >= 0) wiz.expPicks.splice(at, 1);
      else { if (wiz.expPicks.length >= 2) return; wiz.expPicks.push(i); }
      b.classList.toggle('sel', wiz.expPicks.includes(i));
      const cnt = $('[data-lucnt="experiences"]', sheet);
      if (cnt) cnt.textContent = `Deux Expériences (+1 chacune) — ${wiz.expPicks.length}/2`;
      updateMain();
    }));
    $$('[data-lumc]', sheet).forEach(b => b.addEventListener('click', () => {
      if (wiz.multiclassId !== b.dataset.lumc) {
        wiz.mcDomain = null;
        wiz.mcSubId = null;
        wiz.mcSpellcastTrait = null;
      }
      wiz.multiclassId = b.dataset.lumc;
      render();
    }));
    $$('[data-lumcs]', sheet).forEach(b => b.addEventListener('click', () => {
      wiz.mcSubId = b.dataset.lumcs;
      const scChoices = mcSpellcastChoices();
      wiz.mcSpellcastTrait = scChoices.length === 1 ? scChoices[0] : (scChoices.includes(wiz.mcSpellcastTrait) ? wiz.mcSpellcastTrait : null);
      render();
    }));
    $$('[data-lumcsc]', sheet).forEach(b => b.addEventListener('click', () => {
      wiz.mcSpellcastTrait = b.dataset.lumcsc;
      $$('[data-lumcsc]', sheet).forEach(x => x.classList.toggle('sel', x.dataset.lumcsc === wiz.mcSpellcastTrait));
      updateMain();
    }));
    $$('[data-lumcd]', sheet).forEach(b => b.addEventListener('click', () => {
      wiz.mcDomain = b.dataset.lumcd;
      updateMain();
      $$('[data-lumcd]', sheet).forEach(x => x.classList.toggle('sel', x.dataset.lumcd === wiz.mcDomain));
    }));
    $$('[data-lucomp]', sheet).forEach(b => b.addEventListener('click', () => {
      wiz.compUpgrade = wiz.compUpgrade === b.dataset.lucomp ? null : b.dataset.lucomp;
      $$('[data-lucomp]', sheet).forEach(x => x.classList.toggle('sel', x.dataset.lucomp === wiz.compUpgrade));
    }));
    /* recherche + filtres (étape 3) */
    const q = $('#lu-q', sheet);
    if (q) {
      q.addEventListener('input', () => { wiz.q = q.value; refreshCards(); });
      q.focus();
    }
    $$('[data-ludom]', sheet).forEach(b => b.addEventListener('click', () => { wiz.domFilter = wiz.domFilter === b.dataset.ludom ? '' : b.dataset.ludom; render(); }));
    $$('[data-lulvl]', sheet).forEach(b => b.addEventListener('click', () => { wiz.lvlFilter = wiz.lvlFilter === b.dataset.lulvl ? '' : b.dataset.lulvl; render(); }));
    /* accordéon + sélection (étape 3) — délégation : le DOM des cartes est régénéré */
    const cardsBox = $('#lu-cards', sheet);
    if (cardsBox) {
      cardsBox.addEventListener('click', (e) => {
        const acc = e.target.closest('[data-luacc]');
        const pick = e.target.closest('[data-lupick]');
        if (pick) {
          const id = pick.dataset.lupick;
          const at = wiz.cardPicks.indexOf(id);
          if (at >= 0) wiz.cardPicks.splice(at, 1);
          else {
            if (wiz.cardPicks.length >= cardQuota()) { toast(`Maximum : ${cardQuota()} carte(s).`); return; }
            wiz.cardPicks.push(id);
            if (wiz.swapPick === id) {
              wiz.swapPick = null;
              toast('Échange réinitialisé (carte sélectionnée à l’étape 3).');
            }
          }
          refreshCards();
          updateMain();
          updateCardCount();
          return;
        }
        if (acc) { wiz.openCard = wiz.openCard === acc.dataset.luacc ? null : acc.dataset.luacc; refreshCards(); }
      });
    }
    /* échange (étape 4) */
    $$('[data-luswap]', sheet).forEach(elm => elm.addEventListener('click', () => {
      const i = +elm.dataset.luswap;
      wiz.swapIndex = wiz.swapIndex === i ? null : i;
      wiz.swapPick = null;
      render();
    }));
    $$('[data-lunew]', sheet).forEach(b => b.addEventListener('click', (e) => {
      e.stopPropagation();
      wiz.swapPick = wiz.swapPick === b.dataset.lunew ? null : b.dataset.lunew;
      render();
    }));
    /* footer */
    $$('[data-lu-prev]', sheet).forEach(b => b.addEventListener('click', () => {
      if (wiz.step === 1) { close(); return; }
      history.back(); /* popstate ramène à l'étape précédente */
    }));
    $$('[data-lu-main]', sheet).forEach(b => b.addEventListener('click', () => {
      const act = b.dataset.act;
      if (b.disabled) return;
      if (act === 'apply') { finish(); return; }
      if (act === 'skip') { goto(wiz.step + 1); return; }
      /* validations locales avant d'avancer */
      if (wiz.step === 2) {
        if (wiz.choices.includes('attributes') && wiz.traitPicks.length !== 2) { toast('Choisissez deux traits non cochés.'); return; }
        if (wiz.choices.includes('experiences') && wiz.expPicks.length !== 2) { toast('Choisissez deux Expériences.'); return; }
        if (wiz.choices.includes('multiclass') && !wiz.multiclassId) { toast('Choisissez une classe de multiclassage.'); return; }
        if (wiz.choices.includes('multiclass') && !wiz.mcSubId) { toast(t('lvlPickMcSubclass')); return; }
        if (wiz.choices.includes('multiclass') && needsMcSpellcastPick() && !wiz.mcSpellcastTrait) { toast(t('lvlPickMcSpellcast')); return; }
        if (wiz.choices.includes('multiclass') && !wiz.mcDomain) { toast('Choisissez un domaine de la classe secondaire.'); return; }
      }
      goto(wiz.step + 1);
    }));
  };

  /* changement d'étape : rendu + entrée d'historique (retour Android) */
  const goto = (n) => { wiz.step = n; render(true); pushHist(); };

  /* actualise uniquement la liste de cartes (préserve le focus de la recherche) */
  const refreshCards = () => { const b = $('#lu-cards', sheet); if (b) b.innerHTML = renderCards(); };
  /* actualise le compteur de cartes sélectionnées */
  const updateCardCount = () => {
    const cnt = $('.lu-count', sheet);
    if (cnt) cnt.innerHTML = `Cartes sélectionnées : <b>${wiz.cardPicks.length} / ${cardQuota()}</b>`;
  };
  /* ré-évalue l'état du bouton principal */
  /* actualise le compteur de points d'amélioration sans re-render */
  const updatePoints = () => {
    const cnt = $('.lu-count', sheet);
    if (cnt) cnt.innerHTML = `${t('lvlPointsLabel')} <b>${pts()} / 2</b>`;
  };
  const updateMain = () => {
    const b = $('[data-lu-main]', sheet);
    if (!b) return;
    if (wiz.step === 1) b.disabled = !!(reward && !wiz.expName.trim());
    else if (wiz.step === 2) b.disabled = !step2Valid();
    else if (wiz.step === 3) b.disabled = wiz.cardPicks.length !== cardQuota();
    else if (wiz.step === 4) b.disabled = wiz.swapIndex !== null && !wiz.swapPick;
  };

  /* ================= APPLICATION ================= */
  const finish = () => {
    /* transaction atomique : on ne touche l'objet personnage qu'ici, en une passe */
    c.traitMarks = c.traitMarks || [];
    c.tierUses = c.tierUses || {};
    c.tierUses[newTier] = c.tierUses[newTier] || {};
    const tu = c.tierUses[newTier];
    /* 1. récompense de palier */
    const preExps = expList();
    let newExpIdx = -1;
    if (reward) {
      const free = c.experiences.findIndex(e => !e.name.trim());
      if (wiz.expName.trim()) {
        if (free >= 0) { c.experiences[free] = { name: wiz.expName.trim(), mod: 2 }; newExpIdx = free; }
        else { c.experiences.push({ name: wiz.expName.trim(), mod: 2 }); newExpIdx = c.experiences.length - 1; }
      }
      c.proficiency = Math.min(6, c.proficiency + 1);
      if (newLevel !== 2) c.traitMarks = [];
    }
    /* 2. améliorations */
    for (const id of wiz.choices) {
      tu[id] = (tu[id] || 0) + 1;
      if (id === 'attributes') wiz.traitPicks.forEach(k => { c.traits[k] = Math.min(9, c.traits[k] + 1); c.traitMarks.push(k); });
      if (id === 'hitPointSlots') {
        c.hp.active = Math.min(12, (c.hp.active || 6) + 1);
        c.hp.max = c.hp.active + (c.hp.unlocked || 0);
        c.hp.current = Math.min(c.hp.max, (c.hp.current || 0) + 1);
      }
      else if (id === 'stressSlots') { c.stress.active = Math.min(12, (c.stress.active || 6) + 1); c.stress.max = c.stress.active + (c.stress.unlocked || 0); }
      else if (id === 'experiences') wiz.expPicks.forEach(i => {
        const e = preExps[i];
        if (!e) return;
        const targetIdx = e.isNew ? newExpIdx : e.idx;
        if (targetIdx >= 0 && c.experiences[targetIdx]) {
          c.experiences[targetIdx].mod = Math.min(9, c.experiences[targetIdx].mod + 1);
        }
      });
      else if (id === 'evasion') c.evasion = Math.min(30, c.evasion + 1);
      else if (id === 'domainCard') { /* l'étape 3 permet une carte de plus */ }
      else if (id === 'subclass') {
        c.subcardTaken = { ...c.subcardTaken, [newTier]: true };
        const sub = subclasses.find(s => s.id === c.subclassId);
        const nextCardCount = Math.min(3, Math.max(1, c.subcardCount || 1) + 1);
        const added = unlockedSubclassFeatures(sub, nextCardCount).filter(f => f.rankIndex === nextCardCount - 1);
        if (added.length) {
          const block = added.map(f => `✦ ${f.name} — ${f.desc}`).join('\n\n');
          c.classFeature = (c.classFeature ? c.classFeature + '\n\n' : '') + block;
          c.subcardCount = nextCardCount;
        }
      }
      else if (id === 'proficiency') { /* incrémenté ci-dessous via wiz.profChecks — tu.proficiency déjà compté ci-dessus */ }
      else if (id === 'multiclass') {
        c.multiclassed = true;
        c.multiclassTier = newTier;
        c.multiclassClassId = wiz.multiclassId;
        c.multiclassSubclassId = wiz.mcSubId;
        c.multiclassSubId = wiz.mcSubId;
        const scChoices = mcSpellcastChoices();
        c.multiclassSpellcastTrait = wiz.mcSpellcastTrait || scChoices[0] || null;
        const mcClass = classes.find(x => x.id === wiz.multiclassId);
        const mcSub = mcSubObj();
        if (mcClass) {
          /* SRD 2.0 : le multiclassage accorde la capacité de classe de la classe secondaire
             ainsi que la carte de Fondation de la sous-classe choisie (pas l'aptitude d'Espoir). */
          const mcFeats = (mcClass.features || []).map(f => `✦ ${f.name} — ${f.desc}`);
          const mcSubFeats = mcSub ? unlockedSubclassFeatures(mcSub, 1).map(f => `✦ ${f.name} — ${f.desc}`) : [];
          const allMcLines = [...mcFeats, ...mcSubFeats].join('\n');
          c.classFeature = (c.classFeature ? c.classFeature + '\n\n' : '') + `〔Multiclassage〕 ${mcClass.fr}${allMcLines ? '\n' + allMcLines : ''}`;
          if (wiz.mcDomain) {
            c.extraDomains = c.extraDomains || [];
            if (!c.extraDomains.includes(wiz.mcDomain)) c.extraDomains.push(wiz.mcDomain);
          }
          if ((wiz.mcSubId === BEASTBOUND_SUBCLASS_ID || mcSub?.en === 'Beastbound') && !c.companion) {
            c.companion = {
              name: t('sheetCompanion'), species: 'Louveteau / Faucon / Lynx…', evasion: 10,
              dice: 'd6', range: 'Mêlée', dmgType: 'phy', attackName: 'Attaque coordonnée',
              stress: { max: 3, current: 0 },
              experiences: [{ name: 'Pistage', mod: 2 }, { name: 'Protection', mod: 2 }],
              upgrades: [],
            };
          }
        }
      }
    }
    if (wiz.compUpgrade && c.companion) {
      c.companion.upgrades = Array.isArray(c.companion.upgrades) ? c.companion.upgrades : [];
      c.companion.upgrades.push(wiz.compUpgrade);
    }
    /* Maîtrise : +1 unique si l'option à double coût est prise (les 2 cases valident les 2 points) */
    if (wiz.choices.includes('proficiency') && wiz.profChecks === 2) {
      c.proficiency = Math.min(6, c.proficiency + 1);
    }
    /* 3. niveau (les seuils s'ajustent automatiquement avec le niveau) */
    c.level = newLevel;
    /* 4. cartes de domaine (1 ou 2 selon l'option) — limite dynamique (5 ou 4 avec Harmonisée), Vitalité permanente au caveau */
    const maxHand = calcMaxLoadout(c, { armors, weapons });
    let overflow = 0;
    let permVault = 0;
    for (const id of wiz.cardPicks) {
      if (!addToHand(c, id, maxHand)) {
        if (isPermanentVaultCard(id)) permVault++;
        else overflow++;
      }
    }
    if (overflow) toast(`${overflow} carte(s) placée(s) au caveau — ${maxHand} cartes en main maximum.`);
    if (permVault) toast(getLang() === 'en' ? 'Vitality placed permanently in your vault.' : 'Vitalité placée de façon permanente au caveau.');
    /* 5. échange éventuel */
    if (wiz.swapIndex !== null && wiz.swapPick && c.domainCards[wiz.swapIndex] && !isPermanentVaultCard(c.domainCards[wiz.swapIndex].cardId)) {
      c.domainCards[wiz.swapIndex] = { cardId: wiz.swapPick, inHand: isPermanentVaultCard(wiz.swapPick) ? false : c.domainCards[wiz.swapIndex].inHand };
    }
    saveChar(c);
    close();
    toast(`★ Niveau ${c.level} atteint ! Seuils de dégâts : +1 · Maîtrise : ${c.proficiency} dé(s).`);
    if (ctx?.onDone) ctx.onDone();
  };

  render();
  pushHist();
}
