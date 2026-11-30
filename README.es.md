![Scope Compass: un organizador de proyectos de videojuegos que guarda los datos en git](docs/images/es/banner.png)

[English](README.md) · **Español**

Un organizador de proyectos de videojuegos que guarda los datos en git. Las tareas, los hitos, las listas y los playtests son archivos JSON que se leen, se editan y se versionan solo con git y un editor de texto. Una app local (la CLI `scompass` y un hub con UI web) y un dock para el editor de Godot los hacen cómodos de usar, pero nunca son el único lugar donde viven los datos.

Todo corre en tu equipo: sin cuentas, sin nube, sin telemetría. Lo único que habla con un servicio en línea es el chat, que es opcional y corre el Claude Code (o el Antigravity CLI) instalado en tu equipo con tu propia cuenta.

> **Idioma:** la interfaz (la web, el Inicio, el dock de Godot, la CLI y el MCP) está en castellano y en inglés. La documentación de `docs/` está en castellano.

![Tablero de Scope Compass con columnas Pendiente, Pausado, En curso, Revisión y Hecho, y una tarea abierta al costado con pasos y decisiones.](docs/images/es/board.png)
<sub>El tablero en el navegador: cada tarea es un archivo JSON en compass/, y la abierta muestra sus pasos, la prueba y las decisiones del agente.</sub>

![El Inicio de Scope Compass: lo de hoy de todos los proyectos, la semana que viene y una tarjeta por proyecto.](docs/images/es/home.png)
<sub>El Inicio junta todos los proyectos del equipo: lo vencido y lo de hoy, la semana, y las preguntas de los agentes que esperan respuesta.</sub>

## Qué hace

- **Tablero por hito.** Cada hito tiene un objetivo y un criterio de "Hecho cuando"; las tareas pasan por Pendiente, Pausado, En curso, Revisión y Hecho. Las tareas tienen pasos, descripción, notas, "Cómo probarlo", fecha límite, etiquetas, prioridad, tamaño, responsable, vínculos con otras tareas, capturas y un historial por tarea sacado de git. También hay una vista de lista con filtros.
- **Documentos (GDD).** Una biblioteca para los documentos markdown del proyecto, con búsqueda, estado de git y referencias estables desde las tareas a secciones de los documentos. La pestaña Archivos muestra los archivos del repo y su estado de git, y las tareas pueden citar los scripts y las escenas que tocan.
- **Playtests.** Las sesiones de playtest ordenan tareas para probarlas y guardan si cada una anduvo o falló, con una nota.
- **Decisiones de los agentes.** Cuando un agente de IA trabaja una tarea, registra lo que decidió solo y las preguntas que necesita que contestes. Se revisan desde el tablero o desde el Inicio.
- **Inicio.** Una página con todos los proyectos del equipo: lo vencido o de hoy, la semana que viene, captura rápida, listas con fecha límite y repetición, y plantillas para empezar un proyecto de juego, personal, vacío o de sala limpia. Sirve el tablero de cada proyecto en un solo puerto, con un ícono en la bandeja.
- **Servidor MCP para agentes de IA.** `scompass mcp` ofrece la CLI como herramientas tipadas (listar, ver, crear y mover tareas, tildar pasos, registrar decisiones, buscar en los documentos…), así un agente trabaja el tablero sin comandos de shell y commitea sus cambios en el repo del tablero. `scompass mcp install` lo registra en Claude Code y en Antigravity, y `scompass mcp config` imprime el bloque para cualquier otro cliente MCP. La web además puede abrir un chat con el Claude Code o el Antigravity CLI instalado en tu equipo, con tu cuenta.
- **Inglés y castellano.** La CLI, la web, el Inicio, el MCP y el dock siguen el idioma del sistema, del navegador o del editor de Godot; `scompass lang es|en` o el selector de Ajustes eligen uno. Los tableros nuevos (su guía para agentes, el export y la plantilla) salen en el idioma en que se crean.
- **Dock de Godot.** El dock "Tablero" del editor de Godot 4.8 muestra las tareas, abre los scripts y las escenas que cita una tarea y puede levantar el hub. Lee el tablero por su cuenta; para editar necesita el hub.
- **El teléfono en la red de casa.** Con `--lan`, el tablero y el Inicio se abren desde el teléfono en una red de confianza. Si vinculás el teléfono con un QR desde el Inicio, también usa el chat: Claude Code sigue corriendo en tu equipo, con sus perfiles y tu cuenta.

Más capturas:

<table>
<tr>
<td width="50%"><img src="docs/images/es/playtest.png" alt="Una sesión de playtest con cuatro tareas marcadas Anda o Falla, con notas, y la tarea que falta probar abierta al costado."><br><sub>Una sesión de playtest: se prueban las tareas en orden y cada resultado, con su nota, queda en la tarea.</sub></td>
<td width="50%"><img src="docs/images/es/decisions.png" alt="La bandeja de decisiones con una decisión a revertir, una pregunta abierta y una decisión sin revisar."><br><sub>Las decisiones que tomó el agente y las preguntas que te hizo, para revisarlas, revertirlas o responderlas en un lugar.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/es/dock.png" alt="El editor de Godot con una escena 2D y el dock Tablero a la derecha, con las tareas del hito por estado."><br><sub>El dock Tablero dentro de Godot: las tareas del hito, conectadas al hub del proyecto, sin salir del editor.</sub></td>
<td width="50%"><img src="docs/images/es/phone.png" alt="Dos teléfonos: a la izquierda el tablero en columna, a la derecha una tarea con su hito, prioridad y pasos."><br><sub>En el teléfono, con scompass serve --lan: el mismo tablero, para anotar o tildar desde el sillón.</sub></td>
</tr>
</table>

## Principios

1. **Los datos viven en git; la app es opcional.** Un archivo JSON por hito y por tarea, en una carpeta `compass/`. Si la app se rompe o no está instalada, todo se puede leer y editar a mano.
2. **Local primero.** El hub escucha en `127.0.0.1`. Nada sale de tu equipo salvo que lo subas a un remoto de git.
3. **Personas, agentes y el editor por igual.** Una UI web para las personas, una CLI con `--json` y un servidor MCP para los agentes, y un WebSocket que usa el dock de Godot para estar al día.
4. **Los tableros son tuyos.** Viven en tu carpeta de datos de usuario, no dentro del repo del proyecto, así un juego público puede tener su tablero privado (ver [Dónde viven los tableros](#dónde-viven-los-tableros)).

## Requisitos

- Linux o Windows 10/11, x64. Se desarrolla en Linux y se prueba también en Windows.
- Git.
- Godot 4.8, para el dock.
- Con el binario de la release, nada más: trae su propio Node. Con el paquete de npm (`.tgz`), Node.js 22 o más nuevo.
- Para el chat de la web (opcional): Claude Code instalado y con tu login (correr `claude` una vez), o Antigravity CLI (correr `agy` una vez y elegirlo en Ajustes).

## Instalación

Descargá la release más nueva de la [página de releases](https://github.com/dannroda/scope-compass/releases) (las pre-releases son versiones para probar, solo en el canal beta):

| Archivo | Qué es |
|---|---|
| `scompass-vX.Y.Z-linux-x64` | La CLI, el hub y la web para Linux, en un solo binario |
| `scompass-vX.Y.Z-windows-x64.exe` | Lo mismo para Windows |
| `scope-compass-addon-vX.Y.Z.zip` | El addon de Godot (el dock) |
| `SHA256SUMS` | Las sumas de los archivos de arriba |

Para comprobar la descarga: `sha256sum -c SHA256SUMS --ignore-missing` (en Windows, `Get-FileHash <archivo>` y comparar).

**Hub y CLI.** Poné el binario donde quieras y abrilo una vez (con doble clic abre el Inicio): anota su ruta, así el addon de Godot y `scompass mcp install` lo encuentran sin el `PATH`. Para escribir `scompass` en una terminal, ponelo en una carpeta del `PATH` con el nombre `scompass` (`scompass.exe` en Windows). Esa es la forma portable. Para instalarlo, corré el instalador desde el repo: baja la release más nueva, la verifica con `SHA256SUMS` y deja **Scope Compass** en el menú de aplicaciones o en el menú Inicio, que levanta el Inicio con ícono en la bandeja, sin permisos de administrador:

- Linux: `curl -fsSL https://raw.githubusercontent.com/dannroda/scope-compass/main/tools/install.sh | sh` (en `~/.local/bin/scompass`).
- Windows, en PowerShell: `irm https://raw.githubusercontent.com/dannroda/scope-compass/main/tools/install.ps1 | iex` (en `%LOCALAPPDATA%\Programs\scompass`, con esa carpeta en el `PATH` de tu usuario). Para desinstalarlo: `& ([scriptblock]::Create((irm https://raw.githubusercontent.com/dannroda/scope-compass/main/tools/install.ps1))) -Uninstall`.

Se corre una sola vez: después el binario se actualiza solo (ver **Actualizar**). Para instalar del canal beta (las pre-releases), con `SCOMPASS_CHANNEL` en `beta`: `curl -fsSL …/install.sh | SCOMPASS_CHANNEL=beta sh`, o `$env:SCOMPASS_CHANNEL = 'beta'; irm …/install.ps1 | iex`. Las notas de cada release traen los comandos. La primera vez que corre cada versión extrae su contenido (unos 30 MB) a `~/.cache/scope-compass/runtime/` (`%LOCALAPPDATA%\scope-compass\runtime\` en Windows).

**Addon de Godot.** Descomprimí el zip en la raíz del proyecto de Godot (crea `addons/scope_compass/`) y activá **Scope Compass** en Proyecto › Configuración del proyecto › Plugins. El dock encuentra el binario por la ruta que anotó o en el `PATH`; si no, indicala en Editor Settings › `scope_compass/scompass_path`. El addon es solo del editor: para que sus scripts no entren al juego exportado, agregá `addons/scope_compass/*` en Recursos › Filtros para excluir de cada preset de exportación (cada export avisa mientras falte).

**Actualizar.** `scompass upgrade` baja la release más nueva para tu plataforma, la verifica con `SHA256SUMS` y reemplaza el binario (`--check` solo dice si hay una). Las pre-releases llegan solo al canal beta: `scompass upgrade --channel beta` (se vuelve con `--channel stable`), y Editor Settings › `scope_compass/update_channel` para el addon. El Inicio lo consulta al arrancar (si no lo hizo en la última hora) y una vez por día; si hay una versión nueva, ofrece **Actualizar** arriba de la página y en la bandeja. **Buscar actualizaciones**, en la bandeja, consulta en el momento. El Inicio y los hubs que ya corren siguen con la versión anterior hasta reiniciarse (`scompass home restart`, o **Reiniciar Inicio**). El addon de Godot se actualiza solo: el dock ofrece la versión nueva y reinicia el editor (Editor Settings › `scope_compass/check_updates` lo apaga).

Los pasos completos, con el paquete de npm y lo propio de Windows, están en [`docs/instalar.md`](docs/instalar.md).

## Primeros pasos

- **Todos tus proyectos:** `scompass home --tray --open` (o **Scope Compass** en el menú, en Linux) abre el Inicio en el navegador. Desde ahí se agregan proyectos que ya existen o se crean nuevos con una plantilla.
- **Un proyecto:** en su carpeta, `scompass init --template juego` crea el tablero (plantillas: `juego`, `personal`, `vacio`, `clean-room`), o **Crear compass/** en el dock de Godot. Después, `scompass serve --open` o **Iniciar hub** en el dock.
- **Desde la terminal:** `scompass list`, `scompass add "Título" --milestone m00`, `scompass move <id> doing`. Con `--json`, la salida es para programas.
- **Agentes de IA (Claude Code, Antigravity y otros):** registrá el servidor MCP una vez para todos los proyectos con `scompass mcp install` (detecta Claude Code y Antigravity y los registra con la ruta entera; también acepta `claude`, `agy`, `--file <json>` para cualquier archivo `mcpServers`, o `scompass mcp config` para imprimir el bloque JSON). Para Claude Code también hay un plugin cuya skill manda al agente a la guía del tablero (`compass/AGENTS.md`): `/plugin marketplace add dannroda/scope-compass` y después `/plugin install scope-compass@scope-compass`. Sin el plugin, agregá al `AGENTS.md` o `CLAUDE.md` del proyecto: "El tablero de tareas se maneja con scompass; leé compass/AGENTS.md antes de tocarlo."
- **Desde el teléfono:** `scompass home --tray --lan`, o "Activar acceso en la red" en la bandeja. No hay login: cualquiera en esa red puede ver y editar, así que solo en una red de confianza. Ver [SECURITY.md](SECURITY.md).
- **Chat desde el teléfono:** en el Inicio de tu equipo, **Vincular teléfono** muestra un QR (sirve una vez y vence a los 5 minutos). Escanealo, poné un nombre y el tablero muestra el botón **Chat** en el teléfono. Para quitarlo, en el mismo diálogo o con `scompass devices rm <id>`. Anda en la red de casa; fuera de casa, más adelante, por Tailscale.

## Dónde viven los tableros

El tablero de un proyecto siempre se usa como `<proyecto>/compass`, pero por defecto es un enlace (symlink en Linux, junction en Windows) a una carpeta de tus datos de usuario:

- Linux: `~/.local/share/scope-compass/boards/<nombre>/`
- Windows: `%LOCALAPPDATA%\scope-compass\boards\<nombre>\`
- `SCOMPASS_BOARDS` la cambia.

El enlace se excluye en `.git/info/exclude` del proyecto, así que su repo no tiene ningún rastro. Para versionar los tableros, una de dos: hacer de la carpeta de tableros un repo de git antes de crear el primero (un repo para todos, cada tablero en una subcarpeta), o dejar que cada tablero tenga su propio `git init`. Otras opciones:

- `scompass init --in-project` deja el tablero dentro del proyecto, en el repo del proyecto.
- `git submodule add <url> compass` sirve para compartir un tablero con otras personas.
- `scompass board move` saca a la carpeta de tableros un tablero que estaba dentro del proyecto, con su historial; `scompass board link <nombre>` enlaza un tablero que ya existe (el de otro proyecto, uno suelto o uno clonado en otro equipo) y `scompass board list` los muestra. Lo mismo desde el Inicio (Agregar proyecto › Vincular tablero) y desde el dock de Godot. Para cambiar el tablero de un proyecto que ya tiene uno (por ejemplo, uno viejo dentro del proyecto por el del repo de tableros): `scompass board link <nombre> --replace` o el botón del tablero en el dock.
- Un tablero no necesita proyecto: los de la carpeta de tableros que ningún proyecto enlaza aparecen en el Inicio y se usan como cualquier otro. Se les asocia un proyecto desde su tarjeta, desde el aviso de su página o con `scompass board project <carpeta>`. Cualquier comando trabaja directo sobre un tablero con `--board <nombre>`, o con `--dir` a su carpeta.

## Documentación

| Qué | Dónde |
|---|---|
| Instalación y primer uso | [`docs/instalar.md`](docs/instalar.md) |
| Spec completa: formato de los datos, API, CLI, criterios de aceptación | [`docs/spec.md`](docs/spec.md) |
| Decisiones de diseño y por qué | [`docs/decisiones.md`](docs/decisiones.md) |
| Guía para agentes de IA que trabajan un tablero | [`addons/scope_compass/AGENTS.md`](addons/scope_compass/AGENTS.md) |
| El paquete del hub, su estructura y sus tests | [`hub/README.md`](hub/README.md) |
| JSON Schemas de los datos | [`schema/`](schema/) |
| Cambios de cada versión (en inglés) | [`CHANGELOG.md`](CHANGELOG.md) |
| Cómo contribuir (en inglés) | [`CONTRIBUTING.md`](CONTRIBUTING.md) |
| Seguridad (en inglés) | [`SECURITY.md`](SECURITY.md) |

## Licencia

[MIT](LICENSE). El addon de Godot trae su propia copia de la licencia.
