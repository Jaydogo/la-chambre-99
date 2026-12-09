// La Chambre 99 · formulaire d'inscription du site
// Validation champ par champ, envoi au serveur (data-endpoint), notification, confirmation,
// et état du workshop (places restantes, liste d'attente, lieu, tarif) lu au chargement.

const style = document.createElement('style');
style.textContent = `
  form[hidden], .done[hidden] { display: none !important; }
  .f-err { display: block; margin-top: 6px; font: 10.5px/1.3 'Red Hat Mono', ui-monospace, monospace; letter-spacing: .02em; text-transform: none; color: #B3261E; }
  .f-err[hidden] { display: none; }
  .send[aria-busy="true"] { opacity: .7; cursor: progress; }
  .toast { position: fixed; z-index: 50; left: 50%; top: calc(12px + env(safe-area-inset-top)); transform: translate(-50%, -16px); opacity: 0; pointer-events: none;
    display: flex; align-items: center; gap: 10px; max-width: calc(100vw - 24px); padding: 12px 16px; white-space: nowrap;
    background: rgba(36, 28, 24, .72); -webkit-backdrop-filter: blur(20px) saturate(1.4); backdrop-filter: blur(20px) saturate(1.4);
    border: 1px solid rgba(255,255,255,.28); color: #fff; font: 12px/1.3 'Red Hat Mono', ui-monospace, monospace; text-transform: uppercase; letter-spacing: .04em;
    transition: opacity .3s ease, transform .3s ease; }
  .toast.on { opacity: 1; transform: translate(-50%, 0); }
  .toast svg { flex: none; }
  @media (prefers-reduced-motion: reduce) { .toast { transition: opacity .2s; transform: translate(-50%, 0); } }
`;
document.head.appendChild(style);

// Notification en haut de l'écran
const toast = document.createElement('div');
toast.className = 'toast';
toast.setAttribute('role', 'status');
toast.setAttribute('aria-live', 'polite');
document.body.appendChild(toast);
let toastTimer;
const notify = (text, ok = true) => {
  toast.innerHTML = ok
    ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"><path d="M4 12.5l5 5L20 6.5"/></svg><span></span>'
    : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"><path d="M12 5v9M12 18.5v.5"/></svg><span></span>';
  toast.lastChild.textContent = text;
  toast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('on'), 4000);
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[\d\s.\-()]{10,}$/;

// Message d'erreur d'un champ, ou '' s'il est bon
const check = (el) => {
  const v = el.value.trim();
  switch (el.name) {
    case 'prenom': return v ? '' : 'Obligatoire';
    case 'nom': return v ? '' : 'Obligatoire';
    case 'email': return !v ? 'Obligatoire' : EMAIL.test(v) ? '' : 'Invalide';
    case 'tel': return !v ? (el.required ? 'Obligatoire' : '') : PHONE.test(v) ? '' : 'Invalide';
    default: return el.required && !v ? 'Obligatoire' : '';
  }
};

document.querySelectorAll('form[data-done]').forEach((form) => {
  const done = document.getElementById(form.dataset.done);
  const err = form.querySelector('.err');
  const send = form.querySelector('[type="submit"]');
  const fields = [...form.elements].filter((el) => el.name && !el.classList.contains('hp'));
  const hp = form.querySelector('.hp');
  let tried = false;

  // Une ligne d'erreur sous chaque champ, liée au champ pour les lecteurs d'écran
  fields.forEach((el) => {
    const msg = document.createElement('span');
    msg.className = 'f-err';
    msg.id = `${form.dataset.done}-${el.name}-err`;
    msg.hidden = true;
    el.insertAdjacentElement('afterend', msg);
    el.setAttribute('aria-describedby', msg.id);
    el.msg = msg;
  });

  const show = (el) => {
    const m = check(el);
    el.msg.textContent = m;
    el.msg.hidden = !m;
    if (m) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
    return !m;
  };

  const refreshSummary = () => {
    if (!err || !tried) return;
    const bad = fields.filter((el) => check(el));
    err.hidden = !bad.length;
    if (bad.length) err.textContent = bad.length === 1 ? '1 champ à corriger.' : `${bad.length} champs à corriger.`;
  };

  // Après une première tentative, les erreurs se corrigent en direct
  fields.forEach((el) => {
    el.addEventListener('input', () => { if (tried || el.hasAttribute('aria-invalid')) show(el); refreshSummary(); });
    el.addEventListener('blur', () => { if (el.value.trim()) show(el); });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (send.getAttribute('aria-busy') === 'true') return;
    tried = true;
    const bad = fields.filter((el) => !show(el));
    refreshSummary();
    if (bad.length) { bad[0].focus(); return; }

    const data = Object.fromEntries(fields.map((el) => [el.name, el.value.trim()]));
    send.setAttribute('aria-busy', 'true');
    send.disabled = true;
    const label = send.textContent;
    send.textContent = 'Envoi…';
    let rep = null;
    try {
      const res = await fetch(form.dataset.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ ...data, site: hp ? hp.value : '' }),
      });
      rep = await res.json().catch(() => ({ ok: false }));
    } catch {
      rep = null;
    }
    send.removeAttribute('aria-busy');
    send.disabled = false;
    send.textContent = label;
    if (!rep?.ok) {
      if (rep?.erreur === 'deja') {
        const email = form.elements.email;
        email.msg.textContent = 'Déjà inscrit'; email.msg.hidden = false; email.setAttribute('aria-invalid', 'true'); email.focus();
        notify(rep.statut === 'attente' ? 'Tu es déjà sur la liste d’attente.' : 'Cet e-mail est déjà inscrit.', false);
      } else if (rep?.erreur === 'champs') {
        (rep.champs || []).forEach((n) => { const el = form.elements[n]; if (el) { el.msg.textContent = 'Invalide'; el.msg.hidden = false; el.setAttribute('aria-invalid', 'true'); } });
        notify('Vérifie les champs en rouge.', false);
      } else if (rep?.erreur === 'complet') {
        notify('C’est complet, désolé.', false); etat();
      } else if (rep?.erreur === 'ferme') {
        notify('Les inscriptions sont fermées.', false);
      } else if (rep?.erreur === 'trop') {
        notify('Trop d’essais. Réessaie plus tard.', false);
      } else {
        notify('Envoi impossible. Réessaie.', false);
      }
      return;
    }

    const attente = rep.statut === 'attente', paiement = rep.suite === 'paiement', conf = rep.statut === 'confirmee';
    notify(attente ? 'Ajouté à la liste d’attente' : 'Inscription envoyée');
    const big = done.querySelector('.big');
    if (big) big.textContent = attente ? `Liste d’attente, ${data.prenom}.` : `À bientôt, ${data.prenom}.`;
    const msg = done.querySelector('[data-done-msg]');
    if (msg) msg.textContent = attente ? `Le workshop est complet : tu es n° ${rep.rang || 1} sur la liste d’attente.` : conf ? 'Ta place est confirmée.' : paiement ? 'Une place t’attend.' : 'Ta demande est enregistrée.';
    const sub = done.querySelector('[data-done-sub]');
    if (sub) sub.textContent = attente ? 'Si une place se libère, tu reçois un e-mail.' : conf ? 'Tout est dans l’e-mail que tu viens de recevoir.' : paiement ? 'Règle-la avec le lien reçu par e-mail : ta place est confirmée dès le paiement.' : 'Tu reçois un e-mail, puis la confirmation de ta place.';
    etat();
    tried = false;
    if (err) err.hidden = true;
    form.hidden = true;
    done.hidden = false;
    done.focus();
  });

  done.querySelector('button').addEventListener('click', () => {
    form.reset();
    fields.forEach((el) => { el.removeAttribute('aria-invalid'); el.msg.hidden = true; });
    if (err) err.hidden = true;
    done.hidden = true;
    form.hidden = false;
    form.elements[0].focus();
  });
});

// État du workshop : lieu, tarif, places restantes, complet → liste d'attente
const etat = async () => {
  const form = document.querySelector('form[data-endpoint]');
  if (!form) return;
  const e = await fetch(form.dataset.endpoint, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  if (!e) return;
  document.querySelectorAll('[data-info]').forEach((el) => { const v = e[el.dataset.info]; if (v) el.textContent = v; });
  if (e.debut_iso) dispatchEvent(new CustomEvent('c99-debut', { detail: e.debut_iso }));
  const send = form.querySelector('.send');
  let line = form.querySelector('.places');
  if (!line) { line = document.createElement('p'); line.className = 'places'; send.insertAdjacentElement('afterend', line); }
  const tel = form.elements.tel;
  if (tel) { tel.required = !!e.tel_requis; tel.closest('label').firstChild.textContent = e.tel_requis ? 'Téléphone' : 'Téléphone · facultatif'; }
  send.disabled = false;
  if (!e.ouvert) {
    send.textContent = e.complet ? 'Complet' : 'Inscriptions fermées'; send.disabled = true; line.textContent = e.complet ? 'Toutes les places sont prises' : '';
  } else if (e.complet) {
    send.textContent = 'Rejoindre la liste d’attente'; line.textContent = 'Complet · liste d’attente ouverte';
  } else {
    send.textContent = 'S’inscrire';
    line.textContent = e.restantes <= 5 ? `Plus que ${e.restantes} place${e.restantes > 1 ? 's' : ''}` : '';
  }
  line.hidden = !line.textContent;
};
etat();

document.querySelectorAll('video').forEach((v) => { v.muted = true; v.play().catch(() => {}); });
