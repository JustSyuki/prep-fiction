// Met à jour le DOM au lieu de le remplacer : les éléments restent en place, donc les transitions CSS jouent
// (interrupteurs, onglets, pastilles...). data-key différent = élément remplacé = animation d'entrée rejouée.
export function morph(el, html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  kids(el, t.content);
}

function kids(a, b) {
  const an = [...a.childNodes], bn = [...b.childNodes];
  bn.forEach((n, i) => {
    const o = an[i];
    if (!o) a.appendChild(n);
    else if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName || (o.nodeType === 1 && o.getAttribute('data-key') !== n.getAttribute('data-key'))) a.replaceChild(n, o);
    else if (o.nodeType !== 1) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; }
    else patch(o, n);
  });
  for (let i = an.length - 1; i >= bn.length; i--) a.removeChild(an[i]);
}

function patch(o, n) {
  const focused = o === document.activeElement;
  for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
  for (const { name, value } of [...n.attributes]) {
    if (focused && name === 'value') continue;
    if (o.getAttribute(name) !== value) o.setAttribute(name, value);
  }
  if ((o.tagName === 'INPUT' || o.tagName === 'TEXTAREA') && !focused && o.value !== (n.getAttribute('value') ?? '')) o.value = n.getAttribute('value') ?? '';
  if (o.tagName !== 'CANVAS') kids(o, n);
}
