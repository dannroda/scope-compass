import './isolate.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDocs, parseSections, resolveRef, searchDocs, sectionMarkdown, slugify } from '../src/docs.js';
import { run } from '../src/cli.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// Un proyecto real de afuera con gdd.md y compass/ (SCOMPASS_TEST_PROJECT); sin la variable, esos tests se saltean.
const REAL = process.env.SCOMPASS_TEST_PROJECT;
const hasReal = (p) => !!REAL && existsSync(join(REAL, p));

const MD = `# Juego
<!-- id: juego -->

Intro.

## Combate
<!-- id: combate -->

### Ventanas de ataque: \`AttackData\`
<!-- id: ventanas-ataque -->

Texto.

\`\`\`gdscript
# esto no es un título
func _ready():
    pass
\`\`\`

### Sin id, con tildés
Más.

## Cámara
<!-- id: camara -->
Fin.
`;

test('secciones: niveles, fin en el próximo título igual o superior, código ignorado', () => {
  const { sections, warnings } = parseSections(MD);
  assert.deepEqual(warnings, []);
  assert.deepEqual(sections.map((s) => [s.id, s.level, s.explicit]), [
    ['juego', 1, true], ['combate', 2, true], ['ventanas-ataque', 3, true], ['sin-id-con-tildes', 3, false], ['camara', 2, true]
  ]);
  const byId = Object.fromEntries(sections.map((s) => [s.id, s]));
  const lines = MD.split('\n');
  assert.equal(lines[byId.combate.end], '## Cámara', 'combate llega hasta Cámara (incluye sus subsecciones)');
  assert.equal(lines[byId['ventanas-ataque'].end], '### Sin id, con tildés');
  assert.equal(byId.juego.end, lines.length, 'el título de nivel 1 llega al final');
});

test('slug: sin tildes, sin código ni puntuación', () => {
  assert.equal(slugify('Ventanas de ataque: `AttackData` + `AttackRunner`'), 'ventanas-de-ataque-attackdata-attackrunner');
  assert.equal(slugify('D15 · Linux primero'), 'd15-linux-primero');
  assert.equal(slugify('4.3 Mapa de input'), '43-mapa-de-input');
});

test('ids repetidos: aviso si son explícitos; los slugs se desambiguan', () => {
  const { sections, warnings } = parseSections('## A\n<!-- id: x -->\n## B\n<!-- id: x -->\n## Igual\n## Igual\n');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].message, /id repetido: x/);
  assert.deepEqual(sections.slice(2).map((s) => s.id), ['igual', 'igual-2']);
});

test('resolver referencias por alias o por ruta; sectionMarkdown devuelve la sección entera', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'scompass-docs-'));
  try {
    await writeFile(join(dir, 'gdd.md'), MD);
    await mkdir(join(dir, 'docs', 'notas'), { recursive: true });
    await writeFile(join(dir, 'docs', 'notas', 'arte.md'), '# Arte\n<!-- id: arte -->\n');
    await writeFile(join(dir, 'docs', 'audio.md'), '# Audio\n');
    await writeFile(join(dir, 'docs', 'tareas.md'), '# Export\n');
    await writeFile(join(dir, 'docs', 'enemigos.md'), '# Enemigos\n');
    await mkdir(join(dir, 'docs', 'node_modules'), { recursive: true });
    await writeFile(join(dir, 'docs', 'node_modules', 'x.md'), '# x\n');
    const docs = await loadDocs(dir, { export_md: 'docs/tareas.md', docs: [{ alias: 'gdd', path: 'gdd.md' }, { alias: 'docs', path: 'docs/**/*.md' }, { alias: 'falta', path: 'no.md' }, { alias: 'enemigos', path: 'docs/enemigos.md' }] });
    // El patrón no toma el export ni los declarados aparte (enemigos); el alias lleva la ruta desde docs/ (D33).
    assert.deepEqual(docs.map((d) => [d.alias, d.path]), [['gdd', 'gdd.md'], ['docs/audio', 'docs/audio.md'], ['docs/notas/arte', 'docs/notas/arte.md'], ['falta', 'no.md'], ['enemigos', 'docs/enemigos.md']]);
    assert.equal(docs[3].warnings[0].code, 'missing_doc');
    const a = resolveRef(docs, 'gdd#ventanas-ataque');
    const b = resolveRef(docs, { doc: 'gdd.md', section: 'ventanas-ataque' });
    assert.equal(a.section, b.section);
    assert.match(sectionMarkdown(a.doc, a.section), /^### Ventanas de ataque[\s\S]*func _ready\(\):\n {4}pass\n```\n$/);
    assert.equal(resolveRef(docs, 'gdd#nada').section, null);
    assert.equal(resolveRef(docs, 'otro#x').doc, null);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 10 });
  }
});

// El tablero de este repo vive en la carpeta de tableros del usuario (m32-10): en un clon limpio o en CI no está.
test('las refs de las tareas de este repo resuelven contra sus documentos', { skip: !existsSync(join(REPO, 'compass', 'config.json')) && 'sin el tablero de este repo (compass/)' }, async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const config = JSON.parse(await readFile(join(REPO, 'compass', 'config.json'), 'utf8'));
  const docs = await loadDocs(REPO, config);
  const broken = [];
  for (const f of await readdir(join(REPO, 'compass', 'tasks'))) {
    const t = JSON.parse(await readFile(join(REPO, 'compass', 'tasks', f), 'utf8'));
    for (const r of t.refs ?? []) if (!resolveRef(docs, r).section) broken.push(`${f}: ${r.doc}#${r.section}`);
  }
  assert.deepEqual(broken, []);
});

test('doc list y doc show --raw con el GDD de un proyecto real', { skip: !hasReal('gdd.md') && 'sin SCOMPASS_TEST_PROJECT' }, async () => {
  let out = '';
  const io = { out: { write: (s) => { out += s; } }, err: { write() {} }, cwd: REPO };
  assert.equal(await run(['--dir', REAL, '--direct', 'doc', 'list', '--json'], io), 0);
  const gdd = JSON.parse(out).docs.find((d) => d.alias === 'gdd');
  assert.ok(gdd.sections.length >= 28);
  // Una sección con id cualquiera: el GDD real cambia.
  const sec = gdd.sections.find((x) => x.explicit);
  out = '';
  assert.equal(await run(['--dir', REAL, '--direct', 'doc', 'show', `gdd#${sec.id}`, '--raw'], io), 0);
  assert.match(out, new RegExp(`^#{${sec.level}} `));
  assert.ok(out.includes(`<!-- id: ${sec.id} -->`));
  assert.equal(await run(['--dir', REAL, '--direct', 'doc', 'show', 'gdd#no-existe'], io), 1);
});

// --- 6.2: refs check, ref add/rm, stamp-ids ---
import { cp, readFile } from 'node:fs/promises';
import { canonical } from '../src/store/canonical.js';
import { checkRefs, stampIds } from '../src/docs.js';

const FIXTURE = join(REPO, 'hub', 'test', 'fixtures', 'compass');

async function projectWithGdd() {
  const dir = await mkdtemp(join(tmpdir(), 'scompass-refs-'));
  await cp(FIXTURE, join(dir, 'compass'), { recursive: true });
  await writeFile(join(dir, 'gdd.md'), MD);
  const cfg = join(dir, 'compass', 'config.json');
  await writeFile(cfg, canonical({ ...JSON.parse(await readFile(cfg, 'utf8')), port: 1, docs: [{ alias: 'gdd', path: 'gdd.md' }] }));
  // Sin las refs del fixture (apuntan a docs/spec.md, que acá no está).
  const { readdir } = await import('node:fs/promises');
  for (const f of await readdir(join(dir, 'compass', 'tasks'))) {
    const p = join(dir, 'compass', 'tasks', f);
    await writeFile(p, canonical({ ...JSON.parse(await readFile(p, 'utf8')), refs: [] }));
  }
  return dir;
}
const cliIn = (dir) => async (...argv) => {
  let out = '', err = '';
  const code = await run(argv, { cwd: dir, out: { write: (s) => { out += s; } }, err: { write: (s) => { err += s; } } });
  return { code, out, err };
};

test('checkRefs: rotas, frágiles y enlaces en línea (los de dentro de `código` no cuentan)', async () => {
  const docs = await loadDocs('/', { docs: [] });
  docs.push({ alias: 'gdd', path: 'gdd.md', ...parseSections(MD) });
  const problems = checkRefs(docs, [{
    id: 't1', refs: [{ doc: 'gdd.md', section: 'combate' }, { doc: 'gdd.md', section: 'borrada' }, { doc: 'otro.md', section: 'x' }],
    description: 'según [[gdd#borrada]]', notes: 'ver [[gdd#sin-id-con-tildes]] y `[[gdd#ejemplo]]`', test: '[[gdd#camara]]',
    checklist: [{ text: 'paso [[gdd#nada]]', done: false }]
  }]);
  assert.deepEqual(problems.map((p) => [p.ref, p.where, p.problem]), [
    ['gdd.md#borrada', 'refs', 'missing_section'], ['otro.md#x', 'refs', 'missing_doc'], ['gdd#borrada', 'description', 'missing_section'],
    ['gdd#sin-id-con-tildes', 'notes', 'fragile'], ['gdd#nada', 'paso 1', 'missing_section']
  ]);
});

test('ref add/rm y refs check: renombrar el título no rompe; borrar el id sí', async () => {
  const dir = await projectWithGdd();
  const cli = cliIn(dir);
  try {
    assert.equal((await cli('ref', 'add', 'm1-07', 'gdd#ventanas-ataque')).code, 0);
    assert.deepEqual(JSON.parse(await readFile(join(dir, 'compass', 'tasks', 'm1-07.json'), 'utf8')).refs, [{ doc: 'gdd.md', section: 'ventanas-ataque' }]);
    assert.match((await cli('ref', 'add', 'm1-07', 'gdd#ventanas-ataque')).out, /ya referencia/);
    assert.equal((await cli('ref', 'add', 'm1-07', 'gdd#nada')).code, 1);
    assert.equal((await cli('refs', 'check')).code, 0);

    await writeFile(join(dir, 'gdd.md'), MD.replace('### Ventanas de ataque: `AttackData`', '### 7.2 Golpes con ventanas'));
    assert.equal((await cli('refs', 'check')).code, 0, 'renombrar y renumerar no rompe');

    await writeFile(join(dir, 'gdd.md'), MD.replace('<!-- id: ventanas-ataque -->\n', ''));
    const r = await cli('refs', 'check', '--json');
    assert.equal(r.code, 1);
    assert.deepEqual(JSON.parse(r.out).broken.map((b) => [b.task, b.ref]), [['m1-07', 'gdd.md#ventanas-ataque']]);

    assert.equal((await cli('ref', 'rm', 'm1-07', 'gdd#ventanas-ataque')).code, 0);
    assert.equal((await cli('refs', 'check')).code, 0);
    assert.equal((await cli('ref', 'rm', 'm1-07', 'gdd#ventanas-ataque')).code, 1);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 10 });
  }
});

test('referencias al documento entero: ref sin sección y [[alias]]; solo se rompen si falta el documento', async () => {
  const docs = await loadDocs('/', { docs: [] });
  docs.push({ alias: 'gdd', path: 'gdd.md', ...parseSections(MD) });
  const r = resolveRef(docs, 'gdd');
  assert.equal(r.doc.path, 'gdd.md');
  assert.equal(r.whole, true);
  assert.equal(r.section, null);
  assert.equal(resolveRef(docs, { doc: 'gdd.md' }).whole, true);
  const problems = checkRefs(docs, [{ id: 't1', refs: [{ doc: 'gdd.md' }, { doc: 'otro.md' }], notes: 'todo el [[gdd]], no [[otro]] ni `[[nada]]`' }]);
  assert.deepEqual(problems.map((p) => [p.ref, p.where, p.problem]), [['otro.md', 'refs', 'missing_doc'], ['otro', 'notes', 'missing_doc']]);

  const dir = await projectWithGdd();
  const cli = cliIn(dir);
  const refs = async () => JSON.parse(await readFile(join(dir, 'compass', 'tasks', 'm1-07.json'), 'utf8')).refs;
  try {
    assert.equal((await cli('ref', 'add', 'm1-07', 'gdd')).code, 0);
    assert.equal((await cli('ref', 'add', 'm1-07', 'gdd#combate')).code, 0);
    assert.deepEqual(await refs(), [{ doc: 'gdd.md' }, { doc: 'gdd.md', section: 'combate' }]);
    assert.match((await cli('show', 'm1-07')).out, /^Referencias: gdd\.md, gdd\.md#combate$/m, 'show: el documento entero sin #undefined');
    assert.match((await cli('ref', 'add', 'm1-07', 'gdd.md')).out, /ya referencia/);
    assert.equal((await cli('refs', 'check')).code, 0);
    const show = await cli('doc', 'show', 'gdd', '--raw');
    assert.equal(show.out, MD.replace(/\s+$/, '') + '\n', 'doc show sin #id: el documento entero');
    assert.equal((await cli('ref', 'rm', 'm1-07', 'gdd')).code, 0);
    assert.deepEqual(await refs(), [{ doc: 'gdd.md', section: 'combate' }], 'quitar la del documento deja la de la sección');
    assert.equal((await cli('ref', 'add', 'm1-07', 'gdd')).code, 0);
    await rm(join(dir, 'gdd.md'));
    const c = await cli('refs', 'check', '--json');
    assert.equal(c.code, 1);
    assert.deepEqual(JSON.parse(c.out).broken.map((b) => [b.ref, b.problem]), [['gdd.md#combate', 'missing_doc'], ['gdd.md', 'missing_doc']]);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 10 });
  }
});

test('12.2: doc add y doc rm cambian config.json › docs; un patrón toma los archivos creados después', async () => {
  const dir = await projectWithGdd();
  const cli = cliIn(dir);
  const cfgDocs = async () => JSON.parse(await readFile(join(dir, 'compass', 'config.json'), 'utf8')).docs;
  try {
    await mkdir(join(dir, 'docs', 'arte'), { recursive: true });
    await writeFile(join(dir, 'docs', 'enemigos.md'), '# Enemigos\n<!-- id: enemigos -->\n\n## Slime\n<!-- id: slime -->\n');
    let r = await cli('doc', 'add', 'enemigos', 'docs/enemigos.md');
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /Agregado enemigos: docs\/enemigos\.md/);
    assert.match((await cli('doc', 'list')).out, /^enemigos +docs\/enemigos\.md {2}2 secciones$/m);
    assert.equal((await cli('ref', 'add', 'm1-07', 'enemigos#slime')).code, 0);

    // Errores: alias inválido o repetido, fuera del proyecto, archivo que no existe, el export.
    assert.match((await cli('doc', 'add', 'Mal', 'docs/enemigos.md')).err, /alias inválido/);
    assert.match((await cli('doc', 'add', 'enemigos', 'gdd.md')).err, /ya hay un documento "enemigos"/);
    assert.match((await cli('doc', 'add', 'otro', 'docs/enemigos.md')).err, /ya está declarado como "enemigos"/);
    assert.match((await cli('doc', 'add', 'afuera', '../x.md')).err, /dentro del proyecto/);
    assert.match((await cli('doc', 'add', 'nada', 'docs/nada.md')).err, /no existe el archivo docs\/nada\.md/);
    assert.match((await cli('doc', 'add', 'tareas', 'docs/tareas.md')).err, /export markdown/);

    // Un patrón: lo que está declarado aparte (enemigos) no se repite, y toma los archivos nuevos al leer.
    r = await cli('--json', 'doc', 'add', 'docs', 'docs/**/*.md');
    assert.deepEqual(JSON.parse(r.out), { added: { alias: 'docs', path: 'docs/**/*.md' } });
    await writeFile(join(dir, 'docs', 'arte', 'paleta.md'), '# Paleta\n');
    const list = JSON.parse((await cli('doc', 'list', '--json')).out).docs.map((d) => [d.alias, d.path]);
    assert.deepEqual(list, [['gdd', 'gdd.md'], ['enemigos', 'docs/enemigos.md'], ['docs/arte/paleta', 'docs/arte/paleta.md']]);
    // Desde una subcarpeta, la ruta es relativa a donde se está.
    assert.equal((await run(['doc', 'add', 'paleta', 'paleta.md'], { cwd: join(dir, 'docs', 'arte'), out: { write() {} }, err: { write() {} } })), 0);
    assert.deepEqual((await cfgDocs()).at(-1), { alias: 'paleta', path: 'docs/arte/paleta.md' });

    assert.match((await cli('doc', 'rm', 'docs/arte/paleta')).err, /sale del patrón docs\/\*\*\/\*\.md/);
    assert.equal((await cli('doc', 'rm', 'docs')).code, 0);
    assert.equal((await cli('doc', 'rm', 'paleta')).code, 0);
    r = await cli('doc', 'rm', 'enemigos');
    assert.match(r.out, /Quitado enemigos/);
    assert.ok(existsSync(join(dir, 'docs', 'enemigos.md')), 'el archivo no se toca');
    assert.deepEqual(await cfgDocs(), [{ alias: 'gdd', path: 'gdd.md' }]);
    assert.equal((await cli('refs', 'check')).code, 1, 'la ref a enemigos queda rota');
    assert.equal((await cli('doc', 'rm', 'enemigos')).code, 1);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 10 });
  }
});

test('12.4: doc search encuentra la sección de enemigos.md con su fragmento, sin tildes ni mayúsculas', async () => {
  const dir = await projectWithGdd();
  const cli = cliIn(dir);
  try {
    await writeFile(join(dir, 'enemigos.md'), '# Enemigos\n<!-- id: enemigos -->\n\n## Slime\n<!-- id: slime -->\n\nEl slime se divide al recibir un golpe crítico.\n');
    assert.equal((await cli('doc', 'add', 'enemigos', 'enemigos.md')).code, 0);
    let r = await cli('doc', 'search', 'slime');
    assert.equal(r.code, 0);
    assert.equal(r.out, 'enemigos#slime  enemigos.md:4  ## Slime\nenemigos#slime  enemigos.md:7  El slime se divide al recibir un golpe crítico.\n2 coincidencias.\n');
    // Todas las palabras, en cualquier orden; "CRITICO" encuentra "crítico". Los comentarios de id no cuentan.
    const j = JSON.parse((await cli('doc', 'search', 'CRITICO', 'slime', '--json')).out);
    assert.deepEqual(j.results.map((x) => [x.alias, x.section, x.title, x.line]), [['enemigos', 'slime', 'Slime', 7]]);
    assert.deepEqual(JSON.parse((await cli('doc', 'search', 'id:', '--json')).out).results, []);
    assert.match((await cli('doc', 'search', 'nada parecido')).out, /Ninguna coincidencia/);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 10 });
  }
});

test('searchDocs: el fragmento recorta las líneas largas y corta en limit', () => {
  const long = 'x'.repeat(100) + ' palabra ' + 'y'.repeat(300);
  const doc = { alias: 'a', path: 'a.md', ...parseSections('intro palabra\n# T\n' + long + '\npalabra\n') };
  const r = searchDocs([doc], 'palabra');
  assert.deepEqual(r.results.map((x) => [x.section, x.line]), [[null, 1], ['t', 3], ['t', 4]]);
  assert.match(r.results[1].snippet, /^…x+ palabra y+…$/);
  assert.ok(r.results[1].snippet.length < 200);
  assert.deepEqual(searchDocs([doc], 'palabra', { limit: 2 }).more, true);
  assert.deepEqual(searchDocs([doc], '  ').results, []);
});

test('stamp-ids estampa el slug actual (las refs frágiles siguen resolviendo) y no toca lo demás', async () => {
  const { text, stamped } = stampIds(MD);
  assert.deepEqual(stamped, ['sin-id-con-tildes']);
  assert.equal(text, MD.replace('### Sin id, con tildés\n', '### Sin id, con tildés\n<!-- id: sin-id-con-tildes -->\n'));
  assert.deepEqual(stampIds(text).stamped, []);
  const dir = await projectWithGdd();
  try {
    const cli = cliIn(dir);
    assert.match((await cli('doc', 'stamp-ids', 'gdd', '--dry-run')).out, /Se estamparían 1/);
    assert.equal(await readFile(join(dir, 'gdd.md'), 'utf8'), MD);
    assert.equal((await cli('doc', 'stamp-ids', 'gdd')).code, 0);
    assert.equal(await readFile(join(dir, 'gdd.md'), 'utf8'), text);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 10 });
  }
});

// El tablero de este repo vive en el repo de tableros (§36): sin compass/ acá, la CLI sale con 1 (sin tablero) y no hay
// nada que chequear.
const repoBoard = existsSync(join(REPO, 'compass', 'config.json'));
test('refs check en los proyectos reales: este repo sin rotas; el de afuera, que el chequeo corra', { skip: !repoBoard && !hasReal('compass') && 'sin compass/ en el repo ni SCOMPASS_TEST_PROJECT' }, async () => {
  const quiet = { out: { write() {} }, err: { write() {} } };
  if (repoBoard) assert.equal(await run(['--dir', REPO, '--direct', 'refs', 'check'], quiet), 0);
  // En el proyecto de afuera una referencia rota es un dato que otra sesión está editando, no un error del código.
  if (hasReal('compass')) assert.ok([0, 1].includes(await run(['--dir', REAL, '--direct', 'refs', 'check'], quiet)));
});

// --- 6.8: citas "§N.N" → propuestas de refs ---
import { suggestRefs } from '../src/docs.js';

test('refs suggest: "gdd.md §4.3" y "gdd §4" proponen la sección por número; nunca aplica', async () => {
  const text = '# GDD\n## 4. Cámara y control\n### 4.3 Mapa de input\n<!-- id: input -->\n### 4.30 Otra\n## 11. Arquitectura\n';
  const docs = [{ alias: 'gdd', path: 'gdd.md', ...parseSections(text) }];
  const tasks = [
    { id: 'a', code: '0.1', notes: 'Ver `gdd.md` §4.3. Y también gdd §4.', refs: [] },
    { id: 'b', notes: 'ya: `gdd.md` §4.3', refs: [{ doc: 'gdd.md', section: 'input' }] },
    { id: 'c', test: 'nada: gdd.md §99 y otro.md §4', checklist: [{ text: 'paso gdd §11', done: false }] }
  ];
  const s = suggestRefs(docs, tasks);
  assert.deepEqual(s.map((x) => [x.task, x.where, x.ref, x.already]), [
    ['a', 'notes', 'gdd#input', false], ['a', 'notes', 'gdd#4-camara-y-control', false],
    ['b', 'notes', 'gdd#input', true], ['c', 'paso 1', 'gdd#11-arquitectura', false]
  ]);
  assert.deepEqual(tasks[0].refs, [], 'no aplica nada');
});

test('refs suggest: también "en el GDD (§4.3)"', () => {
  const docs = [{ alias: 'gdd', path: 'gdd.md', ...parseSections('# GDD\n### 4.3 Mapa de input\n<!-- id: input -->\n') }];
  const s = suggestRefs(docs, [{ id: 'a', notes: 'La tabla completa está en el GDD (§4.3).', refs: [] }]);
  assert.deepEqual(s.map((x) => x.ref), ['gdd#input']);
});

// Los datos del proyecto real cambian (hay otra sesión trabajándolos): solo se comprueba que toda propuesta
// apunte a una sección que existe.
test('refs suggest con un proyecto real: toda propuesta apunta a una sección existente', { skip: !hasReal('gdd.md') && 'sin SCOMPASS_TEST_PROJECT' }, async () => {
  let out = '';
  assert.equal(await run(['--dir', REAL, '--direct', 'refs', 'suggest', '--json'], { out: { write: (s) => { out += s; } }, err: { write() {} } }), 0);
  const config = JSON.parse(await (await import('node:fs/promises')).readFile(join(REAL, 'compass', 'config.json'), 'utf8'));
  const docs = await loadDocs(REAL, config);
  for (const x of JSON.parse(out).suggestions) assert.ok(resolveRef(docs, x.ref).section, x.ref);
});

// --- Archivos de la tarea (15.1) ---
import { execFileSync } from 'node:child_process';

test('file add/rm: solo archivos del repo (res:// incluido); show, export y refs check con uno que se movió', async () => {
  const dir = await projectWithGdd();
  const cli = cliIn(dir);
  const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { stdio: 'ignore' });
  const files = async () => JSON.parse(await readFile(join(dir, 'compass', 'tasks', 'm1-07.json'), 'utf8')).files;
  try {
    await mkdir(join(dir, 'player'));
    await writeFile(join(dir, 'player', 'player.gd'), 'extends Node\n');
    await writeFile(join(dir, '.gitignore'), 'secreto.txt\n');
    await writeFile(join(dir, 'secreto.txt'), 'clave\n');
    git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'base');
    assert.equal((await cli('file', 'add', 'm1-07', 'res://player/player.gd')).code, 0);
    assert.equal((await cli('file', 'add', 'm1-07', './gdd.md')).code, 0);
    assert.deepEqual(await files(), ['player/player.gd', 'gdd.md']);
    assert.match((await cli('file', 'add', 'm1-07', 'player/player.gd')).out, /ya cita/);
    for (const bad of ['secreto.txt', 'player', '../gdd.md', '/etc/passwd', 'nada.gd']) assert.equal((await cli('file', 'add', 'm1-07', bad)).code, 1, bad);
    assert.match((await cli('show', 'm1-07')).out, /^Archivos: player\/player\.gd, gdd\.md$/m);
    assert.match(await readFile(join(dir, 'docs', 'tareas.md'), 'utf8'), /^\*\*Archivos:\*\* `player\/player\.gd`, `gdd\.md`$/m);
    assert.equal((await cli('refs', 'check')).code, 0);

    git('mv', 'player/player.gd', 'player/jugador.gd'); git('commit', '-qm', 'renombrar');
    const r = await cli('refs', 'check', '--json');
    assert.equal(r.code, 1);
    assert.deepEqual(JSON.parse(r.out).broken.map((b) => [b.task, b.ref, b.problem]), [['m1-07', 'player/player.gd', 'missing_file']]);
    assert.equal((await cli('file', 'rm', 'm1-07', 'player/player.gd')).code, 0);
    assert.equal((await cli('file', 'rm', 'm1-07', 'gdd.md')).code, 0);
    assert.equal(await files(), undefined, 'sin archivos, el campo se va');
    assert.equal((await cli('file', 'rm', 'm1-07', 'gdd.md')).code, 1);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 10 });
  }
});
