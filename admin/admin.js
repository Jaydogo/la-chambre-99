// La Chambre 99 · back office
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NOMS = { recue: 'À confirmer', confirmee: 'Confirmée', attente: 'Attente', annulee: 'Annulée', refusee: 'Refusée' };
const TABS = [['tout', 'Toutes'], ['recue', 'À confirmer'], ['confirmee', 'Confirmées'], ['attente', 'Attente'], ['fini', 'Annulées']];

let data = null;
let tab = 'tout';
let open = null;

const api = async (a, body) => {
  const res = await fetch('api.php' + (body ? '' : `?a=${a}`), body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-C99': '1' }, body: JSON.stringify({ a, ...body }), credentials: 'same-origin' }
    : { credentials: 'same-origin', cache: 'no-store' });
  const j = await res.json().catch(() => ({ ok: false }));
  if (res.status === 401 && j.erreur === 'connexion') { showLogin(true); throw new Error('connexion'); }
  return { status: res.status, ...j };
};

let toastT;
const toast = (t, bad = false) => {
  const el = $('#toast');
  el.textContent = t; el.classList.toggle('is-bad', bad); el.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 3200);
};

const eur = (n) => (+n).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + '\u00a0€';
const quand = (iso) => {
  const d = new Date(iso);
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
};

/* ---------- Connexion ---------- */
const showLogin = (code) => {
  $('#app').hidden = true; $('#login').hidden = false;
  $('#code2-wrap').hidden = code;
  $('#login-title').textContent = code ? 'Inscriptions' : 'Bienvenue';
  $('#login-kicker').textContent = code ? 'Entre ton code' : 'Première visite · choisis ton code';
  $('#login-btn').textContent = code ? 'Entrer' : 'Créer le code';
  $('#code').setAttribute('autocomplete', code ? 'current-password' : 'new-password');
  $('#login-form').dataset.mode = code ? 'connexion' : 'creer';
  setTimeout(() => $('#code').focus(), 50);
};

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const mode = e.target.dataset.mode;
  const code = $('#code').value;
  const hint = $('#login-hint');
  hint.classList.add('is-bad');
  if (mode === 'creer') {
    if (code.length < 6) { hint.textContent = '6 caractères minimum.'; return; }
    if (code !== $('#code2').value) { hint.textContent = 'Les deux codes ne sont pas identiques.'; return; }
  }
  $('#login-btn').disabled = true;
  const r = await api(mode, { code }).catch(() => ({}));
  $('#login-btn').disabled = false;
  if (r.ok) { hint.textContent = ''; $('#code').value = ''; $('#code2').value = ''; start(); return; }
  hint.textContent = r.erreur === 'bloque' ? 'Trop d’essais. Réessaie dans 15 minutes.'
    : r.erreur === 'code' ? `Code incorrect${r.reste > 0 ? ` (${r.reste} essai${r.reste > 1 ? 's' : ''} restant${r.reste > 1 ? 's' : ''})` : ''}.`
    : 'Impossible pour l’instant.';
});

/* ---------- Questions : fenêtre au design du BO, à la place de confirm() ---------- */
const ask = ({ k = '', t, h = '', ok = 'OK', bad = false, mail = null }) => new Promise((done) => {
  const d = $('#ask');
  $('#ask-k').textContent = k; $('#ask-t').textContent = t; $('#ask-h').textContent = h;
  $('#ask-ok').textContent = ok; $('#ask-ok').classList.toggle('btn--danger', bad);
  $('#ask-mail-wrap').hidden = !mail;
  if (mail) { $('#ask-mail-l').textContent = mail.label; $('#ask-mail').checked = mail.on !== false; }
  d.returnValue = '';
  d.onclose = () => done(d.returnValue === 'oui' ? { mail: !!mail && $('#ask-mail').checked } : null);
  d.showModal();
});

/* ---------- Vues ---------- */
let view = 'liste';
let retour = 'mails'; // où revient l'éditeur
const VUES = ['liste', 'fiche', 'mails', 'edit', 'reglages'];
const quitter = async () => {
  if (view === 'reglages' && regSale()) return !!(await ask({ k: 'Réglages', t: 'Quitter sans enregistrer ?', h: 'Tes modifications seront perdues.', ok: 'Quitter' }));
  if (view === 'edit' && ed?.sale) return !!(await ask({ k: 'E-mail', t: 'Quitter sans enregistrer ?', h: 'Ce que tu as écrit sera perdu.', ok: 'Quitter' }));
  return true;
};
const go = async (v, id, force = false) => {
  if (!force && v !== view && !(await quitter())) return;
  view = v; if (v === 'fiche') open = id; else if (v !== 'edit') open = null;
  for (const k of VUES) $('#v-' + k).hidden = k !== v;
  const nav = v === 'fiche' ? 'liste' : v === 'edit' ? retour : v;
  document.querySelectorAll('[data-view]').forEach((b) => b.toggleAttribute('aria-current', b.dataset.view === (nav === 'fiche' ? 'liste' : nav)));
  if (v === 'reglages') fillReglages();
  if (v !== 'edit') ed = null;
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
};

/* ---------- Liste ---------- */
const filtre = (i) => tab === 'tout' ? true : tab === 'fini' ? ['annulee', 'refusee'].includes(i.statut) : tab === 'paye' ? !!i.paye : i.statut === tab;
const GROUPES = [
  ['recue', 'À traiter', 'à confirmer ou à refuser', 'var(--lilac-t)'],
  ['attente', 'Liste d’attente', 'si une place se libère', 'var(--rose-t)'],
  ['confirmee', 'Confirmées', 'places réservées', 'var(--sage-t)'],
  ['fini', 'Annulées et refusées', '', 'var(--muted)'],
];
const groupeDe = (i) => ['annulee', 'refusee'].includes(i.statut) ? 'fini' : i.statut;

const render = () => {
  if (!data) return;
  const L = data.inscriptions;
  const n = (s) => L.filter((i) => i.statut === s).length;
  const conf = n('confirmee'), recue = n('recue'), places = data.reglages.places;
  const restantes = Math.max(0, places - data.prises);
  const pct = (x) => Math.min(100, places ? (x / places) * 100 : 0);
  document.querySelectorAll('[data-n]').forEach((el) => { el.textContent = recue || ''; });

  $('#dash').innerHTML = `
    <div class="dash-hero">
      <div class="row"><p class="caps">Places confirmées</p><p class="caps">${L.length} inscription${L.length > 1 ? 's' : ''}</p></div>
      <p class="big">${conf}<small>/ ${places}</small></p>
      <div class="gauge" aria-hidden="true"><i style="width:${pct(conf)}%"></i><i style="width:${pct(recue)}%"></i></div>
      <div class="dash-sub">
        <div><p class="caps">Places libres</p><b>${restantes}</b></div>
        <div><p class="caps">Inscriptions</p><b>${data.reglages.ouvert ? (restantes ? 'Ouvertes' : 'Complet') : 'Fermées'}</b></div>
      </div>
    </div>
    ${[['recue', 't-todo', 'À confirmer', recue, recue ? 'nouvelles demandes' : 'tout est traité'],
       ['attente', 't-wait', 'Liste d’attente', n('attente'), n('attente') ? 'en attente d’une place' : 'personne'],
       ['paye', 't-paid', 'Payées', L.filter((i) => i.paye).length, data.paypal ? 'par PayPal' : 'lien PayPal à régler'],
       ['fini', 't-conf', 'Annulées', n('annulee') + n('refusee'), 'annulées ou refusées']]
      .map(([k, c, t, v, sub]) => `<button class="tile ${c}" type="button" data-tile="${k}" aria-pressed="${tab === k}"><span class="caps">${t}</span><span><b>${v}</b><span class="tile-sub">${sub}</span></span></button>`).join('')}`;

  $('#tabs').innerHTML = TABS.map(([k, t]) => {
    const c = k === 'tout' ? L.length : k === 'fini' ? n('annulee') + n('refusee') : n(k);
    return `<button role="tab" type="button" data-tab="${k}" aria-selected="${tab === k}">${t}<i>${c}</i></button>`;
  }).join('');

  const q = $('#search').value.trim().toLowerCase();
  const items = L.filter(filtre).filter((i) => !q || `${i.prenom} ${i.nom} ${i.email} ${i.tel}`.toLowerCase().includes(q));
  if (!items.length) {
    $('#list').innerHTML = `<div class="empty"><b>Rien ici</b><span>${L.length ? 'Aucune inscription dans ce filtre.' : 'Les inscriptions du site arrivent ici automatiquement.'}</span></div>`;
  } else {
    $('#list').innerHTML = GROUPES.map(([g, t, sub, dot]) => {
      const gi = items.filter((i) => groupeDe(i) === g);
      if (!gi.length) return '';
      return `<p class="group" style="--dot:${dot}">${t} <span>${gi.length}${sub ? ' · ' + sub : ''}</span></p><div class="list">${gi.map(ligne).join('')}</div>`;
    }).join('');
  }
  if (view === 'fiche') fiche();
  if (view === 'mails') mails();
};

const initiales = (i) => ((i.prenom || '?')[0] + (i.nom || '')[0]).trim();
const ligne = (i) => `<button class="row-i st-${i.statut}" type="button" data-open="${i.id}">
    <span class="av">${esc(initiales(i))}</span>
    <span class="who"><b>${esc(i.prenom)} ${esc(i.nom)}${i.paye ? '<span class="paid">· payé</span>' : ''}</b><span>${new Date(i.cree).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} · ${esc(i.email)}</span></span>
    <span class="pill st-${i.statut}">${NOMS[i.statut]}</span>
  </button>`;

/* ---------- Fiche ---------- */
const fiche = () => {
  const i = data.inscriptions.find((x) => x.id === open);
  const el = $('#v-fiche');
  if (!i) { go('liste'); return; }
  const acts = {
    recue: ['confirmer:Confirmer', 'attente:Liste d’attente', 'refuser:Refuser'],
    attente: ['confirmer:Confirmer', 'rouvrir:Remettre à confirmer', 'refuser:Refuser'],
    confirmee: ['renvoyer:Renvoyer l’e-mail', 'annuler:Annuler sa place'],
    annulee: ['rouvrir:Remettre à confirmer'],
    refusee: ['rouvrir:Remettre à confirmer'],
  }[i.statut] || [];
  const tel = (i.tel || '').replace(/[^\d+]/g, '');
  const payLine = !data.paypal ? '<span>Ajoute ton lien PayPal dans Réglages pour l’envoyer.</span>'
    : i.paye ? `<span>Payé le ${quand(i.paye)}</span><button class="btn btn--ghost btn--s" type="button" data-act="paye-non">Retirer</button>`
    : `<span>${i.paypal_envoye ? `Lien envoyé le ${quand(i.paypal_envoye)}` : 'Lien pas encore envoyé'}</span>
       <span class="row-btns"><button class="btn btn--ghost btn--s" type="button" data-act="paypal">${i.paypal_envoye ? 'Renvoyer' : 'Envoyer le lien'}</button>
       <button class="btn btn--s" type="button" data-act="paye">Payé</button></span>`;
  el.innerHTML = `<button class="back" type="button" data-back><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>Inscriptions</button>
  <article class="fiche st-${i.statut}" data-id="${i.id}">
    <div class="f-head"><span class="av">${esc(initiales(i))}</span>
      <div><h2>${esc(i.prenom)} ${esc(i.nom)}</h2><p class="meta"><span class="pill st-${i.statut}">${NOMS[i.statut]}</span>inscrite le ${quand(i.cree)}</p></div></div>
    <div class="f-block"><p class="caps">Contact</p><div class="f-rows">
      <button type="button" data-act="ecrire"><span class="k">E-mail</span><span class="v">${esc(i.email)}</span><span class="go">Écrire</span></button>
      ${tel ? `<a href="tel:${esc(tel)}"><span class="k">Appeler</span><span class="v">${esc(i.tel)}</span></a><a href="sms:${esc(tel)}"><span class="k">SMS</span><span class="v">Écrire un message</span></a>` : ''}
    </div></div>
    <div class="f-block"><p class="caps">Sa place</p>
      <div class="f-acts">${acts.map((a) => { const [k, t] = a.split(':'); return `<button class="btn ${k === 'confirmer' ? '' : k === 'refuser' || k === 'annuler' ? 'btn--bad' : 'btn--ghost'} btn--s" type="button" data-act="${k}">${t}</button>`; }).join('')}</div>
      ${['confirmee', 'recue'].includes(i.statut) ? `<p class="caps" style="margin-top:8px">Paiement</p><div class="f-pay">${payLine}</div>` : ''}
    </div>
    <label class="field f-wide">Note · visible seulement ici<textarea class="input" data-act="note" rows="2" placeholder="Ex. vient avec une amie">${esc(i.note)}</textarea></label>
    <div class="f-block f-wide"><p class="caps">Historique</p><ul class="hist">${(i.mails || []).slice().reverse().map(([t, q]) => `<li><time>${quand(t)}</time>${esc(q)}</li>`).join('') || '<li>—</li>'}</ul></div>
    <button class="f-del f-wide" type="button" data-act="supprimer">Supprimer l’inscription</button>
  </article>`;
};

const act = async (a, id, extra = {}) => {
  const r = await api(a, { id, ...extra }).catch(() => null);
  if (!r) return false;
  if (!r.ok) {
    toast(r.erreur === 'complet' ? 'C’est complet : augmente les places dans Réglages.' : r.erreur === 'paypal' ? 'Ajoute d’abord ton lien PayPal dans Réglages.' : 'Impossible pour l’instant.', true);
    return false;
  }
  data = r;
  if (a === 'supprimer') go('liste', null, true); else render();
  if (r.mail === false) toast('E-mail non envoyé : réessaie.', true);
  return true;
};

const MSG = {
  confirmer: 'Confirmée · e-mail envoyé', attente: 'En liste d’attente', refuser: 'Refusée', rouvrir: 'Remise à confirmer',
  annuler: 'Place annulée', renvoyer: 'E-mail renvoyé', paypal: 'Lien de paiement envoyé', paye: 'Paiement noté', 'paye-non': 'Paiement retiré', supprimer: 'Supprimée',
};

$('#list').addEventListener('click', (e) => { const r = e.target.closest('[data-open]'); if (r) go('fiche', r.dataset.open); });
$('#dash').addEventListener('click', (e) => { const t = e.target.closest('[data-tile]'); if (t) { tab = tab === t.dataset.tile ? 'tout' : t.dataset.tile; render(); } });

$('#v-fiche').addEventListener('click', async (e) => {
  if (e.target.closest('[data-back]')) { go('liste'); return; }
  if (e.target.tagName === 'TEXTAREA') return;
  const b = e.target.closest('[data-act]');
  if (!b || b.tagName === 'TEXTAREA') return;
  const id = open;
  const i = data.inscriptions.find((x) => x.id === id);
  const a = b.dataset.act;
  if (a === 'confirmer') return askConfirm(i);
  if (a === 'ecrire') return editer({ mode: 'personne', id: i.id, cle: i.statut === 'confirmee' ? 'rappel' : '' }, 'liste');
  const nom = `${i.prenom} ${i.nom}`;
  const Q = {
    refuser: { k: 'Refuser la demande', t: nom, ok: 'Refuser', bad: true, mail: { label: 'Lui envoyer l’e-mail « Refus »', on: true } },
    attente: { k: 'Liste d’attente', t: nom, h: 'Sa demande passe en liste d’attente.', ok: 'Mettre en attente', mail: { label: 'Lui envoyer l’e-mail « Liste d’attente »' } },
    rouvrir: { k: 'Remettre à confirmer', t: nom, h: 'Sa demande repasse dans « À traiter ».', ok: 'Remettre', mail: { label: 'Lui écrire qu’une place s’est libérée', on: i.statut === 'attente' } },
    annuler: { k: 'Annuler sa place', t: nom, h: 'Sa place est libérée.', ok: 'Annuler la place', bad: true, mail: { label: 'Lui envoyer l’e-mail « Annulation »', on: false } },
    supprimer: { k: 'Supprimer', t: nom, h: 'L’inscription et son historique disparaissent. Ça ne se rattrape pas.', ok: 'Supprimer', bad: true },
    paypal: { k: i.paypal_envoye ? 'Renvoyer le lien de paiement' : 'Envoyer le lien de paiement', t: nom, h: `À ${i.email}, avec le bouton PayPal${data.reglages.montant ? ' de ' + eur(data.reglages.montant) : ''}.`, ok: 'Envoyer' },
    paye: { k: 'Paiement reçu', t: nom, h: ['recue', 'attente'].includes(i.statut) ? 'Sa place est confirmée et elle reçoit l’e-mail « Place confirmée ».' : 'Le paiement est noté sur sa fiche.', ok: 'C’est payé' },
    'paye-non': { k: 'Retirer le paiement', t: nom, h: 'Le paiement n’apparaîtra plus sur sa fiche. Sa place reste confirmée.', ok: 'Retirer' },
    renvoyer: { k: 'Renvoyer l’e-mail', t: nom, h: `Elle reçoit de nouveau l’e-mail « ${data.modeles[i.statut === 'confirmee' ? 'confirmee' : i.statut === 'attente' ? 'attente' : 'recue'].nom} ».`, ok: 'Renvoyer' },
  }[a];
  let extra = {};
  if (Q) { const r = await ask(Q); if (!r) return; if (Q.mail) extra.mail = r.mail ? 1 : 0; }
  b.disabled = true;
  if (await act(a === 'paye-non' ? 'paye' : a, id, a === 'paye-non' ? { annuler: 1 } : extra)) toast(MSG[a] + (extra.mail ? ' · e-mail envoyé' : ''));
  b.disabled = false;
});

$('#v-fiche').addEventListener('change', (e) => {
  if (e.target.dataset.act !== 'note') return;
  act('note', open, { note: e.target.value }).then((ok) => ok && toast('Note enregistrée'));
});

$('#tabs').addEventListener('click', (e) => { const t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; render(); } });
$('#search').addEventListener('input', render);
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));
$('#groupes').addEventListener('click', (e) => { const b = e.target.closest('[data-g]'); if (b) editer({ mode: 'groupe', statuts: [b.dataset.g], cle: b.dataset.g === 'confirmee' ? 'rappel' : '' }); });
$('#modeles').addEventListener('click', (e) => { const b = e.target.closest('[data-m]'); if (b) editer({ mode: 'modele', cle: b.dataset.m }); });

/* ---------- E-mails ---------- */
const ORDRE = ['recue', 'attente', 'paiement', 'confirmee', 'rappel', 'libre', 'annulee', 'refusee'];
const mails = () => {
  const L = data.inscriptions, n = (st) => L.filter((i) => i.statut === st).length;
  $('#groupes').innerHTML = [['confirmee', 'Confirmées', 'sage'], ['recue', 'À confirmer', 'lilac'], ['attente', 'En attente', 'rose']]
    .map(([k, t, c]) => `<button type="button" class="g-btn g-${c}" data-g="${k}"${n(k) ? '' : ' disabled'}><b>${n(k)}</b><span>${t}</span></button>`).join('');
  $('#modeles').innerHTML = `<div class="list">${ORDRE.map((k) => data.modeles[k]).filter(Boolean).map((m) => `
    <button class="row-m" type="button" data-m="${m.cle}">
      <span class="who"><b>${esc(m.nom)}</b><span>${esc(m.quand)}</span></span>
      <span class="tags">${m.auto ? `<span class="tag${m.actif ? ' tag--on' : ''}">${m.actif ? 'Auto' : 'Coupé'}</span>` : ''}${m.perso ? '<span class="tag">Modifié</span>' : ''}</span>
      <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>
    </button>`).join('')}</div>`;
};

/* Éditeur : un modèle (mode 'modele'), ou un message à une personne ('personne') ou à un groupe ('groupe') */
let ed = null;
const VIDE = { sujet: 'La Chambre 99 · ', titre: 'Salut {prenom}.', texte: '', bouton: '', url: '', details: false };
const STATUTS = [['confirmee', 'Confirmées'], ['recue', 'À confirmer'], ['attente', 'En attente']];
const editer = (o, d) => {
  retour = d || (o.mode === 'personne' ? 'liste' : 'mails');
  ed = { ...o, sale: false };
  partir(o.cle || '');
  go('edit', o.id, true).then(dessiner);
};
// Charge le contenu de départ : un modèle (ses textes actuels) ou une page blanche
const partir = (cle) => {
  const m = data.modeles[cle];
  ed.cle = m ? cle : '';
  ed.m = m ? { sujet: m.sujet, titre: m.titre, texte: m.texte, bouton: m.bouton || '', details: !!m.details, actif: m.actif } : { ...VIDE };
};
const lienFixe = (cle) => ({ paiement: 'le lien PayPal', confirmee: 'sa page perso', rappel: 'sa page perso' }[cle]);
const dessiner = () => {
  const el = $('#v-edit'), m = ed.m, M = data.modeles[ed.cle];
  const i = ed.id && data.inscriptions.find((x) => x.id === ed.id);
  const L = data.inscriptions;
  const nb = ed.mode === 'groupe' ? L.filter((x) => ed.statuts.includes(x.statut)).length : 0;
  const titre = ed.mode === 'modele' ? M.nom : ed.mode === 'personne' ? `À ${i.prenom} ${i.nom}` : 'Écrire à un groupe';
  const sous = ed.mode === 'modele' ? M.quand : ed.mode === 'personne' ? i.email : `${nb} personne${nb > 1 ? 's' : ''} · chacune reçoit son e-mail, avec son prénom`;
  const btnFixe = ed.mode === 'modele' ? 'bouton' in M : !!ed.cle && 'bouton' in M;
  const lien = ed.cle ? lienFixe(ed.cle) : '';
  el.innerHTML = `<button class="back" type="button" data-back><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>${ed.mode === 'personne' ? 'Sa fiche' : 'E-mails'}</button>
  <div class="ed">
    <div class="ed-f">
      <header class="ed-h"><h2>${esc(titre)}</h2><p>${esc(sous)}</p></header>
      ${ed.mode !== 'modele' ? `<div class="chips-l"><span class="caps">Partir de</span><div class="chips">${[['', 'Page blanche'], ...ORDRE.map((k) => [k, data.modeles[k].nom])].map(([k, t]) => `<button type="button" class="chip" data-from="${k}" aria-pressed="${ed.cle === k}">${esc(t)}</button>`).join('')}</div></div>` : ''}
      ${ed.mode === 'groupe' ? `<div class="chips-l"><span class="caps">À qui</span><div class="chips">${STATUTS.map(([k, t]) => `<button type="button" class="chip" data-st="${k}" aria-pressed="${ed.statuts.includes(k)}">${t} · ${L.filter((x) => x.statut === k).length}</button>`).join('')}</div></div>` : ''}
      ${ed.mode === 'modele' && M.auto ? `<label class="switch switch--box"><span>Envoi automatique<small>${m.actif ? 'Part tout seul' : 'Coupé : rien n’est envoyé'}</small></span><input type="checkbox" data-f="actif"${m.actif ? ' checked' : ''}></label>` : ''}
      <div class="ed-card">
        <label class="field">Objet<input class="input" data-f="sujet" maxlength="200" value="${esc(m.sujet)}"></label>
        <label class="field">Titre · en grand<input class="input" data-f="titre" maxlength="160" value="${esc(m.titre)}" placeholder="Facultatif"></label>
        <label class="field">Message · ligne vide = paragraphe, **mot** = gras<textarea class="input" data-f="texte" rows="7" maxlength="5000" placeholder="Écris ton message…">${esc(m.texte)}</textarea></label>
        <div class="chips-l chips-l--in"><span class="caps">Insérer</span><div class="chips">${Object.entries(data.vars).map(([k, t]) => `<button type="button" class="chip chip--v" data-var="{${k}}">${esc(t)}</button>`).join('')}</div></div>
        ${btnFixe || !ed.cle ? `<div class="${!ed.cle ? 'two' : ''}"><label class="field">Bouton${lien ? ' · mène à ' + lien : ''}<input class="input" data-f="bouton" maxlength="60" value="${esc(m.bouton)}" placeholder="${ed.cle ? 'Sans texte, pas de bouton' : 'Facultatif'}"></label>${!ed.cle ? `<label class="field">Lien du bouton<input class="input" data-f="url" inputmode="url" autocapitalize="off" spellcheck="false" value="${esc(m.url || '')}" placeholder="https://…"></label>` : ''}</div>` : ''}
        <label class="switch"><span>Date, heure${ed.cle && M.adresse ? ', lieu' : ''} et tarif<small>Le bloc d’infos sous le message</small></span><input type="checkbox" data-f="details"${m.details ? ' checked' : ''}></label>
      </div>
    </div>
    <div class="ed-p">
      <div class="ed-pb"><span class="caps">Aperçu</span><small id="ed-sj"></small></div>
      <iframe id="ed-ifr" title="Aperçu de l’e-mail" sandbox="allow-same-origin" loading="lazy"></iframe>
    </div>
  </div>
  <div class="ed-bar">
    ${ed.mode === 'modele' && M.perso ? '<button class="btn btn--ghost btn--s" type="button" data-ed="reset" title="Revenir au texte d’origine">Rétablir</button>' : ''}
    <button class="btn btn--ghost btn--s" type="button" data-ed="test" title="M’envoyer un test sur ${esc(data.mail)}">Tester</button>
    <button class="btn btn--s" type="button" data-ed="go">${ed.mode === 'modele' ? 'Enregistrer' : ed.mode === 'groupe' ? `Envoyer à ${nb}` : 'Envoyer'}</button>
  </div>`;
  el.querySelectorAll('textarea[data-f]').forEach(grandir);
  apercu(true);
};
const grandir = (t) => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 520) + 'px'; };
let apT, apN = 0, dernierChamp = null;
const apercu = (tout) => {
  clearTimeout(apT);
  apT = setTimeout(async () => {
    const n = ++apN;
    const r = await api('apercu', { cle: ed.cle, modele: ed.m, id: ed.mode === 'personne' ? ed.id : '' }).catch(() => null);
    if (!r?.ok || n !== apN || !ed) return;
    $('#ed-sj').textContent = r.sujet;
    const f = $('#ed-ifr'), y = f.contentWindow?.scrollY || 0;
    f.onload = () => { const b = f.contentDocument?.documentElement; if (b) f.style.height = b.scrollHeight + 'px'; f.contentWindow.scrollTo(0, y); };
    f.srcdoc = r.html.replace('<head>', '<head><base target="_blank"><style>body{overflow:hidden}</style>');
  }, tout ? 0 : 350);
};
$('#v-edit').addEventListener('input', (e) => {
  const f = e.target.dataset.f; if (!f || !ed) return;
  ed.m[f] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  ed.sale = true;
  if (e.target.tagName === 'TEXTAREA') grandir(e.target);
  if (f === 'actif') e.target.closest('.switch').querySelector('small').textContent = e.target.checked ? 'Part tout seul' : 'Coupé : rien n’est envoyé';
  apercu();
});
$('#v-edit').addEventListener('focusin', (e) => { if (e.target.matches('input[data-f]:not([type=checkbox]), textarea[data-f]')) dernierChamp = e.target; });
$('#v-edit').addEventListener('click', async (e) => {
  if (e.target.closest('[data-back]')) { if (await quitter()) { ed.sale = false; go(retour === 'liste' && ed.id ? 'fiche' : 'mails', ed.id, true); } return; }
  const v = e.target.closest('[data-var]');
  if (v) {
    e.preventDefault();
    const c = dernierChamp && document.contains(dernierChamp) ? dernierChamp : $('#v-edit [data-f="texte"]');
    const a = c.selectionStart ?? c.value.length, b = c.selectionEnd ?? a;
    c.setRangeText(v.dataset.var, a, b, 'end'); c.focus();
    c.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  const fr = e.target.closest('[data-from]');
  if (fr) {
    if (ed.sale && fr.dataset.from !== ed.cle && !(await ask({ k: 'E-mail', t: 'Remplacer ton texte ?', h: `Le texte de « ${fr.dataset.from ? data.modeles[fr.dataset.from].nom : 'Page blanche'} » remplace ce que tu as écrit.`, ok: 'Remplacer' }))) return;
    partir(fr.dataset.from); ed.sale = false; dessiner(); return;
  }
  const st = e.target.closest('[data-st]');
  if (st) { const k = st.dataset.st; ed.statuts = ed.statuts.includes(k) ? ed.statuts.filter((x) => x !== k) : [...ed.statuts, k]; dessiner(); return; }
  const b = e.target.closest('[data-ed]');
  if (!b) return;
  const quoi = b.dataset.ed, m = ed.m;
  if (quoi !== 'reset' && !m.sujet.trim()) { toast('Ajoute un objet.', true); $('#v-edit [data-f="sujet"]').focus(); return; }
  if (quoi === 'go' && ed.mode !== 'modele' && !(m.titre + m.texte).trim()) { toast('Écris d’abord ton message.', true); $('#v-edit [data-f="texte"]').focus(); return; }
  if (!ed.cle && m.bouton.trim() && !/^https?:\/\/\S+$/i.test(m.url.trim())) { toast('Ajoute le lien du bouton (https://…).', true); $('#v-edit [data-f="url"]').focus(); return; }
  if (quoi === 'test') {
    b.disabled = true;
    const r = await api('test-mail', { cle: ed.cle, modele: m }).catch(() => null);
    b.disabled = false;
    toast(r?.ok ? `Test envoyé sur ${data.mail}` : 'Test non envoyé.', !r?.ok);
    return;
  }
  if (quoi === 'reset') {
    if (!(await ask({ k: data.modeles[ed.cle].nom, t: 'Revenir au texte d’origine ?', h: 'Tes modifications de cet e-mail sont effacées.', ok: 'Revenir' }))) return;
    const r = await api('modele-reset', { cle: ed.cle }).catch(() => null);
    if (!r?.ok) { toast('Impossible pour l’instant.', true); return; }
    data = r; partir(ed.cle); ed.sale = false; dessiner(); toast('Texte d’origine remis');
    return;
  }
  // Enregistrer / envoyer
  if (ed.mode === 'groupe') {
    const nb = data.inscriptions.filter((x) => ed.statuts.includes(x.statut)).length;
    if (!nb) { toast('Personne dans ce groupe.', true); return; }
    if (!(await ask({ k: 'Envoyer', t: `${nb} personne${nb > 1 ? 's' : ''}`, h: `« ${m.sujet} » part à ${STATUTS.filter(([k]) => ed.statuts.includes(k)).map(([, t]) => t.toLowerCase()).join(', ')}.`, ok: 'Envoyer' }))) return;
  }
  b.disabled = true;
  const r = ed.mode === 'modele' ? await api('modele-save', { cle: ed.cle, modele: m }).catch(() => null)
    : ed.mode === 'groupe' ? await api('ecrire-groupe', { statuts: ed.statuts, cle: ed.cle, modele: m }).catch(() => null)
    : await api('ecrire', { id: ed.id, cle: ed.cle, modele: m }).catch(() => null);
  b.disabled = false;
  if (!r?.ok) { toast('Impossible pour l’instant.', true); return; }
  data = r; ed.sale = false;
  if (ed.mode === 'modele') { toast('E-mail enregistré'); go('mails', null, true); return; }
  if (ed.mode === 'groupe') { toast(r.rates ? `${r.envoyes} envoyés · ${r.rates} en échec` : `Envoyé à ${r.envoyes} personne${r.envoyes > 1 ? 's' : ''}`, !!r.rates); go('mails', null, true); return; }
  toast(r.mail === false ? 'E-mail non envoyé : réessaie.' : 'E-mail envoyé', r.mail === false);
  if (r.mail !== false) go('fiche', ed.id, true);
});

/* ---------- Confirmation ---------- */
const askConfirm = (i) => {
  const dlg = $('#confirm');
  $('#confirm-name').textContent = `${i.prenom} ${i.nom}`;
  $('#confirm-pp-wrap').hidden = !data.paypal;
  $('#confirm-pp').checked = !!data.paypal && !i.paye;
  // Avec paiement : elle reçoit d'abord le lien PayPal, la confirmation part quand tu marques « Payé »
  const sync = () => {
    const pp = $('#confirm-pp').checked && !$('#confirm-pp-wrap').hidden;
    $('#confirm-hint').textContent = pp
      ? 'Elle reçoit le lien de paiement. Sa place sera confirmée, avec l’e-mail de confirmation, quand tu la marqueras « Payé ».'
      : 'Elle reçoit l’e-mail de confirmation avec le lien vers sa place : date, adresse, itinéraire, calendrier et annulation.';
    $('#confirm-ok').textContent = pp ? 'Envoyer le lien de paiement' : 'Confirmer et envoyer';
  };
  $('#confirm-pp').onchange = sync; sync();
  const conf = data.inscriptions.filter((x) => x.statut === 'confirmee').length;
  $('#confirm-warn').textContent = conf >= data.reglages.places ? `Attention : déjà ${conf} confirmées pour ${data.reglages.places} places.` : '';
  dlg.returnValue = '';
  dlg.showModal();
  dlg.onclose = async () => {
    if (dlg.returnValue !== 'oui') return;
    if ($('#confirm-pp').checked && data.paypal) { if (await act('paypal', i.id, {})) toast(MSG.paypal); return; }
    const extra = {};
    if (conf >= data.reglages.places) extra.forcer = 1;
    if (await act('confirmer', i.id, extra)) toast(MSG.confirmer);
  };
};

/* ---------- Réglages ---------- */
const F = $('#reg-form');
const CHAMPS = ['places', 'adresse', 'date', 'debut', 'fin', 'tarif', 'infos', 'paypal', 'montant', 'cloture', 'expediteur', 'signature', 'reponse'];
const CASES = ['ouvert', 'notif', 'attente', 'tel_requis'];
const lireReg = () => {
  const v = Object.fromEntries(CHAMPS.map((k) => [k, F.elements[k].value.trim()]));
  for (const k of CASES) v[k] = F.elements[k].checked;
  v.validation = F.elements.validation.value || 'manuelle';
  return v;
};
let regBase = '';
const regSale = () => !$('#v-reglages').hidden && regBase && JSON.stringify(lireReg()) !== regBase;
const fillReglages = () => {
  const r = data.reglages;
  for (const k of CHAMPS) F.elements[k].value = r[k] ?? '';
  F.elements.montant.value = r.montant || '';
  F.elements.debut.value = (r.debut || '').padStart(5, '0');
  F.elements.fin.value = r.fin ? r.fin.padStart(5, '0') : '';
  for (const k of CASES) F.elements[k].checked = !!r[k];
  F.elements.validation.value = r.validation || 'manuelle';
  regBase = JSON.stringify(lireReg());
  regEtat();
};
const regEtat = () => {
  $('#savebar').hidden = !regSale();
  const v = lireReg();
  $('#cloture-f').classList.toggle('is-vide', !v.cloture);
  const clos = v.cloture && Date.parse(v.cloture) <= Date.now();
  $('#ouvert-hint').textContent = !v.ouvert ? 'Le formulaire affiche « Inscriptions fermées »'
    : clos ? 'Fermées : la date de fermeture est passée'
    : v.cloture ? 'Jusqu’au ' + new Date(v.cloture).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'Le formulaire est en ligne';
  $('#pp-hint').textContent = data.paypal ? `Le bouton mène à ${data.paypal.replace(/^https:\/\//, '')}` : 'Sans lien, pas de bouton de paiement dans les e-mails.';
};
F.addEventListener('input', regEtat);
F.addEventListener('change', regEtat);
addEventListener('beforeunload', (e) => { if (regSale() || ed?.sale) e.preventDefault(); });

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const a = b.dataset.a;
  if (a === 'rafraichir') { b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin'); await start(); toast('À jour'); return; }
  if (a === 'reg-reset') { fillReglages(); return; }
  if (a === 'reg-save') {
    b.disabled = true;
    const r = await api('reglages', { reglages: lireReg() }).catch(() => null);
    b.disabled = false;
    if (!r?.ok) {
      const E = { paypal: ['paypal', 'Lien PayPal invalide (ex. paypal.me/drickson).'], debut: ['debut', 'Indique l’heure de début.'], fin: ['fin', 'Heure de fin invalide.'],
        date: ['date', 'Indique la date du workshop.'], cloture: ['cloture', 'Date de fermeture invalide.'], reponse: ['reponse', 'Adresse de réponse invalide.'] }[r?.erreur];
      toast(E ? E[1] : 'Impossible d’enregistrer.', true);
      if (E) F.elements[E[0]].focus();
      return;
    }
    data = r; fillReglages(); render(); toast('Réglages enregistrés');
    return;
  }
  if (a === 'code') {
    const c = $('#newcode').value;
    if (c.length < 6) { toast('6 caractères minimum.', true); return; }
    const r = await api('changer-code', { code: c }).catch(() => null);
    if (r?.ok) { $('#newcode').value = ''; toast('Code changé'); } else toast('Impossible pour l’instant.', true);
    return;
  }
  if (a === 'logout') { if (!(await ask({ k: 'Accès', t: 'Se déconnecter ?', h: 'Il faudra ressaisir ton code.', ok: 'Se déconnecter' }))) return; await api('deconnexion', {}).catch(() => {}); showLogin(true); }
});

/* ---------- Démarrage ---------- */
const start = async () => {
  const r = await api('liste').catch(() => null);
  if (!r?.ok) return;
  data = r;
  $('#login').hidden = true; $('#app').hidden = false;
  $('#status').textContent = 'À jour · ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  render();
};

(async () => {
  const e = await api('etat').catch(() => null);
  if (!e) { document.body.innerHTML = '<p class="empty">Back office indisponible.</p>'; return; }
  if (e.connecte) start(); else showLogin(e.code);
})();

// Rafraîchit quand on revient sur l'onglet (nouvelles inscriptions)
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#app').hidden && !['reglages', 'edit'].includes(view) && !$('#confirm').open && !$('#ask').open) start(); });
