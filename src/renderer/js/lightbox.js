// Visor de imágenes a pantalla completa, con zoom desde la miniatura.
import { h, animate, motionOK } from './ui.js';
import { icon } from './icons.js';

export function openLightbox(urls, index = 0, originImg = null) {
  let i = index;
  const lb = h(`<div class="lightbox" role="dialog" aria-label="Imagen">
    <img alt="">
    ${urls.length > 1 ? `<button class="lb-nav lb-prev" title="Anterior">${icon('chevL', 22)}</button><button class="lb-nav lb-next" title="Siguiente">${icon('chevR', 22)}</button><span class="lb-count"></span>` : ''}
  </div>`);
  const img = lb.querySelector('img');
  const show = (dir = 0) => {
    img.src = urls[i];
    const c = lb.querySelector('.lb-count');
    if (c) c.textContent = `${i + 1} / ${urls.length}`;
    if (dir && motionOK()) animate(img, [{ opacity: 0, transform: `translateX(${dir * 40}px)` }, { opacity: 1, transform: 'none' }], { duration: 280, fill: 'none' });
  };
  show();
  document.body.append(lb);
  if (originImg && motionOK()) {
    img.addEventListener('load', () => {
      const a = originImg.getBoundingClientRect();
      const b = img.getBoundingClientRect();
      if (!b.width) return;
      animate(img, [
        { transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width}, ${a.height / b.height})`, borderRadius: '10px' },
        { transform: 'none' },
      ], { duration: 420, easing: 'cubic-bezier(.2,.95,.25,1)', fill: 'none' });
    }, { once: true });
  }
  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    lb.style.animation = 'fade-out .18s both';
    setTimeout(() => lb.remove(), motionOK() ? 180 : 0);
  };
  const step = (d) => {
    i = (i + d + urls.length) % urls.length;
    show(d);
  };
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'ArrowRight' && urls.length > 1) step(1);
    if (e.key === 'ArrowLeft' && urls.length > 1) step(-1);
  }
  document.addEventListener('keydown', onKey, true);
  lb.addEventListener('click', (e) => {
    if (e.target.closest('.lb-prev')) return step(-1);
    if (e.target.closest('.lb-next')) return step(1);
    close();
  });
}
