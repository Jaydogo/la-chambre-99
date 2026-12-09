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
  $('#login-kicker').textContent = code ? 'Inscriptions' : 'Première visite · choisis ton code';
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

/* ---------- Liste ---------- */
const filtre = (i) => tab === 'tout' ? true : tab === 'fini' ? ['annulee', 'refusee'].includes(i.statut) : i.statut === tab;

const render = () => {
  const L = data.inscriptions;
  const n = (s) => L.filter((i) => i.statut === s).length;
  const conf = n('confirmee');
  const restantes = Math.max(0, data.reglages.places - data.prises);
  $('#stats').innerHTML = `
    <div class="stat"><b>${conf}<small>/${data.reglages.places}</small></b><span>Confirmées</span></div>
    <div class="stat"><b>${n('recue')}</b><span>À confirmer</span></div>
    <div class="stat"><b>${n('attente')}</b><span>Attente</span></div>
    <div class="stat"><b>${restantes}</b><span>${data.reglages.ouvert ? 'Places libres' : 'Fermé'}</span></div>`;

  $('#tabs').innerHTML = TABS.map(([k, t]) => {
    const c = k === 'tout' ? L.length : k === 'fini' ? n('annulee') + n('refusee') : n(k);
    return `<button class="tab" role="tab" type="button" data-tab="${k}" aria-selected="${tab === k}">${t}<i>${c}</i></button>`;
  }).join('');

  const q = $('#search').value.trim().toLowerCase();
  const items = L.filter(filtre).filter((i) => !q || `${i.prenom} ${i.nom} ${i.email} ${i.tel}`.toLowerCase().includes(q));
  if (!items.length) {
    $('#list').innerHTML = `<p class="empty">${L.length ? 'Rien ici.' : 'Pas encore d’inscription. Elles arriveront ici.'}</p>`;
    return;
  }
  $('#list').innerHTML = items.map(card).join('');
};

const card = (i) => {
  const isOpen = open === i.id;
  const pp = i.paye ? '<span class="badge-pp">· payé</span>' : '';
  const acts = {
    recue: ['confirmer:Confirmer', 'attente:Liste d’attente', 'refuser:Refuser'],
    attente: ['confirmer:Confirmer', 'rouvrir:Remettre à confirmer', 'refuser:Refuser'],
    confirmee: ['renvoyer:Renvoyer la confirmation', 'annuler:Annuler sa place'],
    annulee: ['rouvrir:Remettre à confirmer'],
    refusee: ['rouvrir:Remettre à confirmer'],
  }[i.statut] || [];
  const payLine = !data.paypal ? '<span>Ajoute ton lien PayPal dans Réglages pour l’envoyer.</span>'
    : i.paye ? `<span>Payé le ${quand(i.paye)}</span><button class="btn btn--ghost btn--s" type="button" data-act="paye-non">Retirer</button>`
    : `<span>${i.paypal_envoye ? `Lien envoyé le ${quand(i.paypal_envoye)}` : 'Lien PayPal pas encore envoyé'}</span>
       <span class="acts"><button class="btn btn--ghost btn--s" type="button" data-act="paypal">${i.paypal_envoye ? 'Renvoyer' : 'Envoyer le lien'}</button>
       <button class="btn btn--ghost btn--s" type="button" data-act="paye">Payé</button></span>`;
  return `<article class="card" data-id="${i.id}">
    <button class="card-head" type="button" data-act="toggle" aria-expanded="${isOpen}">
      <span class="card-name">${esc(i.prenom)} ${esc(i.nom)}${pp}</span>
      <span class="badge badge--${i.statut}">${NOMS[i.statut]}</span>
      <span class="card-meta">${esc(i.email)} · ${quand(i.cree)}</span>
    </button>
    ${isOpen ? `<div class="card-body">
      <div class="contact">
        <a class="btn btn--ghost btn--s" href="mailto:${esc(i.email)}">E-mail</a>
        ${i.tel ? `<a class="btn btn--ghost btn--s" href="tel:${esc(i.tel.replace(/[^\d+]/g, ''))}">Appeler · ${esc(i.tel)}</a>
        <a class="btn btn--ghost btn--s" href="sms:${esc(i.tel.replace(/[^\d+]/g, ''))}">SMS</a>` : ''}
      </div>
      <div class="acts">${acts.map((a) => { const [k, t] = a.split(':'); return `<button class="btn ${k === 'confirmer' ? '' : k === 'refuser' || k === 'annuler' ? 'btn--bad' : 'btn--ghost'} btn--s" type="button" data-act="${k}">${t}</button>`; }).join('')}</div>
      ${['confirmee', 'recue'].includes(i.statut) ? `<div class="pay">${payLine}</div>` : ''}
      <label class="field note">Note<textarea data-act="note" rows="2" placeholder="Visible seulement ici">${esc(i.note)}</textarea></label>
      <ul class="hist">${(i.mails || []).slice().reverse().map(([t, q]) => `<li><time>${quand(t)}</time>${esc(q)}</li>`).join('')}</ul>
      <div class="acts"><button class="btn btn--bad btn--s" type="button" data-act="supprimer">Supprimer</button></div>
    </div>` : ''}
  </article>`;
};

const act = async (a, id, extra = {}) => {
  const r = await api(a, { id, ...extra }).catch(() => null);
  if (!r) return false;
  if (!r.ok) {
    toast(r.erreur === 'complet' ? 'C’est complet : augmente les places dans Réglages.' : r.erreur === 'paypal' ? 'Ajoute d’abord ton lien PayPal dans Réglages.' : 'Impossible pour l’instant.', true);
    return false;
  }
  data = r; render();
  if (r.mail === false) toast('E-mail non envoyé : réessaie.', true);
  return true;
};

const MSG = {
  confirmer: 'Confirmée · e-mail envoyé', attente: 'En liste d’attente', refuser: 'Refusée', rouvrir: 'Remise à confirmer',
  annuler: 'Place annulée', renvoyer: 'E-mail renvoyé', paypal: 'Lien PayPal envoyé', paye: 'Marquée payée', 'paye-non': 'Paiement retiré', supprimer: 'Supprimée',
};

$('#list').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || b.tagName === 'TEXTAREA') return;
  const id = b.closest('.card').dataset.id;
  const i = data.inscriptions.find((x) => x.id === id);
  const a = b.dataset.act;
  if (a === 'toggle') { open = open === id ? null : id; render(); return; }
  if (a === 'confirmer') return askConfirm(i);
  let extra = {};
  if (a === 'refuser') { if (!confirm(`Refuser ${i.prenom} ${i.nom} ?`)) return; extra.mail = confirm('Lui envoyer un e-mail pour le dire ?'); }
  if (a === 'attente' || a === 'rouvrir') extra.mail = confirm(a === 'attente' ? 'Lui envoyer l’e-mail de liste d’attente ?' : 'Lui écrire qu’une place s’est libérée ?');
  if (a === 'annuler' && !confirm(`Annuler la place de ${i.prenom} ${i.nom} ? (pas d’e-mail envoyé)`)) return;
  if (a === 'supprimer' && !confirm(`Supprimer définitivement ${i.prenom} ${i.nom} ? Ça ne se rattrape pas.`)) return;
  if (a === 'paypal' && !confirm(`Envoyer le lien PayPal à ${i.email} ?`)) return;
  b.disabled = true;
  if (await act(a === 'paye-non' ? 'paye' : a, id, a === 'paye-non' ? { annuler: 1 } : extra)) toast(MSG[a]);
  b.disabled = false;
});

$('#list').addEventListener('change', (e) => {
  if (e.target.dataset.act !== 'note') return;
  act('note', e.target.closest('.card').dataset.id, { note: e.target.value }).then((ok) => ok && toast('Note enregistrée'));
});

$('#tabs').addEventListener('click', (e) => { const t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; render(); } });
$('#search').addEventListener('input', render);

/* ---------- Confirmation ---------- */
const askConfirm = (i) => {
  const dlg = $('#confirm');
  $('#confirm-name').textContent = `${i.prenom} ${i.nom}`;
  $('#confirm-pp-wrap').hidden = !data.paypal;
  $('#confirm-pp').checked = !!data.paypal && !i.paye;
  const conf = data.inscriptions.filter((x) => x.statut === 'confirmee').length;
  $('#confirm-warn').textContent = conf >= data.reglages.places ? `Attention : déjà ${conf} confirmées pour ${data.reglages.places} places.` : '';
  dlg.returnValue = '';
  dlg.showModal();
  dlg.onclose = async () => {
    if (dlg.returnValue !== 'oui') return;
    const extra = { paypal: $('#confirm-pp').checked ? 1 : 0 };
    if (conf >= data.reglages.places) extra.forcer = 1;
    if (await act('confirmer', i.id, extra)) toast(MSG.confirmer);
  };
};

/* ---------- Réglages ---------- */
const F = $('#reg-form');
const fillReglages = () => {
  const r = data.reglages;
  for (const k of ['places', 'adresse', 'fin', 'tarif', 'infos', 'paypal']) F.elements[k].value = r[k] ?? '';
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
  if (a === 'reglages') { fillReglages(); $('#sheet').showModal(); return; }
  if (a === 'reg-save') {
    const v = Object.fromEntries(['places', 'adresse', 'fin', 'tarif', 'infos', 'paypal', 'montant'].map((k) => [k, F.elements[k].value]));
    v.ouvert = F.elements.ouvert.checked; v.notif = F.elements.notif.checked;
    b.disabled = true;
    const r = await api('reglages', { reglages: v }).catch(() => null);
    b.disabled = false;
    if (!r?.ok) { toast(r?.erreur === 'paypal' ? 'Lien PayPal invalide (ex. paypal.me/drickson).' : r?.erreur === 'fin' ? 'Heure de fin au format 17:00.' : 'Impossible d’enregistrer.', true); return; }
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
  if (a === 'logout') { await api('deconnexion', {}).catch(() => {}); $('#sheet').close(); showLogin(true); }
});

/* ---------- Démarrage ---------- */
const start = async () => {
  const r = await api('liste').catch(() => null);
  if (!r?.ok) return;
  data = r;
  $('#login').hidden = true; $('#app').hidden = false;
  render();
};

(async () => {
  const e = await api('etat').catch(() => null);
  if (!e) { document.body.innerHTML = '<p class="empty">Back office indisponible.</p>'; return; }
  if (e.connecte) start(); else showLogin(e.code);
})();

// Rafraîchit quand on revient sur l'onglet (nouvelles inscriptions)
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#app').hidden && !$('#sheet').open && !$('#confirm').open) start(); });
