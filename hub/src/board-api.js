// Dónde está el tablero, para la web (m32-17): un tablero sin proyecto (servido desde su raíz interna, board.js)
// muestra "Asociar proyecto", que enlaza el compass/ de una carpeta de proyecto a este tablero y la anota en el Inicio.
//   GET  /api/board                      { unlinked, board (su carpeta), name }
//   POST /api/board/project  { path }    solo desde este equipo: lo mismo que `scompass board project <carpeta>`
//   POST /api/board/pick-folder          solo desde este equipo: el diálogo de carpetas del escritorio
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { boardOfUnlinked, linkBoard, linkedTarget } from './board.js';
import { isLoopback } from './chat-api.js';
import { pickFolder } from './desktop.js';
import { recordProject } from './projects.js';
import { StoreError } from './store/json-files.js';
import { T } from './i18n.js';

export function registerBoardApi(app, { projectDir, store }) {
  // Escribir un enlace en una carpeta del disco es cosa de este equipo, no de un teléfono en la red (--lan).
  const here = (req) => {
    if (!isLoopback(req.socket.remoteAddress)) throw new StoreError('forbidden', T('el proyecto se asocia solo desde este equipo'));
  };

  app.get('/api/board', async () => {
    const board = boardOfUnlinked(projectDir);
    const { config } = await store.loadAll();
    return { unlinked: !!board, board: board ?? linkedTarget(projectDir) ?? join(projectDir, 'compass'), name: config?.project ?? null };
  });

  app.post('/api/board/project', async (req, reply) => {
    here(req);
    const board = boardOfUnlinked(projectDir);
    if (!board) throw new StoreError('conflict', T('este tablero ya tiene proyecto: se cambia desde el proyecto (scompass board link --replace o el dock)'));
    const path = typeof req.body?.path === 'string' ? req.body.path.trim() : '';
    if (!path || !isAbsolute(path)) throw new StoreError('invalid_argument', T('la carpeta del proyecto tiene que ser una ruta absoluta'));
    if (!existsSync(path) || !statSync(path).isDirectory()) throw new StoreError('not_found', T`no existe la carpeta ${path}`);
    const r = await linkBoard(path, board);
    const { entry } = await recordProject(path);
    return reply.code(201).send({ ...r, project: entry });
  });

  app.post('/api/board/pick-folder', async (req) => {
    here(req);
    const start = typeof req.body?.start === 'string' && req.body.start ? req.body.start : homedir();
    const r = await pickFolder(start, T('Carpeta del proyecto'));
    if (!r) throw new StoreError('not_found', T('no hay un selector de carpetas (instalá kdialog o zenity); escribí la ruta'));
    return r;
  });
}
