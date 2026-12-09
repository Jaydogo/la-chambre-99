// Formulaire commun aux propositions : validation, puis confirmation (aucun envoi pour l'instant).
document.querySelectorAll('form[data-done]').forEach((form) => {
  const done = document.getElementById(form.dataset.done);
  const err = form.querySelector('.err');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    let first = null;
    for (const el of form.elements) {
      if (!el.name) continue;
      if (el.checkValidity()) el.removeAttribute('aria-invalid');
      else { el.setAttribute('aria-invalid', 'true'); first ||= el; }
    }
    if (first) { err.hidden = false; first.focus(); return; }
    err.hidden = true;
    form.hidden = true;
    done.hidden = false;
    done.focus();
  });
  done.querySelector('button').addEventListener('click', () => {
    form.reset();
    done.hidden = true;
    form.hidden = false;
    form.elements[0].focus();
  });
});
document.querySelectorAll('video').forEach((v) => { v.muted = true; v.play().catch(() => {}); });
