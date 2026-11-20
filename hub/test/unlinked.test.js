// Tableros sin proyecto (m32-17, m32-18): un tablero de la carpeta de tableros que ningún proyecto enlaza aparece en
// el Inicio, se abre y se usa desde la CLI y el hub, desde su raíz interna; un proyecto se le asocia desde la UI.
import './isolate.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findProject, run } from '../src/cli.js';
import { boardOfUnlinked, boardsDir, isUnlinkedRoot, unlinkedDir } from '../src/board.js';
import { loadProjects, projectsStatus } from '../src/projects.js';
import { loadValidators } from '../src/schema.js';
import { createJsonFilesStore } from '../src/store/json-files.js';
import { createServer } from '../src/server.js';
import { createHomeServer } from '../src/home.js';

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'compass');
const V = loadValidators();
const real = (p) => realpathSync.native(p);

// Un tablero suelto en la carpeta de tableros, sin proyecto que lo enlace.
async function looseBoard(name) {
  const dir = join(boardsDir(), name);
  await mkdir(boardsDir(), { recursive: true });
  await cp(FIXTURE, dir, { recursive: true });
  return real(dir);
}

const cli = async (cwd, ...argv) => {
  let out = '', err = '';
  const code = await run(['--direct', ...argv], { cwd, out: { write: (s) => { out += s; } }, err: { write: (s) => { err += s; } } });
  return { code, out, err };
};

test('CLI: un tablero sin proyecto se usa desde su carpeta, con --dir y con --board; sin tablero, error con la lista', async () => {
  const board = await looseBoard('suelto-cli');
  const elsewhere = await mkdtemp(join(tmpdir(), 'scompass-nada-'));
  try {
    const root = findProject(board);
    assert.ok(isUnlinkedRoot(root), root);
    assert.equal(boardOfUnlinked(root), board);
    assert.equal(findProject(elsewhere, board), root, '--dir a la carpeta del tablero');
    assert.equal(findProject(elsewhere, undefined, 'suelto-cli'), root, '--board');
    assert.equal(findProject(join(board, 'tasks')), root, 'desde una subcarpeta del tablero');

    for (const r of [await cli(board, 'list', '--json'), await cli(elsewhere, '--board', 'suelto-cli', 'list', '--json'), await cli(elsewhere, '--dir', board, 'list', '--json')]) {
      assert.equal(r.code, 0, r.err);
      assert.ok(JSON.parse(r.out).tasks.length > 0);
      assert.doesNotMatch(r.err, /missing_config/);
    }
    // Escribir pasa por el enlace y queda en el tablero.
    const id = JSON.parse((await cli(board, 'list', '--json')).out).tasks[0].id;
    assert.equal((await cli(board, 'move', id, 'doing')).code, 0);
    assert.match((await cli(board, 'show', id)).out, /En curso|doing/);

    // Sin tablero: sale con 1 y dice cuáles hay (no "Sin tareas.").
    const none = await cli(elsewhere, 'list');
    assert.equal(none.code, 1);
    assert.match(none.err, /no hay un tablero/);
    assert.match(none.err, /suelto-cli .*sin proyecto/);
    assert.equal((await cli(elsewhere, '--board', 'no-existe', 'list')).code, 1);
    // Los que no necesitan tablero siguen andando.
    assert.equal((await cli(elsewhere, 'board', 'list')).code, 0);

    const info = await cli(board, 'board', '--json');
    assert.equal(JSON.parse(info.out).unlinked, true);
  } finally {
    await rm(elsewhere, { recursive: true, force: true });
    await rm(board, { recursive: true, force: true });
  }
});

test('Inicio y registro: el tablero sin proyecto se lista y se abre; board project le asocia uno y la raíz interna se va', async () => {
  const board = await looseBoard('suelto-inicio');
  const proj = await mkdtemp(join(tmpdir(), 'scompass-proy-'));
  const home = createHomeServer({ validators: V, pollMs: 50 });
  await home.listen({ port: 0, host: '127.0.0.1' });
  const port = home.server.address().port;
  const api = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
    return { status: r.status, body: await r.json() };
  };
  try {
    const st = projectsStatus().find((p) => p.unlinked && p.board.path === board);
    assert.ok(st, 'listado como sin proyecto');
    assert.equal(st.name, 'Scope Compass');
    assert.ok(!loadProjects().some((p) => p.path === st.path), 'la raíz interna no se anota en projects.json');

    const { body } = await api('GET', '/api/projects');
    const card = body.projects.find((p) => p.unlinked);
    assert.equal(card.board.name, 'suelto-inicio');
    assert.equal(card.key, 'suelto-inicio');
    assert.ok(card.summary.milestone, 'con su resumen, como cualquier proyecto');
    // Se abre dentro del Inicio y su web sabe que no tiene proyecto.
    const b = await api('GET', `${card.url}api/board`);
    assert.equal(b.status, 200);
    assert.equal(b.body.unlinked, true);
    assert.equal(b.body.board, board);

    // Asociar desde la web del tablero: compass/ del proyecto → el tablero, anotado en el Inicio.
    const r = await api('POST', `${card.url}api/board/project`, { path: proj });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.ok(lstatSync(join(proj, 'compass')).isSymbolicLink());
    assert.equal(real(join(proj, 'compass')), board);
    assert.ok(loadProjects().some((p) => p.path === real(proj)));
    // Con proyecto, el tablero sale de /p/<clave del tablero>/: se abre por el proyecto.
    assert.equal((await api('GET', `${card.url}api/board`)).status, 404);

    // Ya no figura sin proyecto; la raíz interna se borra cuando el Inicio deja de servirla.
    await home.serving.drop(card.path);
    assert.ok(!projectsStatus().some((p) => p.unlinked && p.board.path === board));
    assert.ok(!existsSync(card.path), 'raíz interna borrada');
    assert.ok(existsSync(join(board, 'config.json')), 'el tablero no se toca');
  } finally {
    await home.close();
    await rm(proj, { recursive: true, force: true });
    await rm(board, { recursive: true, force: true });
  }
});

test('Inicio: Vincular tablero con uno sin proyecto deja de servir su raíz interna', async () => {
  const board = await looseBoard('suelto-link');
  const proj = await mkdtemp(join(tmpdir(), 'scompass-proy-'));
  const home = createHomeServer({ validators: V, pollMs: 50 });
  await home.listen({ port: 0, host: '127.0.0.1' });
  const port = home.server.address().port;
  const api = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
    return { status: r.status, body: await r.json() };
  };
  try {
    const card = (await api('GET', '/api/projects')).body.projects.find((p) => p.unlinked && p.board.name === 'suelto-link');
    assert.equal((await api('GET', `${card.url}api/config`)).status, 200);
    assert.equal(home.serving.served(card.path), 'home');
    const r = await api('POST', '/api/projects/link', { path: proj, board: 'suelto-link' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(home.serving.served(card.path), null);
    const after = (await api('GET', '/api/projects')).body.projects;
    assert.ok(!after.some((p) => p.unlinked && p.board.name === 'suelto-link'));
    assert.ok(after.some((p) => p.path === real(proj)));
    assert.ok(!existsSync(join(unlinkedDir(), 'suelto-link')));
  } finally {
    await home.close();
    await rm(proj, { recursive: true, force: true });
    await rm(board, { recursive: true, force: true });
  }
});

test('hub: /api/board de un proyecto con tablero propio no ofrece asociar', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'scompass-proy-'));
  await cp(FIXTURE, join(dir, 'compass'), { recursive: true });
  const app = createServer({ projectDir: dir, store: createJsonFilesStore(join(dir, 'compass'), { validators: V }), validators: V });
  try {
    const r = await app.inject({ method: 'GET', url: '/api/board' });
    assert.equal(r.json().unlinked, false);
    const p = await app.inject({ method: 'POST', url: '/api/board/project', payload: { path: dir } });
    assert.equal(p.statusCode, 409);
    // Desde otra máquina, nunca.
    const lan = await app.inject({ method: 'POST', url: '/api/board/project', payload: { path: dir }, remoteAddress: '192.168.0.9' });
    assert.equal(lan.statusCode, 403);
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
