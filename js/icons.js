/* Icônes SVG vectorielles monochromes (fill="currentColor") :
   - 10 domaines officiels Daggerheart SRD 2.0 / DPCGL 2.0
   - Pictogrammes d'interface (sans dépendance aux emojis système) */

const DOMAIN_PATHS = {
  /* Arcana / Arcane : étoile arcane à 4 pointes, cœur losange et étincelles cardinales */
  arcana: `<path fill-rule="evenodd" d="M12 1.6L14.7 9.3L22.4 12L14.7 14.7L12 22.4L9.3 14.7L1.6 12L9.3 9.3ZM12 8.7L10.3 12L12 15.3L13.7 12Z"/><circle cx="5.2" cy="5.2" r="1.2"/><circle cx="18.8" cy="5.2" r="1.2"/><circle cx="5.2" cy="18.8" r="1.2"/><circle cx="18.8" cy="18.8" r="1.2"/>`,

  /* Blade / Lame : lames croisées avec gardes et pommeaux */
  blade: `<path d="M19.8 2.6L15.4 3.4L8.6 10.2L7.2 8.8L5.8 10.2L7.4 11.8L3.4 15.8L4.8 17.2L8.8 13.2L10.4 14.8L11.8 13.4L10.4 12L17.2 5.2L19.8 2.6Z"/><path d="M4.2 2.6L6.8 5.2L13.6 12L12.2 13.4L13.6 14.8L15.2 13.2L19.2 17.2L20.6 15.8L16.6 11.8L18.2 10.2L16.8 8.8L15.4 10.2L8.6 3.4L4.2 2.6Z" opacity=".9"/><path d="M3.1 19.5l2.2-2.2 1.4 1.4-2.2 2.2a1 1 0 0 1-1.4-1.4Zm17.8 0a1 1 0 0 1-1.4 1.4l-2.2-2.2 1.4-1.4 2.2 2.2Z"/>`,

  /* Bone / Os : crâne stylisé avec mâchoire et orbites nettes */
  bone: `<path fill-rule="evenodd" d="M12 2.5C7.2 2.5 4 5.7 4 10c0 2.5 1.1 4.6 2.8 5.9V19c0 .8.7 1.5 1.5 1.5h1.2v-2h1.6v2h1.8v-2h1.6v2h1.2c.8 0 1.5-.7 1.5-1.5v-3.1C18.9 14.6 20 12.5 20 10c0-4.3-3.2-7.5-8-7.5ZM8.6 12.2a1.9 1.9 0 1 1 0-3.8 1.9 1.9 0 0 1 0 3.8Zm6.8 0a1.9 1.9 0 1 1 0-3.8 1.9 1.9 0 0 1 0 3.8Zm-3.4 3.4l-1.3-2h2.6l-1.3 2Z"/>`,

  /* Codex : grimoire ouvert avec reliure et lignes runiques */
  codex: `<path fill-rule="evenodd" d="M2.5 5.2C2.5 4.5 3.1 4 3.8 4c2.8 0 5.7.9 7.5 2.4v13.2c-2-1.4-4.8-2.2-7.5-2.2-.7 0-1.3-.5-1.3-1.2V5.2Zm19 0c0-.7-.6-1.2-1.3-1.2-2.7 0-5.6.9-7.5 2.4v13.2c2-1.4 4.8-2.2 7.5-2.2.7 0 1.3-.5 1.3-1.2V5.2ZM4.8 8.3h4.4v1.4H4.8V8.3Zm0 3h4.4v1.4H4.8v-1.4Zm10-3h4.4v1.4h-4.4V8.3Zm0 3h4.4v1.4h-4.4v-1.4Z"/>`,

  /* Dread / Effroi : œil d'effroi à pupille fendue et pointes supérieures */
  dread: `<path fill-rule="evenodd" d="M12 5.4C6.8 5.4 2.6 9.3 1.4 12c1.2 2.7 5.4 6.6 10.6 6.6s9.4-3.9 10.6-6.6C21.4 9.3 17.2 5.4 12 5.4Zm0 10.3a3.7 3.7 0 1 1 0-7.4 3.7 3.7 0 0 1 0 7.4Zm0-6.1c-.8 1-.8 3.6 0 4.6.8-1 .8-3.6 0-4.6Z"/><path d="M12 2l1 2.3h-2L12 2Zm-5.4 1.4l1.4 1.9-1.6.7-.8-2.6Zm10.8 0l-.8 2.6-1.6-.7 1.4-1.9Z"/>`,

  /* Grace / Grâce : masque vénitien orné avec cimier et découpes */
  grace: `<path fill-rule="evenodd" d="M12 3l1.7 3.2c2.8.1 5.6.9 7.8 2.2.5.3.7.9.5 1.5l-1.1 3.7c-.8 2.8-3.2 4.6-6.1 4.6-1.3 0-2.1-.5-2.8-1.5-.7 1-1.5 1.5-2.8 1.5-2.9 0-5.3-1.8-6.1-4.6L2 9.9c-.2-.6 0-1.2.5-1.5 2.2-1.3 5-2.1 7.8-2.2L12 3Zm-5.8 7.8c-.4.8.1 1.9 1.2 2.2 1 .3 2.1-.2 2.6-1-.5-.8-1.6-1.4-2.7-1.4-.5 0-.9.1-1.1.2Zm11.6 0c-.2-.1-.6-.2-1.1-.2-1.1 0-2.2.6-2.7 1.4.5.8 1.6 1.3 2.6 1 1.1-.3 1.6-1.4 1.2-2.2Z"/>`,

  /* Midnight / Minuit : croissant de lune et éclats nocturnes */
  midnight: `<path d="M14.1 2.7a9.3 9.3 0 1 0 7.2 15.2A7.5 7.5 0 0 1 14.1 2.7Z"/><path d="M17.5 4.1l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Zm2.3 6.3l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5.5-1.2Z"/>`,

  /* Sage / Sagesse : arbre et feuillage ancien à racines symétriques */
  sage: `<path fill-rule="evenodd" d="M12 2.3C7.8 2.3 5 5.4 5 9.1c0 2.5 1.4 4.7 3.6 5.8v2.2L6 19.3l1 1.7 5-2.1 5 2.1 1-1.7-2.6-2.2v-2.2C17.6 13.8 19 11.6 19 9.1c0-3.7-2.8-6.8-7-6.8Zm0 3.2c.5 0 .9.4.9.9v4.1l2.2-2.2c.3-.3.9-.3 1.2 0 .3.3.3.9 0 1.2l-3.4 3.4v2.6h-1.8v-2.6L7.7 9.5c-.3-.3-.3-.9 0-1.2.3-.3.9-.3 1.2 0l2.2 2.2V6.4c0-.5.4-.9.9-.9Z"/>`,

  /* Splendor / Splendeur : soleil radieux à huit pointes */
  splendor: `<circle cx="12" cy="12" r="4.5"/><path d="M12 1.5l1.4 4.2h-2.8L12 1.5Zm0 21l-1.4-4.2h2.8L12 22.5ZM1.5 12l4.2-1.4v2.8L1.5 12Zm21 0l-4.2 1.4v-2.8L22.5 12ZM4.6 4.6l4 2-2 2-2-4Zm14.8 14.8l-4-2 2-2 2 4Zm0-14.8l-2 4-2-2 4-2ZM4.6 19.4l2-4 2 2-4 2Z"/>`,

  /* Valor / Vaillance : bouclier héraldique frappé d'une lame/étoile verticale */
  valor: `<path fill-rule="evenodd" d="M12 2L4 5.2v6.1c0 5.3 3.4 9.9 8 11.2 4.6-1.3 8-5.9 8-11.2V5.2L12 2Zm0 3.5l1.4 4.3L16 11l-2.6 1.2L12 16.8l-1.4-4.6L8 11l2.6-1.2L12 5.5Z"/>`,
};

const UI_PATHS = {
  cards: `<path fill-rule="evenodd" d="M4 5.5A1.5 1.5 0 0 1 5.5 4h7A1.5 1.5 0 0 1 14 5.5v10a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 4 15.5v-10Zm11.5.8l3.1 1.1c.8.3 1.2 1.1.9 1.9l-2.8 8.3c-.3.8-1.1 1.2-1.9.9l-3-.9V17h1.4a2.4 2.4 0 0 0 2.3-2.4V6.3Z"/>`,
  loot: `<path fill-rule="evenodd" d="M9.5 3.5L12 5.8l2.5-2.3 1.3 2.5H8.2l1.3-2.5ZM6.5 7.5h11c1.4 2.1 2.5 5.1 2.5 7.9 0 3.1-2.5 5.1-8 5.1s-8-2-8-5.1c0-2.8 1.1-5.8 2.5-7.9Zm5.5 3l-2.2 2.6 2.2 2.6 2.2-2.6L12 10.5Z"/>`,
  potion: `<path fill-rule="evenodd" d="M9.2 2.5h5.6v2h-5.6v-2Zm1.2 3h3.2v2.9l4.2 6.2c.8 1.2.9 2.6.2 3.8-.7 1.3-2 2.1-3.5 2.1H9.5c-1.5 0-2.8-.8-3.5-2.1-.7-1.2-.6-2.6.2-3.8l4.2-6.2V5.5Zm-1.8 8.7l-1 1.5c-.4.6-.4 1.3-.1 1.9.3.6 1 .9 1.8.9h5.4c.8 0 1.5-.3 1.8-.9.3-.6.3-1.3-.1-1.9l-1-1.5H8.6Z"/>`,
  classes: DOMAIN_PATHS.blade,
  crossedSwords: DOMAIN_PATHS.blade,
  ancestry: `<path d="M12 2l2.1 6.9L21 11l-6.9 2.1L12 20l-2.1-6.9L3 11l6.9-2.1L12 2Z"/><circle cx="5.5" cy="5.5" r="1.4"/><circle cx="18.5" cy="18.5" r="1.4"/>`,
  community: `<path fill-rule="evenodd" d="M12 3L2.5 10.8l1.3 1.6L5.5 11v9h13v-9l1.7 1.4 1.3-1.6L12 3Zm-1.8 15v-4.5h3.6V18h-3.6Z"/>`,
  beastform: `<ellipse cx="7.2" cy="7.5" rx="1.7" ry="2.3" transform="rotate(-12 7.2 7.5)"/><ellipse cx="12" cy="5.6" rx="1.7" ry="2.4"/><ellipse cx="16.8" cy="7.5" rx="1.7" ry="2.3" transform="rotate(12 16.8 7.5)"/><ellipse cx="4.5" cy="12" rx="1.5" ry="2.1" transform="rotate(-24 4.5 12)"/><ellipse cx="19.5" cy="12" rx="1.5" ry="2.1" transform="rotate(24 19.5 12)"/><path d="M12 10.6c-3 0-5.4 2.4-5.4 5.1 0 2 1.6 3.5 3.4 3.5.8 0 1.3-.3 2-.3s1.2.3 2 .3c1.8 0 3.4-1.5 3.4-3.5 0-2.7-2.4-5.1-5.4-5.1Z"/>`,
  paw: `<ellipse cx="7.2" cy="7.5" rx="1.7" ry="2.3" transform="rotate(-12 7.2 7.5)"/><ellipse cx="12" cy="5.6" rx="1.7" ry="2.4"/><ellipse cx="16.8" cy="7.5" rx="1.7" ry="2.3" transform="rotate(12 16.8 7.5)"/><ellipse cx="4.5" cy="12" rx="1.5" ry="2.1" transform="rotate(-24 4.5 12)"/><ellipse cx="19.5" cy="12" rx="1.5" ry="2.1" transform="rotate(24 19.5 12)"/><path d="M12 10.6c-3 0-5.4 2.4-5.4 5.1 0 2 1.6 3.5 3.4 3.5.8 0 1.3-.3 2-.3s1.2.3 2 .3c1.8 0 3.4-1.5 3.4-3.5 0-2.7-2.4-5.1-5.4-5.1Z"/>`,
  weapon: `<path d="M19.8 3.2L15.2 4L8.2 11l-1.5-1.5-1.4 1.4 1.8 1.8L3.3 16.5l1.4 1.4 3.8-3.8 1.8 1.8 1.4-1.4-1.5-1.5 7-7 .6-2.8Z"/>`,
  armor: DOMAIN_PATHS.valor,
  shield: DOMAIN_PATHS.valor,
  adversaries: DOMAIN_PATHS.bone,
  skull: DOMAIN_PATHS.bone,
  environments: `<path d="M12 2.4L6.3 10h2.8L5 15.8h5.7V21h2.6v-5.2H19L14.9 10h2.8L12 2.4Z"/>`,
  tree: `<path d="M12 2.4L6.3 10h2.8L5 15.8h5.7V21h2.6v-5.2H19L14.9 10h2.8L12 2.4Z"/>`,
  transformation: DOMAIN_PATHS.midnight,
  wolf: `<path d="M14.1 2.7a9.3 9.3 0 1 0 7.2 15.2A7.5 7.5 0 0 1 14.1 2.7Z"/><path d="M16.5 4.8l1.1 2.2 2.2 1.1-2.2 1.1-1.1 2.2-1.1-2.2-2.2-1.1 2.2-1.1 1.1-2.2Z"/>`,
  hourglass: `<path fill-rule="evenodd" d="M6 3h12v2.2h-1.1c-.1 2.7-1.3 4.8-3.1 6.3-.3.3-.3.7 0 1 1.8 1.5 3 3.6 3.1 6.3H18V21H6v-2.2h1.1c.1-2.7 1.3-4.8 3.1-6.3.3-.3.3-.7 0-1-1.8-1.5-3-3.6-3.1-6.3H6V3Zm3.2 2.2c.2 2 1.1 3.6 2.8 4.9 1.7-1.3 2.6-2.9 2.8-4.9H9.2Zm5.6 13.6c-.2-2-1.1-3.6-2.8-4.9-1.7 1.3-2.6 2.9-2.8 4.9h5.6Z"/>`,
  rules: `<path fill-rule="evenodd" d="M5.5 3.5h10.8a2.7 2.7 0 0 1 2.7 2.7V8h-2V6.2c0-.4-.3-.7-.7-.7H7.8v12.8c0 .8-.5 1.5-1.2 1.9H17c.5 0 1-.4 1-1v-8.5h2v8.5a3 3 0 0 1-3 3H5.5A2.5 2.5 0 0 1 3 19.7V6a2.5 2.5 0 0 1 2.5-2.5Zm4.2 5.3h5.1v1.6H9.7V8.8Zm0 3.4h5.1v1.6H9.7v-1.6Zm0 3.4h3.5v1.6H9.7v-1.6Z"/>`,
  dice: `<path fill-rule="evenodd" d="M12 2.2l8.5 4.9v9.8L12 21.8l-8.5-4.9V7.1L12 2.2Zm0 2.3L6 8l6 3.4L18 8l-6-3.5Zm-6.8 5.2v6.1l5.9 3.4v-6.1l-5.9-3.4Zm13.6 0l-5.9 3.4v6.1l5.9-3.4V9.7Z"/>`,
  crit: `<path d="M12 1.6l2.4 5.5 5.9-1.8-2.4 5.5 5.1 3.4-5.7 1.9 1 5.9-5-3.4-5 3.4 1-5.9-5.7-1.9 5.1-3.4-2.4-5.5 5.9 1.8L12 1.6Z"/>`,
  flame: `<path d="M12.9 2.3c.2 3.4-2.3 5.2-2.3 7.9 0 1.4.9 2.6 2.2 2.9-.5-1.4-.1-3 1.2-4.2 2.3 2 3.8 4.4 3.8 7.1a5.8 5.8 0 1 1-11.6 0c0-3.7 2.4-7.1 6.7-13.7Z"/>`,
  moon: `<path d="M14.7 3a9 9 0 1 0 6.3 15.1A7.3 7.3 0 0 1 14.7 3Z"/>`,
  camp: `<path fill-rule="evenodd" d="M12 4.2l8.5 14.8H3.5L12 4.2Zm0 5.1L8.5 17h2.4l1.1-2.5 1.1 2.5h2.4L12 9.3Z"/>`,
  bolt: `<path d="M13.5 2L5.2 13.2h5.7L9.6 22l9.2-12h-5.8L13.5 2Z"/>`,
  magic: `<path d="M12 2.5l2.2 6.8L21 11.5l-6.8 2.2L12 20.5l-2.2-6.8L3 11.5l6.8-2.2L12 2.5Z"/>`,
  trash: `<path fill-rule="evenodd" d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-2 6h10l-.8 10.5a1.5 1.5 0 0 1-1.5 1.5H9.3a1.5 1.5 0 0 1-1.5-1.5L7 9Zm3 2v7h1.5v-7H10Zm2.5 0v7H14v-7h-1.5Z"/>`,
  clipboard: `<path fill-rule="evenodd" d="M9 2.5h6a1.5 1.5 0 0 1 1.5 1.5h2A1.5 1.5 0 0 1 20 5.5v14a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19.5v-14A1.5 1.5 0 0 1 5.5 4h2A1.5 1.5 0 0 1 9 2.5Zm.5 2v1.3h5V4.5h-5ZM8 9.5h8V11H8V9.5Zm0 3.5h8v1.5H8V13Zm0 3.5h5.5V18H8v-1.5Z"/>`,
  upload: `<path d="M12 3.5l5.5 5.5h-3.6v6h-3.8V9H6.5L12 3.5ZM4.5 18.5h15v2h-15v-2Z"/>`,
  download: `<path d="M12 15.5L6.5 10h3.6V4h3.8v6h3.6L12 15.5Zm-7.5 3h15v2h-15v-2Z"/>`,
  edit: `<path d="M16.9 3.6l3.5 3.5-10.9 10.9-4.1.6.6-4.1L16.9 3.6Z"/>`,
  refresh: `<path fill-rule="evenodd" d="M12 4a8 8 0 0 1 7.4 5H17v2h5V6h-2v1.8A9.8 9.8 0 0 0 12 2C6.5 2 2 6.5 2 12h2a8 8 0 0 1 8-8Zm0 16a8 8 0 0 1-7.4-5H7v-2H2v5h2v-1.8A9.8 9.8 0 0 0 12 22c5.5 0 10-4.5 10-10h-2a8 8 0 0 1-8 8Z"/>`,
  warning: `<path fill-rule="evenodd" d="M12 3L2.2 20h19.6L12 3Zm-1 6.5h2v5.3h-2V9.5Zm0 6.8h2V18h-2v-1.7Z"/>`,
  save: `<path fill-rule="evenodd" d="M5 3h11l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 2v4h7V5H7Zm5 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z"/>`,
  copy: `<path fill-rule="evenodd" d="M8 3h10a2 2 0 0 1 2 2v11h-2V5H8V3ZM5 7h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm0 2v10h9V9H5Z"/>`,
  folder: `<path d="M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z"/>`,
  star: `<path d="M12 2.4l2.8 5.9 6.5.9-4.7 4.5 1.1 6.5-5.7-3-5.7 3 1.1-6.5-4.7-4.5 6.5-.9L12 2.4Z"/>`,
};

export function domainIcon(domainId, cls = '') {
  const key = String(domainId || '').toLowerCase();
  const body = DOMAIN_PATHS[key] || DOMAIN_PATHS.arcana;
  return `<svg class="dh-icon dh-domain-icon${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>`;
}

export function uiIcon(name, cls = '') {
  const body = UI_PATHS[name] || UI_PATHS.star;
  return `<svg class="dh-icon${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${body}</svg>`;
}
