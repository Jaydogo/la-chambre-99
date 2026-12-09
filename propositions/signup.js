// Formulaire commun aux propositions : validation champ par champ, envoi, notification et confirmation.
// Pour recevoir les inscriptions, mettre l'adresse du service dans data-endpoint sur le <form>
// (Formspree, Google Apps Script…). Sans adresse, l'envoi est simulé.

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
    case 'tel': return !v || PHONE.test(v) ? '' : 'Invalide';
    default: return el.required && !v ? 'Obligatoire' : '';
  }
};

document.querySelectorAll('form[data-done]').forEach((form) => {
  const done = document.getElementById(form.dataset.done);
  const err = form.querySelector('.err');
  const send = form.querySelector('[type="submit"]');
  const sendLabel = send.textContent;
  const fields = [...form.elements].filter((el) => el.name);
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
    send.textContent = 'Envoi…';
    let ok = true;
    try {
      if (form.dataset.endpoint) {
        const res = await fetch(form.dataset.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(data),
        });
        if (!res.ok) throw new Error(res.status);
      } else {
        await new Promise((r) => setTimeout(r, 900)); // envoi simulé
      }
    } catch {
      ok = false;
    }
    send.removeAttribute('aria-busy');
    send.disabled = false;
    send.textContent = sendLabel;
    if (!ok) { notify('Envoi impossible. Réessaie.', false); return; }

    notify('Inscription envoyée');
    const big = done.querySelector('.big');
    if (big) { big.dataset.base ||= big.textContent.replace(/\.$/, ''); big.textContent = `${big.dataset.base}, ${data.prenom}.`; }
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

document.querySelectorAll('video').forEach((v) => { v.muted = true; v.play().catch(() => {}); });
