(() => {
  const cache = {};
  const file = url => fetch(url).then(r => { if (!r.ok) throw new Error('Не знайдено ' + url); return r; });

  const clean = src => String(src || '').trim().replace(/\/+$/, '');
  window.rsiMeta = src => cache[clean(src)] ||= file(clean(src) + '/meta.json').then(r => r.json())
    .catch(e => { delete cache[clean(src)]; throw e; });

  BLOCKS.rsi = { label: 'Анімація (RSI)',
    fields: { src:['line','Тека .rsi'], state:['state','Стан'],
      dir:['select','Напрямок (0 південь, 1 північ, 2 схід, 3 захід)',[0,1,2,3]],
      scale:['line','Масштаб, напр. 4'], align:['select','Вирівнювання',ALIGN] },
    render: b => `<figure class="${esc(b.align)}"><canvas data-src="${esc(b.src)}" data-state="${esc(b.state)}" data-dir="${esc(b.dir || 0)}" data-scale="${esc(b.scale || 4)}"></canvas></figure>` };

  BLOCKS.sprite = { label: 'Анімоване зображення',
    fields: { src:['line','PNG з кадрами (images/…)'], w:['line','Ширина кадру, px (32)'], h:['line','Висота кадру, px (як ширина)'],
      delay:['line','Секунд на кадр (0.1)'], frames:['line','Кількість кадрів (порожньо = всі)'],
      scale:['line','Масштаб, напр. 4'], align:['select','Вирівнювання',ALIGN] },
    render: b => `<figure class="${esc(b.align)}"><canvas data-src="${esc(b.src)}" data-w="${esc(b.w || 32)}" data-h="${esc(b.h || b.w || 32)}" data-delay="${esc(b.delay || 0.1)}" data-frames="${esc(b.frames || '')}" data-scale="${esc(b.scale || 4)}"></canvas></figure>` };

  async function source(data) {
    let { src, state, dir } = data;
    if (state === undefined) {
      const img = await picture(src);
      const w = +data.w, h = +data.h;
      const max = Math.floor(img.width / w) * Math.floor(img.height / h);
      if (!(max >= 1)) throw new Error('Кадр більший за зображення або розмір не є числом');
      const count = Math.min(Math.floor(+data.frames) || max, max);
      return { img, w, h, first: 0, times: Array(count).fill(Math.max(+data.delay || 0.1, 0.02)) };
    }
    src = clean(src);
    const meta = await rsiMeta(src);
    state ||= meta.states[0]?.name;
    const st = meta.states.find(s => s.name === state);
    if (!st) throw new Error('Немає стану ' + state);
    const img = await picture(`${src}/${state}.png`);

    const { x: w, y: h } = meta.size;
    const dirs = st.directions || 1;
    const delays = st.delays || Array(dirs).fill([1]);
    const d = Math.min(+dir, dirs - 1);
    const first = delays.slice(0, d).reduce((n, list) => n + list.length, 0);
    const times = delays[d];
    return { img, w, h, first, times, credit: [meta.license, meta.copyright].filter(Boolean).join(' · ') };
  }

  async function picture(url) {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('Не вдалося відкрити ' + url); });
    return img;
  }

  async function play(cv) {
    const { img, w, h, first, times, credit } = await source(cv.dataset);
    if (credit) cv.title = credit;
    const { scale } = cv.dataset;
    const total = times.reduce((a, c) => a + c, 0);
    const cols = img.width / w;

    cv.width = w; cv.height = h;
    cv.style.width = w * (+scale || 4) + 'px';
    cv.style.imageRendering = 'pixelated';
    const ctx = cv.getContext('2d');
    let shown = -1;
    const tick = now => {
      if (!cv.isConnected) return;
      let t = (now / 1000) % total, i = 0;
      while (i < times.length - 1 && t >= times[i]) t -= times[i++];
      if (i !== shown) {
        const n = first + (shown = i);
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, (n % cols) * w, Math.floor(n / cols) * h, w, h, 0, 0, w, h);
      }
      if (times.length > 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  const scan = () => document.querySelectorAll('canvas[data-src]:not([data-on])').forEach(cv => {
    cv.dataset.on = 1;
    play(cv).catch(e => cv.replaceWith(e.message));
  });
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
})();
