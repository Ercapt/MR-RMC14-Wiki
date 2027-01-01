const fs = require('fs'), vm = require('vm'), yaml = require('js-yaml'), {marked} = require('marked');
let errors = 0;
const fail = (file, msg) => { errors++; console.log(`::error file=${file}::${String(msg).replace(/\n/g, '%0A')}`); };
const read = f => { try { return yaml.load(fs.readFileSync(f, 'utf8')); } catch (e) { fail(f, e.message); return null; } };

const site = read('site.yml'), presets = read('presets.yml');
const ids = fs.readdirSync('pages').filter(f => f.endsWith('.yml')).map(f => f.slice(0, -4));
const pages = Object.fromEntries(ids.map(id => [id, read(`pages/${id}.yml`) || {title: id}]));

const ctx = vm.createContext({marked, DOMPurify: {sanitize: s => s}, console, window: {},
  document: {querySelector: () => null, addEventListener() {}}, addEventListener() {},
  MutationObserver: class { observe() {} }, IntersectionObserver: class { observe() {} }});
ctx.window = ctx;
ctx.data = {site, presets, pages};
for (const f of ['blocks.js', 'rsi.js']) vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, {filename: f});
vm.runInContext('site = data.site; presets = data.presets; pages = data.pages', ctx);
const run = code => vm.runInContext(code, ctx);

const html = {};
const types = (file, list) => {
  for (const b of list || []) {
    if (!run('Object.keys(BLOCKS)').includes(b?.type)) fail(file, `Невідомий тип блоку: ${b?.type}`);
    if (b?.blocks) types(file, b.blocks);
  }
};
if (site && presets) for (const [id, page] of Object.entries(pages)) {
  const file = `pages/${id}.yml`;
  if (page === null || !page.blocks && page.title === id) continue;
  if (!page.title || !Array.isArray(page.blocks)) { fail(file, 'Потрібні title та список blocks'); continue; }
  try {
    types(file, page.blocks);
    ctx.page = page;
    html[id] = run('render(page.blocks, preset(page.preset).defaults)');
  } catch (e) { fail(file, 'Сторінка не відображається: ' + e.message); }
}

const check = (file, out) => {
  for (const [, id, hash] of out.matchAll(/href="\?p=([\w-]+)(?:#([^"]*))?"/g)) {
    if (!(id in pages)) fail(file, `Посилання на неіснуючу сторінку: ${id}`);
    else if (hash && html[id] && !html[id].includes(`id="${decodeURIComponent(hash)}"`))
      fail(file, `На сторінці ${id} немає розділу «${decodeURIComponent(hash)}»`);
  }
  for (const [, src] of out.matchAll(/(?:<img[^>]*?\ssrc|data-src)="([^"]+)"/g))
    if (!/^(https?:|data:)/.test(src) && !fs.existsSync(decodeURI(src))) fail(file, `Немає файлу: ${src}`);
};
for (const [id, out] of Object.entries(html)) check(`pages/${id}.yml`, out);
if (site && html) { ctx.menu = JSON.stringify(site, null, 1); check('site.yml', run('wiki(menu)').replace(/\\"/g, '"')); }

console.log(errors ? `Знайдено помилок: ${errors}` : `Перевірено сторінок: ${ids.length}, помилок немає`);
process.exit(errors ? 1 : 0);
