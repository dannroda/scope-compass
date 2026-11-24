// Encontrar scompass sin el PATH (§37): la instalación anota su ruta y `mcp install` la registra en los agentes.
import './isolate.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { run } from '../src/cli.js';
import { BIN, recordSelf, selfFile } from '../src/self.js';

test('el binario y un paquete de npm anotan su ruta; un clon del repo no', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'scompass-self-'));
  try {
    const file = join(dir, 'sub', 'scompass.json');
    assert.equal(recordSelf({ binary: false, bin: BIN, file }), false, 'el repo no se anota');
    assert.equal(recordSelf({ binary: true, exec: '/opt/scompass', file }), true);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { command: '/opt/scompass', args: [] });
    assert.equal(recordSelf({ binary: true, exec: '/opt/scompass', file }), false, 'igual: no reescribe');
    const npm = ['', 'lib', 'node_modules', 'scope-compass', 'bin', 'scompass.js'].join(sep);
    assert.equal(recordSelf({ binary: false, bin: npm, exec: '/usr/bin/node', file }), true);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { command: '/usr/bin/node', args: [npm] });
    assert.equal(recordSelf({ binary: true, exec: '/x', file: join(dir, 'sub', 'scompass.json', 'no') }), false, 'un error no tira');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('selfFile está en la carpeta de datos', () => {
  assert.equal(selfFile(), join(process.env.SCOMPASS_DATA, 'scompass.json'));
});

async function cli(argv, env) {
  let out = '', err = '';
  const code = await run(argv, { cwd: tmpdir(), stdin: Readable.from(['']), env, out: { write: (s) => { out += s; } }, err: { write: (s) => { err += s; } } });
  return { code, out, err };
}

test('mcp config imprime el JSON estándar mcpServers con la ruta entera', async () => {
  const r = await cli(['mcp', 'config'], process.env);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(JSON.parse(r.out), {
    mcpServers: { scompass: { command: process.execPath, args: [BIN, 'mcp'] } }
  });
});

test('mcp install: claude, agy, --file y autodetección', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'scompass-mcp-install-'));
  try {
    const log = join(dir, 'argv.json');
    const fakeClaude = join(dir, 'claude.js');
    const fakeAgy = join(dir, 'agy.js');
    const noBin = join(dir, 'no-está');
    const gemini = join(dir, 'gemini');
    const agyFile = join(gemini, 'config', 'mcp_config.json');
    await writeFile(fakeClaude, `require('node:fs').writeFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)));\n`);
    await writeFile(fakeAgy, '');
    await writeFile(join(dir, 'package.json'), '{"type":"commonjs"}');
    const baseEnv = { ...process.env, SCOMPASS_CLAUDE: noBin, SCOMPASS_AGY: noBin, SCOMPASS_GEMINI_DIR: gemini };

    // Solo Claude detectado (sin argumentos): registra en Claude Code.
    const onlyClaude = await cli(['mcp', 'install'], { ...baseEnv, SCOMPASS_CLAUDE: fakeClaude });
    assert.equal(onlyClaude.code, 0, onlyClaude.err);
    assert.deepEqual(JSON.parse(await readFile(log, 'utf8')), ['mcp', 'add', '--scope', 'user', 'scompass', '--', process.execPath, BIN, 'mcp']);
    assert.match(onlyClaude.out, /Claude Code/);

    // Explícito `claude` sin claude encontrable: dice qué correr.
    const missingClaude = await cli(['mcp', 'install', 'claude'], baseEnv);
    assert.equal(missingClaude.code, 1);
    assert.match(missingClaude.err, /claude mcp add --scope user scompass -- .*scompass\.js mcp/);

    // Sin ningún agente detectado: avisa y lista Claude, Antigravity y genérico.
    const none = await cli(['mcp', 'install'], baseEnv);
    assert.equal(none.code, 1);
    assert.match(none.err, /claude mcp add --scope user scompass -- .*scompass\.js mcp/);
    assert.match(none.err, /scompass mcp install agy/);
    assert.match(none.err, /scompass mcp config/);

    // Explícito `agy`: crea ~/.gemini/config/mcp_config.json aunque agy no esté en el PATH.
    const explicitAgy = await cli(['mcp', 'install', 'agy'], baseEnv);
    assert.equal(explicitAgy.code, 0, explicitAgy.err);
    assert.match(explicitAgy.out, /Antigravity/);
    assert.deepEqual(JSON.parse(await readFile(agyFile, 'utf8')), {
      mcpServers: { scompass: { command: process.execPath, args: [BIN, 'mcp'] } }
    });

    // `agy` conserva otros servidores y claves previas al actualizar.
    await writeFile(agyFile, JSON.stringify({ otherKey: 1, mcpServers: { other: { command: 'x', args: [] }, scompass: { command: 'old', args: [] } } }));
    const mergeAgy = await cli(['mcp', 'install', 'agy'], baseEnv);
    assert.equal(mergeAgy.code, 0, mergeAgy.err);
    assert.deepEqual(JSON.parse(await readFile(agyFile, 'utf8')), {
      otherKey: 1,
      mcpServers: { other: { command: 'x', args: [] }, scompass: { command: process.execPath, args: [BIN, 'mcp'] } }
    });

    // Ambos detectados (claude + agy por config/ o binario): registra en los dos.
    await rm(log, { force: true });
    await rm(agyFile, { force: true });
    const both = await cli(['mcp', 'install'], { ...baseEnv, SCOMPASS_CLAUDE: fakeClaude, SCOMPASS_AGY: fakeAgy });
    assert.equal(both.code, 0, both.err);
    assert.match(both.out, /Claude Code/);
    assert.match(both.out, /Antigravity/);
    assert.deepEqual(JSON.parse(await readFile(log, 'utf8')), ['mcp', 'add', '--scope', 'user', 'scompass', '--', process.execPath, BIN, 'mcp']);
    assert.deepEqual(JSON.parse(await readFile(agyFile, 'utf8')).mcpServers.scompass, { command: process.execPath, args: [BIN, 'mcp'] });

    // Solo agy detectado por la carpeta ~/.gemini/config aunque agy no esté en el PATH.
    const gemini2 = join(dir, 'gemini2');
    await mkdir(join(gemini2, 'config'), { recursive: true });
    const agyByDir = await cli(['mcp', 'install'], { ...baseEnv, SCOMPASS_GEMINI_DIR: gemini2 });
    assert.equal(agyByDir.code, 0, agyByDir.err);
    assert.match(agyByDir.out, /Antigravity/);
    assert.deepEqual(JSON.parse(await readFile(join(gemini2, 'config', 'mcp_config.json'), 'utf8')).mcpServers.scompass, {
      command: process.execPath, args: [BIN, 'mcp']
    });

    // --file <ruta>: escribe en cualquier archivo JSON estándar y preserva otros servidores.
    const custom = join(dir, 'any-agent', 'mcp.json');
    const customCreate = await cli(['mcp', 'install', '--file', custom], baseEnv);
    assert.equal(customCreate.code, 0, customCreate.err);
    assert.deepEqual(JSON.parse(await readFile(custom, 'utf8')), {
      mcpServers: { scompass: { command: process.execPath, args: [BIN, 'mcp'] } }
    });

    // JSON inválido o mcpServers que no es objeto: falla sin pisar el archivo.
    const broken = join(dir, 'broken.json');
    await writeFile(broken, '{no-json');
    const badJson = await cli(['mcp', 'install', '--file', broken], baseEnv);
    assert.equal(badJson.code, 1);
    assert.equal(await readFile(broken, 'utf8'), '{no-json');

    const badServers = join(dir, 'bad-servers.json');
    await writeFile(badServers, '{"mcpServers":[]}');
    const badShape = await cli(['mcp', 'install', '--file', badServers], baseEnv);
    assert.equal(badShape.code, 1);
    assert.equal(await readFile(badServers, 'utf8'), '{"mcpServers":[]}');

    // Errores de uso: agente desconocido, agente + --file, subcomando desconocido.
    const unknown = await cli(['mcp', 'install', 'codex'], baseEnv);
    assert.equal(unknown.code, 2);
    assert.match(unknown.err, /--file/);
    assert.match(unknown.err, /mcp config/);

    const conflict = await cli(['mcp', 'install', 'agy', '--file', custom], baseEnv);
    assert.equal(conflict.code, 2);

    const badSub = await cli(['mcp', 'nope'], baseEnv);
    assert.equal(badSub.code, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
