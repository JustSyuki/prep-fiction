// Intro v2.6 : typographie cinétique 2D (aucun shader, aucun logo 3D).
// « Prep » monte sous un masque, « Fiction » suit en italique, le point jaune (le « . » de Pf.) éclate,
// le trait et la signature se posent, puis un volet accent balaie l'écran et ouvre l'appli.
export function splash({ word, tagline, calm }) {
  return new Promise(done => {
    const el = document.createElement('div');
    el.id = 'splash';
    el.setAttribute('role', 'presentation');
    const [w1, ...rest] = word.split(' ');
    const w2 = rest.join(' ');
    const tag = [...tagline].map((c, i) => `<span style="--i:${i}">${c === ' ' ? '&nbsp;' : c}</span>`).join('');
    el.innerHTML = `<div class="sp-in">
        <div class="sp-mark" aria-label="${word}">
          <span class="sp-line"><span class="sp-word">${w1}</span></span>
          <span class="sp-line"><span class="sp-word sp-2">${w2}<i class="sp-dot"></i></span></span>
        </div>
        <i class="sp-rule"></i>
        <p class="sp-tag">${tag}</p>
      </div><i class="sp-wipe"></i>`;
    document.body.appendChild(el);
    let finished = false;
    const end = () => {
      if (finished) return;
      finished = true;
      el.classList.add('out');
      document.body.classList.remove('intro');
      setTimeout(() => { el.remove(); done(); }, calm ? 0 : 520);
    };
    const timer = setTimeout(end, calm ? 500 : 2500);
    el.addEventListener('pointerdown', () => { clearTimeout(timer); end(); }, { once: true });
  });
}
