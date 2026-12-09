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

/* ---------- Vues ---------- */
let view = 'liste';
const go = (v, id) => {
  view = v; if (v === 'fiche') open = id; else open = null;
  for (const k of ['liste', 'fiche', 'reglages']) $('#v-' + k).hidden = k !== v;
  document.querySelectorAll('[data-view]').forEach((b) => b.toggleAttribute('aria-current', b.dataset.view === (v === 'fiche' ? 'liste' : v)));
  if (v === 'reglages') fillReglages();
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
};

const initiales = (i) => ((i.prenom || '?')[0] + (i.nom || '')[0]).trim();
const ligne = (i) => `<button class="row-i st-${i.statut}" type="button" data-open="${i.id}">
    <span class="av">${esc(initiales(i))}</span>
    <span class="who"><b>${esc(i.prenom)} ${esc(i.nom)}${i.paye ? '<span class="paid">· payé</span>' : ''}</b><span>${esc(i.email)} · ${quand(i.cree)}</span></span>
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
    confirmee: ['renvoyer:Renvoyer la confirmation', 'annuler:Annuler sa place'],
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
      <a href="mailto:${esc(i.email)}"><span class="k">E-mail</span><span class="v">${esc(i.email)}</span></a>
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
  if (a === 'supprimer') go('liste'); else render();
  if (r.mail === false) toast('E-mail non envoyé : réessaie.', true);
  return true;
};

const MSG = {
  confirmer: 'Confirmée · e-mail envoyé', attente: 'En liste d’attente', refuser: 'Refusée', rouvrir: 'Remise à confirmer',
  annuler: 'Place annulée', renvoyer: 'E-mail renvoyé', paypal: 'Lien de paiement envoyé', paye: 'Payée · place confirmée', 'paye-non': 'Paiement retiré', supprimer: 'Supprimée',
};

$('#list').addEventListener('click', (e) => { const r = e.target.closest('[data-open]'); if (r) go('fiche', r.dataset.open); });
$('#dash').addEventListener('click', (e) => { const t = e.target.closest('[data-tile]'); if (t) { tab = tab === t.dataset.tile ? 'tout' : t.dataset.tile; render(); } });

$('#v-fiche').addEventListener('click', async (e) => {
  if (e.target.closest('[data-back]')) { go('liste'); return; }
  const b = e.target.closest('[data-act]');
  if (!b || b.tagName === 'TEXTAREA') return;
  const id = open;
  const i = data.inscriptions.find((x) => x.id === id);
  const a = b.dataset.act;
  if (a === 'confirmer') return askConfirm(i);
  let extra = {};
  if (a === 'refuser') { if (!confirm(`Refuser ${i.prenom} ${i.nom} ?`)) return; extra.mail = confirm('Lui envoyer un e-mail pour le dire ?'); }
  if (a === 'attente' || a === 'rouvrir') extra.mail = confirm(a === 'attente' ? 'Lui envoyer l’e-mail de liste d’attente ?' : 'Lui écrire qu’une place s’est libérée ?');
  if (a === 'annuler' && !confirm(`Annuler la place de ${i.prenom} ${i.nom} ? (pas d’e-mail envoyé)`)) return;
  if (a === 'supprimer' && !confirm(`Supprimer définitivement ${i.prenom} ${i.nom} ? Ça ne se rattrape pas.`)) return;
  if (a === 'paypal' && !confirm(`Envoyer le lien de paiement à ${i.email} ?`)) return;
  if (a === 'paye' && !confirm(['recue', 'attente'].includes(i.statut)
    ? `Paiement reçu de ${i.prenom} ${i.nom} ? Sa place est confirmée et elle reçoit l’e-mail de confirmation.`
    : `Marquer ${i.prenom} ${i.nom} comme payée ?`)) return;
  b.disabled = true;
  if (await act(a === 'paye-non' ? 'paye' : a, id, a === 'paye-non' ? { annuler: 1 } : extra)) toast(MSG[a]);
  b.disabled = false;
});

$('#v-fiche').addEventListener('change', (e) => {
  if (e.target.dataset.act !== 'note') return;
  act('note', open, { note: e.target.value }).then((ok) => ok && toast('Note enregistrée'));
});

$('#tabs').addEventListener('click', (e) => { const t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; render(); } });
$('#search').addEventListener('input', render);
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));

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
const fillReglages = () => {
  const r = data.reglages;
  for (const k of ['places', 'adresse', 'debut', 'fin', 'tarif', 'infos', 'paypal']) F.elements[k].value = r[k] ?? '';
  F.elements.montant.value = r.montant || '';
  F.elements.ouvert.checked = !!r.ouvert;
  F.elements.notif.checked = !!r.notif;
  ppHint();
};
const ppHint = () => {
  $('#pp-hint').textContent = data.paypal ? `Lien envoyé : ${data.paypal}` : 'Sans lien, le bouton PayPal n’apparaît pas.';
};

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const a = b.dataset.a;
  if (a === 'rafraichir') { b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin'); await start(); toast('À jour'); return; }
  if (a === 'reg-save') {
    const v = Object.fromEntries(['places', 'adresse', 'debut', 'fin', 'tarif', 'infos', 'paypal', 'montant'].map((k) => [k, F.elements[k].value]));
    v.ouvert = F.elements.ouvert.checked; v.notif = F.elements.notif.checked;
    b.disabled = true;
    const r = await api('reglages', { reglages: v }).catch(() => null);
    b.disabled = false;
    if (!r?.ok) { toast(r?.erreur === 'paypal' ? 'Lien PayPal invalide (ex. paypal.me/drickson).' : r?.erreur === 'debut' ? 'Heure de début au format 14:00.' : r?.erreur === 'fin' ? 'Heure de fin au format 17:00.' : 'Impossible d’enregistrer.', true); return; }
    data = r; render(); fillReglages(); toast('Réglages enregistrés');
    return;
  }
  if (a === 'test') {
    b.disabled = true;
    const r = await api('test-mail', { quoi: b.dataset.q, paypal: 1 }).catch(() => null);
    b.disabled = false;
    toast(r?.ok ? 'E-mail de test envoyé' : 'E-mail non envoyé', !r?.ok);
    return;
  }
  if (a === 'code') {
    const c = $('#newcode').value;
    if (c.length < 6) { toast('6 caractères minimum.', true); return; }
    const r = await api('changer-code', { code: c }).catch(() => null);
    if (r?.ok) { $('#newcode').value = ''; toast('Code changé'); } else toast('Impossible pour l’instant.', true);
    return;
  }
  if (a === 'logout') { await api('deconnexion', {}).catch(() => {}); showLogin(true); }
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
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#app').hidden && view !== 'reglages' && !$('#confirm').open) start(); });
