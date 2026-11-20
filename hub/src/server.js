// Hub de Scope Compass (spec §5): Fastify sobre el store json-files de un proyecto.
// createServer arma la app sin escuchar (los tests usan inject); listen la abre en 127.0.0.1 (o en la red, con lan).
import { EventEmitter } from 'node:events';
import { createServer as netServer } from 'node:net';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import { registerApi } from './api.js';
import { registerDocsApi } from './docs-api.js';
import { registerFilesApi } from './files-api.js';
import { registerBoardApi } from './board-api.js';
import { registerChatApi } from './chat-api.js';
import { createDocWatcher } from './doc-watcher.js';
import { createAutoExport } from './auto-export.js';
import { registerWs } from './ws.js';
import { StoreError } from './store/json-files.js';
import { createWatcher } from './watcher.js';
import { flat } from './views.js';
import { resourceDir } from './schema.js';
import { boardStatus, docsStatus } from './git.js';
import { docFiles } from './docs.js';
import { liveHome } from './registry.js';
import { langRoutes, T } from './i18n.js';

export const VERSION = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).version;
import { PROTOCOL } from './protocol.js';
export { PROTOCOL };
export const HOST = '127.0.0.1';
export const WEB_DIR = resourceDir('web');

// Archivos de la UI (spec §7). Rutas fijas, sin comodín: un /api/... inexistente sigue siendo un 404 JSON.
const WEB_TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };

// Sin token, solo pedidos dirigidos a localhost o a una IP (14.1; la IP de la red con --lan, D36): una página de otro
// sitio que hace que su nombre apunte acá (DNS rebinding) no puede leer el tablero ni los archivos del repo. Y nada
// que venga de una página de otro origen (Origin distinto del Host): ni escrituras (CSRF) ni el WebSocket. El dock y
// la CLI no mandan Origin. El Inicio hace lo mismo.
export function localOnly(app) {
  app.addHook('onRequest', async (req, reply) => {
    const host = req.headers.host ?? '';
    const origin = req.headers.origin;
    if (!/^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[\da-f:.]+\])(:\d+)?$/i.test(host)) {
      return reply.code(403).send({ error: { code: 'forbidden', message: T('el hub solo atiende pedidos a localhost o a una IP') } });
    }
    if (origin !== undefined && origin !== `http://${host}`) {
      return reply.code(403).send({ error: { code: 'forbidden', message: T`el hub no atiende pedidos de otra página (${origin})` } });
    }
  });
}

const HTTP_STATUS = { invalid_argument: 400, forbidden: 403, not_found: 404, conflict: 409, invalid_file: 409, forbidden_pattern: 422, invalid_section: 422, io_error: 500 };

// token: si se pasa, cada request tiene que traer `Authorization: Bearer <token>` (hosting, §12). En local no se usa.
// watch: mira compass/ y publica los cambios externos (necesita validators).
// exportMd: regenera el export markdown tras cada cambio (D13); app.events emite 'exported' con la ruta.
// exportDebounceMs: cuánto espera ese export a que termine una ráfaga (por defecto 200 ms; los tests la agrandan).
// app.events emite 'event' con los mensajes del protocolo WebSocket (§5.5): upsert, delete, warning.
// webDir: carpeta de la UI (por defecto web/ del repo).
// onRestart: si se pasa, POST /api/restart lo llama (serve cierra y se vuelve a lanzar).
// onShutdown: si se pasa, POST /api/shutdown lo llama (serve cierra ordenado). Es la forma de apagar un hub en
// todas las plataformas: en Windows no hay SIGTERM y `kill` lo mata en seco, sin darse de baja (§18).
// chatEnv: el entorno con que se lanza claude en el chat (§32; los tests ponen SCOMPASS_CLAUDE).
// chatAllow(req): quién puede usar el chat; por defecto solo este equipo (el Inicio suma los vinculados, §49).
export function createServer({ projectDir, store, validators, watch = false, exportMd = false, token = null, logger = false, webDir = WEB_DIR, onRestart = null, onShutdown = null, gitPollMs = 3000, chatEnv = process.env, chatAllow, exportDebounceMs }) {
  // Al cerrar se cortan todas las conexiones: con la UI abierta (que reintenta cada 0,5 s) el cierre
  // podía quedar esperando una conexión nueva o el cierre educado de un WebSocket.
  const app = Fastify({ logger, forceCloseConnections: true });
  // Cada pedido corre con su idioma (§45): /i18n.js, PUT /api/lang y los mensajes de error.
  langRoutes(app);
  app.decorate('events', new EventEmitter());
  // Pestañas del tablero que pueden avisar con una notificación (mensaje `presence`, §5.5). focusBoard le pide a
  // la más reciente que llame la atención y devuelve false si no hay ninguna (entonces hay que abrir una).
  const boards = new Set();
  app.decorate('focusBoard', () => {
    const send = [...boards].at(-1);
    if (!send) return false;
    send({ type: 'focus' });
    return true;
  });
  const emit = (evt) => app.events.emit('event', evt);

  const watcher = watch ? createWatcher(join(projectDir, 'compass'), { validators, emit }) : null;
  // Documentos del proyecto (§10.4): doc_changed al editarlos. Se vuelve a armar cuando cambia config.json › docs.
  let docWatcher = null;
  const watchDocs = async () => {
    if (!watcher) return;
    const { config } = await store.loadAll();
    docWatcher?.close();
    docWatcher = createDocWatcher(projectDir, { config, emit });
  };
  if (watcher) {
    app.addHook('onReady', () => watcher.start());
    app.addHook('onClose', async () => watcher.close());
    app.addHook('onReady', watchDocs);
    app.addHook('onClose', async () => { docWatcher?.close(); docWatcher = null; });
  }
  if (exportMd) {
    const auto = createAutoExport({ projectDir, store, emit, onExported: (path) => app.events.emit('exported', path), debounceMs: exportDebounceMs });
    app.events.on('event', (e) => { if (e.type === 'upsert' || e.type === 'delete') auto.schedule(); });
    app.addHook('onClose', () => auto.flush());
  }
  // Escrituras del hub: se publican enseguida y el watcher no las repite.
  const publish = {
    upsert(collection, r) {
      watcher?.note(collection, r.id, r.etag);
      emit({ type: 'upsert', collection, id: r.id, doc: flat(r.id, r.doc, r.etag) });
    },
    delete(collection, id) {
      watcher?.note(collection, id, null);
      emit({ type: 'delete', collection, id });
    }
  };

  if (!token) localOnly(app);
  if (token) {
    app.addHook('onRequest', async (req, reply) => {
      if (req.headers.authorization !== `Bearer ${token}`) {
        return reply.code(401).send({ error: { code: 'unauthenticated', message: T('falta el token o es inválido') } });
      }
    });
  }

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof StoreError) {
      const body = { error: { code: err.code, message: err.message } };
      if (err.current) body.error.current = err.current;
      if (err.tasks) body.error.tasks = err.tasks;
      if (err.details) body.error.details = err.details;
      if (err.matches) body.error.matches = err.matches;
      return reply.code(HTTP_STATUS[err.code] ?? 500).send(body);
    }
    // Errores de Fastify del lado del cliente: JSON roto (400), Content-Type (415), cuerpo grande (413)…
    if (err.statusCode >= 400 && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: { code: 'invalid_argument', message: err.message } });
    }
    req.log.error(err);
    return reply.code(500).send({ error: { code: 'io_error', message: err.message } });
  });
  app.setNotFoundHandler((req, reply) =>
    reply.code(404).send({ error: { code: 'not_found', message: T`no existe ${req.method} ${req.url}` } }));

  app.get('/api/health', async () => ({ ok: true, name: 'scope-compass', version: VERSION, protocol: PROTOCOL, project: projectDir, pid: process.pid }));
  // Reiniciar el hub (carga código nuevo). Responde antes de cerrar; el hub nuevo toma el mismo puerto.
  app.post('/api/restart', async (req, reply) => {
    if (!onRestart) throw new StoreError('invalid_argument', T('este hub no se puede reiniciar desde la API'));
    reply.code(202).send({ ok: true, restarting: true });
    setImmediate(onRestart);
    return reply;
  });
  // Apagar el hub. Responde antes de cerrar.
  app.post('/api/shutdown', async (req, reply) => {
    if (!onShutdown) throw new StoreError('invalid_argument', T('este hub no se puede apagar desde la API'));
    reply.code(202).send({ ok: true, stopping: true });
    setImmediate(onShutdown);
    return reply;
  });
  // Para servir este hub desde otra app (el Inicio, D29): lo que necesita su WebSocket.
  app.decorate('hub', { store, publish, boards, projectDir, version: VERSION });
  registerApi(app, { store, projectDir, publish });
  // Un documento agregado o quitado (12.2): se miran los documentos nuevos y la UI recarga la lista.
  registerDocsApi(app, { store, projectDir, validators, onDocsChanged: async (alias) => { await watchDocs(); emit({ type: 'doc_changed', alias }); } });
  registerFilesApi(app, { projectDir });
  registerBoardApi(app, { projectDir, store });
  registerChatApi(app, { projectDir, store, emit, token, env: chatEnv, ...(chatAllow && { allow: chatAllow }) });
  app.register(registerWs, { store, publish, version: VERSION, boards });

  // Cambios sin commitear (4.4): GET /api/git, y un evento `git` cuando el número cambia después de una escritura
  // (del hub o de afuera). Se calcula después del export markdown, que también cuenta.
  let lastGit = null;
  const gitNow = async () => boardStatus(projectDir, (await store.loadAll()).config);
  app.get('/api/git', async () => { lastGit = await gitNow(); return lastGit; });
  // Lo mismo para los documentos (12.3): `docs_git` con el estado de cada uno ({ alias: 'modified' | 'clean' | … })
  // cuando alguno cambia, al editarlo o al commitear.
  let lastDocsGit = null;
  let docsTouched = false;
  const docsGitNow = async () => {
    const [files, g] = await Promise.all([store.loadAll().then(({ config }) => docFiles(projectDir, config)), docsStatus(projectDir)]);
    return { repo: g.repo, docs: Object.fromEntries(files.map((f) => [f.alias, g.repo ? g.status[f.path] ?? 'clean' : null])) };
  };
  // Un `git commit` no toca compass/: mientras haya algo sin commitear se vuelve a mirar cada gitPollMs.
  let gitTimer = null;
  let gitClosed = false;
  const checkGit = async () => {
    const [s, d] = await Promise.all([gitNow().catch(() => null), docsGitNow().catch(() => null)]);
    if (gitClosed || !s) return;
    // La primera vez solo toma la referencia: los clientes la piden con GET /api/git al cargar.
    if (lastGit && (s.uncommitted !== lastGit.uncommitted || s.files.join() !== lastGit.files.join())) emit({ type: 'git', ...s });
    lastGit = s;
    // Después de un doc_changed se manda siempre: la web pudo leer en /api/docs un estado que el hub no llegó a ver
    // (editar y commitear en menos de lo que tarda esta mirada), y sin este aviso quedaría con la marca vieja.
    if (d && (docsTouched || (lastDocsGit && JSON.stringify(d) !== JSON.stringify(lastDocsGit)))) emit({ type: 'docs_git', ...d });
    if (d) { lastDocsGit = d; docsTouched = false; }
    if (s.uncommitted > 0 || Object.values(d?.docs ?? {}).some((x) => x && x !== 'clean')) gitTimer = setTimeout(checkGit, gitPollMs);
  };
  const recheckGit = () => { clearTimeout(gitTimer); gitTimer = setTimeout(checkGit, 400); };
  app.events.on('event', (e) => {
    if (e.type === 'doc_changed') docsTouched = true;
    if (e.type === 'upsert' || e.type === 'delete' || e.type === 'doc_changed') recheckGit();
  });
  app.events.on('exported', recheckGit);
  app.addHook('onReady', async () => { if (watch) recheckGit(); });
  app.addHook('onClose', async () => { gitClosed = true; clearTimeout(gitTimer); });

  // El Inicio, si está corriendo (D24): la web del tablero muestra "← Inicio" para volver a todos los proyectos.
  app.get('/api/home', async () => {
    const h = liveHome();
    return { url: h ? `http://127.0.0.1:${h.port}/` : null };
  });

  app.get('/api/config', async () => {
    const { config } = await store.loadAll();
    if (!config) throw new StoreError('invalid_file', T('compass/config.json falta o es inválido'));
    return config;
  });

  // dir: '', 'fonts' o 'frames' (los marcos de los bordes de fantasía, 19.16). name: un solo segmento, sin rutas relativas: no se puede salir de web/.
  const serveWeb = async (reply, dir, name) => {
    const ext = name.slice(name.lastIndexOf('.'));
    const missing = new StoreError('not_found', T`no existe /${dir ? dir + '/' : ''}${name}`);
    if (!WEB_TYPES[ext] || !/^[\w.-]+$/.test(name) || name.startsWith('.')) throw missing;
    const body = await readFile(join(webDir, dir, name)).catch(() => null);
    if (!body) throw missing;
    return reply.type(WEB_TYPES[ext]).header('cache-control', 'no-cache').send(body);
  };
  app.get('/', (req, reply) => serveWeb(reply, '', 'index.html'));
  app.get('/app.css', (req, reply) => serveWeb(reply, '', 'app.css'));
  app.get('/app.js', (req, reply) => serveWeb(reply, '', 'app.js'));
  app.get('/favicon.svg', (req, reply) => serveWeb(reply, '', 'favicon.svg'));
  app.get('/settings.js', (req, reply) => serveWeb(reply, '', 'settings.js'));
  app.get('/fonts/:file', (req, reply) => serveWeb(reply, 'fonts', req.params.file));
  app.get('/frames/:file', (req, reply) => serveWeb(reply, 'frames', req.params.file));

  return app;
}

// El primer puerto libre en 127.0.0.1 desde `port` (hasta `tries` seguidos), o null.
export async function freePortFrom(port, tries = 20) {
  const free = (p) => new Promise((resolve) => {
    const s = netServer();
    s.once('error', () => resolve(false));
    s.listen(p, HOST, () => s.close(() => resolve(true)));
  });
  for (let p = port; p < port + tries && p <= 65535; p++) if (await free(p)) return p;
  return null;
}

// lan (D36): en todas las interfaces, para abrirlo desde el teléfono; el dock y la CLI siguen por 127.0.0.1.
export async function listen(app, port, { lan = false } = {}) {
  await app.listen({ host: lan ? '0.0.0.0' : HOST, port });
  return app.server.address();
}
