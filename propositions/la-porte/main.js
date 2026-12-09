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

  // Frise : la file défile (CSS) et chaque case change de pose au hasard,
  // à son propre rythme. Deux fois la même suite de cases pour une boucle sans à-coup.
  const frieze = document.querySelector('.frieze');
  if (frieze) {
    const POSES = ['a', 'b', 'c'];
    const SLOTS = 12;
    const rand = (min, max) => min + Math.random() * (max - min);
    const shuffle = (arr) => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    };
    const track = document.createElement('div');
    track.className = 'frieze-track';
    const slots = [];
    for (let copy = 0; copy < 2; copy++) {
      for (let s = 0; s < SLOTS; s++) {
        const slot = document.createElement('div');
        slot.className = 'slot';
        const imgs = POSES.map((p) => {
          const img = document.createElement('img');
          img.src = `../../assets/dancer-${p}.png`;
          img.alt = '';
          img.decoding = 'async';
          slot.appendChild(img);
          return img;
        });
        const current = Math.floor(Math.random() * POSES.length);
        imgs[current].classList.add('on');
        slots.push({ imgs, current, bag: [], next: performance.now() + rand(300, 1600) });
        track.appendChild(slot);
      }
    }
    frieze.appendChild(track);

    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    setInterval(() => {
      if (still.matches || document.hidden) return;
      const now = performance.now();
      for (const s of slots) {
        if (now < s.next) continue;
        // Tirage sans remise : les 3 poses passent dans un ordre aléatoire
        // avant qu'une revienne, et jamais deux fois la même d'affilée.
        if (!s.bag.length) {
          s.bag = shuffle(POSES.map((_, i) => i));
          if (s.bag[s.bag.length - 1] === s.current) s.bag.reverse();
        }
        const pick = s.bag.pop();
        s.imgs[s.current].classList.remove('on');
        s.imgs[pick].classList.add('on');
        s.current = pick;
        s.next = now + rand(600, 1500);
      }
    }, 60);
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

  // Barre de progression : nombre d'infos obligatoires remplies.
  const count = document.getElementById('count');
  const fill = document.getElementById('fill');
  const required = [...form.elements].filter((el) => el.required);
  const progress = () => {
    const ok = required.filter((el) => el.value.trim() && el.checkValidity()).length;
    count.textContent = `${ok}/${required.length}`;
    fill.style.width = `${(ok / required.length) * 100}%`;
  };
  form.addEventListener('input', (e) => {
    if (e.target.getAttribute('aria-invalid') === 'true' && e.target.checkValidity()) e.target.removeAttribute('aria-invalid');
    progress();
  });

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
    progress();
    for (const el of form.elements) el.removeAttribute('aria-invalid');
    doneView.hidden = true;
    formView.hidden = false;
    form.elements.prenom.focus();
  });
})();
