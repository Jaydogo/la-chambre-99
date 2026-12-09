// La Chambre 99 — inscription.
// Pour l'instant aucun envoi : le formulaire est validé puis la confirmation s'affiche.
// Brancher un service (Formspree, Google Sheets, Supabase…) dans sendSignup().

(function () {
  const video = document.querySelector('.hero-video');
  if (video) {
    video.muted = true;
    const p = video.play();
    if (p && p.catch) p.catch(() => {});
  }

  // Frise : deux fois la même suite de cases pour une boucle sans à-coup.
  const frieze = document.querySelector('.frieze');
  if (frieze) {
    const poses = ['a', 'b', 'c'];
    const track = document.createElement('div');
    track.className = 'frieze-track';
    const SLOTS = 12;
    for (let copy = 0; copy < 2; copy++) {
      for (let s = 0; s < SLOTS; s++) {
        const slot = document.createElement('div');
        slot.className = 'slot';
        // décalage propre à chaque case pour que les poses ne changent pas toutes ensemble
        slot.style.setProperty('--d', `${-((s * 0.37) % 1.5).toFixed(2)}s`);
        for (let k = 0; k < 3; k++) {
          const img = document.createElement('img');
          img.src = `assets/dancer-${poses[(s + k) % 3]}.png`;
          img.alt = '';
          img.decoding = 'async';
          slot.appendChild(img);
        }
        track.appendChild(slot);
      }
    }
    frieze.appendChild(track);
  }

  const form = document.getElementById('form');
  const formView = document.getElementById('form-view');
  const doneView = document.getElementById('done-view');
  const error = document.getElementById('error');
  const again = document.getElementById('again');

  async function sendSignup(data) {
    // TODO : envoyer `data` au service choisi.
    return data;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    let firstInvalid = null;
    for (const el of form.elements) {
      if (!el.willValidate) continue;
      const ok = el.checkValidity();
      el.setAttribute('aria-invalid', ok ? 'false' : 'true');
      if (!ok && !firstInvalid) firstInvalid = el;
    }
    if (firstInvalid) {
      error.textContent = 'Il manque une info : prénom, nom et un e-mail valide.';
      error.hidden = false;
      firstInvalid.focus();
      return;
    }
    error.hidden = true;
    await sendSignup(Object.fromEntries(new FormData(form)));
    formView.hidden = true;
    doneView.hidden = false;
    doneView.focus();
  });

  again.addEventListener('click', () => {
    form.reset();
    for (const el of form.elements) el.removeAttribute('aria-invalid');
    doneView.hidden = true;
    formView.hidden = false;
    form.elements.prenom.focus();
  });
})();
