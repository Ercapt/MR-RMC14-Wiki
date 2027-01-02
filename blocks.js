const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let site, presets, pages = {};
const load = async path => {
  const r = await fetch(path, {cache:'no-cache'});
  if (!r.ok) throw new Error('Не знайдено файл ' + path);
  try { return jsyaml.load(await r.text()); }
  catch (e) { throw new Error(path + ': ' + e.message); }
};
async function loadAll() {
  [site, presets] = await Promise.all([load('site.yml'), load('presets.yml')]);
  await Promise.all(site.pages.map(async id => {
    try { pages[id] = await load(`pages/${id}.yml`); }
    catch (e) { pages[id] = {title:id, blocks:[{type:'text', text:esc(e.message)}]}; }
  }));
}
const slug = s => String(s).trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
const wiki = s => String(s).replace(/\[\[([\w-]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g, (_, id, anchor, label) =>
  `<a href="?p=${id}${anchor ? '#' + encodeURIComponent(slug(anchor)) : ''}" class="${pages[id] ? '' : 'missing'}">${esc(label || anchor || pages[id]?.title || id)}</a>`);
marked.use({breaks: true});
const md = s => DOMPurify.sanitize(marked.parse(wiki(String(s ?? '').replaceAll('{pages}', site.pages.length))));

function preset(name) {
  const p = presets[name] || presets.base;
  const up = p.parent ? preset(p.parent) : {defaults:{}};
  const defaults = {...up.defaults};
  for (const k in p.defaults) defaults[k] = {...defaults[k], ...p.defaults[k]};
  return {...up, ...p, defaults};
}

const ALIGN = ['left','center','right'];
const BLOCKS = {
  hero: { label:'Вітальна картка',
    fields:{ image:['line','Шлях до лого'], title:['line','Заголовок'], text:['area','Опис'], note:['area','Плашка знизу'] },
    render: b => `<div class="hero">${b.image ? `<img src="${esc(b.image)}" alt="">` : ''}<h2>${esc(b.title)}</h2>${md(b.text)}${b.note ? `<div class="note">${md(b.note)}</div>` : ''}</div>` },
  header: { label:'Заголовок',
    fields:{ text:['line','Текст'], level:['select','Рівень',[2,3,4]], align:['select','Вирівнювання',ALIGN] },
    render: b => `<h${+b.level||2} class="${esc(b.align)}">${esc(b.text)}</h${+b.level||2}>` },
  table: { label:'Таблиця',
    fields:{ rows:['table','Клітинки (перший рядок: заголовки)'], wide:['bool','Розтягувати по сторінці'] },
    render: b => {
      const row = (r, tag) => `<tr>${r.map(c => `<${tag}>${DOMPurify.sanitize(marked.parseInline(wiki(String(c ?? ''))))}</${tag}>`).join('')}</tr>`;
      const [head = [], ...body] = b.rows || [];
      const fixed = b.wide && b.widths?.length === head.length;
      const cols = fixed ? `<colgroup>${b.widths.map(w => `<col style="width:${+w}%">`).join('')}</colgroup>` : '';
      return `<table class="${b.wide ? 'wide' : ''}${fixed ? ' fixed' : ''}">${cols}<thead>${row(head, 'th')}</thead><tbody>${body.map(r => row(r, 'td')).join('')}</tbody></table>`;
    } },
  infobox: { label:'Картка-довідка',
    fields:{ title:['line','Заголовок картки'], image:['line','Картинка (images/…)'], rows:['table','Рядки: назва і значення'] },
    render: b => {
      const cell = c => DOMPurify.sanitize(marked.parseInline(wiki(String(c ?? ''))));
      return `<aside class="infobox"><div class="infobox-title">${esc(b.title || 'Довідка')}</div>${b.image ? `<img src="${esc(b.image)}" alt="">` : ''}<dl>${(b.rows || []).map(([k, v]) => `<dt>${cell(k)}</dt><dd>${cell(v)}</dd>`).join('')}</dl></aside>`;
    } },
  section: { label:'Лінія розділу',
    fields:{ text:['line','Назва розділу'] },
    render: b => `<h3 class="section" id="${esc(slug(b.text))}">${esc(b.text)}</h3>` },
  text: { label:'Текст',
    fields:{ text:['area','Текст'], size:['select','Розмір',['small','normal','large','huge']], align:['select','Вирівнювання',ALIGN] },
    render: b => `<div class="${esc(b.size)} ${esc(b.align)}">${[].concat(b.text ?? '').map(md).join('')}</div>` },
  image: { label:'Картинка',
    fields:{ src:['line','Шлях (images/…)'], caption:['line','Підпис'], width:['line','Ширина, напр. 300px'], align:['select','Вирівнювання',ALIGN], wrap:['bool','Обтікання текстом (ліворуч або праворуч)'] },
    render: b => b.wrap
      ? `<figure class="wrap ${esc(b.align)}" style="width:${esc(b.width)}"><img src="${esc(b.src)}" alt="${esc(b.caption)}"><figcaption>${esc(b.caption)}</figcaption></figure>`
      : `<figure class="${esc(b.align)}"><img src="${esc(b.src)}" alt="${esc(b.caption)}" style="width:${esc(b.width)}"><figcaption>${esc(b.caption)}</figcaption></figure>` },
  category: { label:'Згортувана категорія',
    fields:{ title:['line','Назва'], open:['bool','Відкрита одразу'], transparent:['bool','Прозоре тло'], size:['select','Розмір назви',['small','normal','large','huge']], links:['list','Сторінки через кому'], from:['line','Або всі з категорії'], half:['bool','Половина ширини (по дві в ряд)'], blocks:['blocks','Вміст'] },
    render: (b, d) => {
      const ids = b.from ? Object.keys(pages).filter(id => pages[id].category === b.from) : b.links || [];
      const sorted = [...ids].sort((a, b) => (pages[a]?.title || a).localeCompare(pages[b]?.title || b, 'uk'));
      const list = ids.length ? '<ul class="links">' + sorted.map(id => `<li>${wiki(`[[${id}]]`)}</li>`).join('') + '</ul>' : '';
      return `<details id="${esc(slug(b.title || ''))}" class="${b.transparent ? 'transparent ' : ''}title-${esc(b.size || 'normal')}" ${b.open ? 'open' : ''}><summary>${esc(b.title)}</summary>${list}${render(b.blocks, d)}</details>`;
    } }
};
const renderOne = (b, d) => BLOCKS[b.type]
  ? BLOCKS[b.type].render({...d[b.type], ...b}, d)
  : `<p>Невідомий тип блоку: ${esc(b.type)}</p>`;
const render = (list, d) => {
  let html = '', halves = '';
  const flush = () => { if (halves) html += `<div class="halves">${halves}</div>`; halves = ''; };
  for (const b of list || []) {
    if (b.type === 'category' && {...d.category, ...b}.half) halves += renderOne(b, d);
    else { flush(); html += renderOne(b, d); }
  }
  flush();
  return html;
};

document.addEventListener('load', e => {
  const img = e.target;
  if (img.tagName !== 'IMG' || img.naturalWidth > 128) return;
  img.style.imageRendering = 'pixelated';
  const box = img.closest('.infobox');
  if (!box) return;
  img.style.width = img.naturalWidth * Math.max(1, Math.floor(Math.min(box.clientWidth, 300) / img.naturalWidth)) + 'px';
  img.style.margin = '0 auto';
}, true);
