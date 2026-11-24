// Registro del servidor MCP `scompass` en agentes de IA (§37).
// Cada agente con soporte directo vive en MCP_AGENTS con la misma forma ({ id, name, detect, install, manual });
// cualquier otro agente que use el formato estándar `mcpServers` se configura con installMcpJson (--file) o mcpConfig.
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { claudeSpawn, findClaude } from './chat.js';
import { agyMcpFile, findAgy, geminiDir } from './chat-agy.js';
import { writeAtomic } from './store/atomic.js';
import { T } from './i18n.js';

export const quoteArg = (a) => (/[\s"]/.test(a) ? `"${a}"` : a);
export const formatCommand = (command, args) => [command, ...args].map(quoteArg).join(' ');

/** Objeto JSON estándar `{ mcpServers: { scompass: { command, args } } }`, válido para cualquier cliente MCP. */
export const mcpConfig = (command, args) => ({ mcpServers: { scompass: { command, args } } });

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Escribe o actualiza `mcpServers.scompass` en un archivo JSON estándar de configuración MCP, conservando el resto
 * de las claves y servidores. Falla sin pisar el archivo si el JSON es inválido o `mcpServers` no es un objeto.
 */
export async function installMcpJson(file, command, args) {
  let doc = {};
  let text = null;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  if (text !== null && text.trim() !== '') {
    let parsed;
    try {
      parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch (e) {
      throw new Error(T`${file} no es un JSON válido: ${e.message}`);
    }
    if (!isPlainObject(parsed)) throw new Error(T`${file} tiene que contener un objeto JSON`);
    if (parsed.mcpServers !== undefined && !isPlainObject(parsed.mcpServers)) {
      throw new Error(T`${file}: mcpServers tiene que ser un objeto`);
    }
    doc = parsed;
  }
  const next = { ...doc, mcpServers: { ...(doc.mcpServers ?? {}), scompass: { command, args } } };
  await mkdir(dirname(file), { recursive: true });
  await writeAtomic(file, `${JSON.stringify(next, null, 2)}\n`);
  return file;
}

const claudeAddArgs = (command, args) => ['mcp', 'add', '--scope', 'user', 'scompass', '--', command, ...args];

/** Agentes con registro directo. Agregar otro agente (p. ej. codex) es sumar una entrada acá. */
export const MCP_AGENTS = [
  {
    id: 'claude',
    name: 'Claude Code',
    detect: (env) => findClaude(env) !== null,
    manual: (command, args) => `claude ${claudeAddArgs(command, args).map(quoteArg).join(' ')}`,
    async install({ command, args, env, out, err }) {
      const add = claudeAddArgs(command, args);
      const claude = findClaude(env);
      if (!claude) {
        return { ok: false, error: T`no encontré Claude Code (claude); registralo a mano:\n  claude ${add.map(quoteArg).join(' ')}` };
      }
      const code = await new Promise((res) => {
        const p = claudeSpawn(claude, add, { env, stdio: ['ignore', 'pipe', 'pipe'] });
        p.stdout.on('data', (d) => out.write(d));
        p.stderr.on('data', (d) => err.write(d));
        p.on('error', () => res(-1));
        p.on('close', res);
      });
      if (code !== 0) {
        return { ok: false, error: T`claude terminó con ${code}; si ya estaba registrado, sacalo con \`claude mcp remove --scope user scompass\` y probá de nuevo` };
      }
      return { ok: true, message: T`MCP scompass registrado en Claude Code: ${formatCommand(command, args)}` };
    }
  },
  {
    id: 'agy',
    name: 'Antigravity',
    detect: (env) => findAgy(env) !== null || existsSync(join(geminiDir(env), 'config')),
    manual: () => 'scompass mcp install agy',
    async install({ command, args, env }) {
      const file = agyMcpFile(env);
      await installMcpJson(file, command, args);
      return { ok: true, message: T`MCP scompass registrado en Antigravity (${file}): ${formatCommand(command, args)}` };
    }
  }
];

export const findMcpAgent = (id) => MCP_AGENTS.find((a) => a.id === id) ?? null;
