# kanbanthing

Drive a [KanbanThing](https://www.kanbanthing.com) board from your terminal — for humans, and for AI agents that need a shared task board.

Zero runtime dependencies. Boards can live on the hosted Supabase backend (the default) or in a local SQLite file that never touches the network.

## Install

```sh
npm i -g kanbanthing     # installs the `kbplus` binary
npx --package=kanbanthing kbplus board    # or run it without installing
```

Requires Node 20 or newer. Local SQLite boards (`--local`, `KANBAN_BACKEND=local`, or a saved local board) require Node 24+ because they use the built-in `node:sqlite` module.

To work on the CLI itself:

```sh
git clone https://github.com/tronschell/kanban-cli.git
cd kanban-cli && npm install && npm run build
node dist/cli.js help
```

## 60-second quickstart

```sh
kbplus create "Sprint 12" --columns "To Do,Doing,Done"
kbplus add "Write the migration" --due +3d
kbplus add "Review PR 41" --column Doing
kbplus ls
kbplus mv "Review PR 41" Done
kbplus share
```

`create` saves the new board and makes it current, so every later command targets it. To pick up a board you made in the browser:

```sh
kbplus login https://kanbanthing.com/board?id=<uuid>
```

To keep everything on your own machine instead:

```sh
export KANBAN_BACKEND=local        # or pass --local to any command
kbplus create "Notes" --columns "To Do,Doing,Done"
```

That board lives in `~/.kanban/kanban.db` and never makes a network request. See [Local boards](#local-boards).

## Commands

| Command | What it does |
| --- | --- |
| `kbplus login <board-id\|board-url> [--alias <name>] [--password <pw>]` | Verify and save a board's credentials. |
| `kbplus logout [alias]` | Forget a saved board (defaults to the current one). |
| `kbplus boards` | List saved boards; `*` marks the current one. |
| `kbplus use <alias>` | Make a saved board current. |
| `kbplus create <name> [--columns "To Do,Doing,Done"] [--days 60\|--no-expiry] [--password <pw>] [--alias <name>]` | Create a board and save it. |
| `kbplus board` | Show name, expiry, columns and card counts. |
| `kbplus ls [--column <name>] [--columns <a,b>] [--except <a,b>] [--match <text>] [--title-only\|--desc-only] [--color <name\|hex>] [--all]` | List cards grouped by column. Select/exclude columns and filter by text/color; `--all` shows empty columns. |
| `kbplus add <title> [--column <name>] [--desc <text>] [--due <date>] [--color <hex>]` | Append a card. |
| `kbplus mv <card> <column> [--position <n>]` | Move a card; without `--position` it appends. |
| `kbplus edit <card> [--title <t>] [--desc <d>] [--due <date>] [--color <c>]` | Change a card. |
| `kbplus rm <card>` | Delete a card. |
| `kbplus show <card>` | Show full details for one card. |
| `kbplus columns` | List columns with card counts. |
| `kbplus column add <name> [--position <n>]` | Add a column. |
| `kbplus column rename <name> <new>` | Rename a column. |
| `kbplus column rm <name>` | Delete a column **and its cards**. |
| `kbplus rename <name>` | Rename the board. |
| `kbplus password [--set <pw>] [--remove]` | Set or remove the board password. |
| `kbplus share [--revoke]` | Print or rotate the read-only share link (a JSON export for local boards). |
| `kbplus delete [--yes]` | Permanently delete the board. |
| `kbplus version` | Print the installed version. |
| `kbplus help [command]` | Help, overall or for one command. |

Global flags: `--json`, `--board <alias|uuid>`, `--local`, `--remote`, `--no-color`, `--help`, `--version`.

### Referring to things

- **Cards** resolve by full uuid, by uuid prefix of 4+ characters, or by exact case-insensitive title. Ambiguous matches are an error listing the candidates.
- **Columns** resolve by exact case-insensitive name, else by a unique case-insensitive prefix.
- **Dates** (`--due`) accept `2026-08-14`, a full ISO timestamp, `today`, `tomorrow`, `+3d` or `+2w`. Pass an empty value (`--due ""`) to clear.
- **`add`** appends to the first column after Backlog unless you pass `--column`.

### Which board a command targets

1. `--board <alias|uuid>`
2. `KANBAN_BOARD` (alias or uuid)
3. the `current` alias in `~/.kanban/config.json`

`KANBAN_PASSWORD` overrides the stored password for that run.

Each saved board remembers its backend, so local and hosted boards can be mixed freely. The backend is picked like this:

1. `--local` / `--remote` on the command line
2. the `backend` field of the saved board
3. `KANBAN_BACKEND`
4. `remote`

Boards saved before local support existed have no `backend` field and stay remote.

## Local boards

`KANBAN_BACKEND=local` (or `--local`) makes `create` and `login` use SQLite instead of Supabase. Everything else works unchanged:

```sh
kbplus create "Notes" --columns "To Do,Doing,Done"   # --local implied by the env var
kbplus add "Buy milk"
kbplus ls --json
kbplus share                                          # writes a JSON snapshot, prints its path
```

- **Storage**: one file, `~/.kanban/kanban.db` by default (`KANBAN_DB` or `KANBAN_CONFIG_DIR` move it). WAL mode, foreign keys on, directory `0700`, file `0600`.
- **No expiry**: local boards never expire unless you pass `--days N`. `--no-expiry` is the explicit form.
- **Passwords** are hashed with scrypt and a per-board salt inside the database; the plaintext is never stored there. The CLI still keeps the password in `config.json` so it can re-send it, exactly as it does for hosted boards.
- **URLs** print as `kanban://local/<uuid>` because there is no server to open them on.
- **Sharing**: with no server there is no share link. `kbplus share` writes a read-only JSON snapshot to `~/.kanban/exports/<token>.json` and prints the path; `kbplus share --revoke` deletes it.
- **Offline**: local runs skip the update check, so no request leaves the machine.
- **Backup**: copy `kanban.db` while no command is running (or use `sqlite3 kanban.db ".backup backup.db"`).

Local and hosted boards are separate worlds — a local uuid does not exist on kanbanthing.com, and a hosted uuid cannot be opened from `kanban.db`.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `KANBAN_BOARD` | Board alias or uuid to target, overriding the saved current board. |
| `KANBAN_PASSWORD` | Board password, overriding the stored one. Useful in CI. |
| `KANBAN_CONFIG_DIR` | Where credentials live. Default `~/.kanban`. |
| `KANBAN_NO_UPDATE_CHECK` | Set to `1` to disable the update check entirely. |
| `KANBAN_BACKEND` | `remote` (default) or `local` for boards created or logged in from now on. |
| `KANBAN_DB` | Path to the local SQLite file. Default `~/.kanban/kanban.db`. |
| `NO_COLOR` | Standard opt-out; disables ANSI colour. |
| `KANBAN_SUPABASE_URL` | Point the CLI at your own Supabase project. |
| `KANBAN_SUPABASE_ANON_KEY` | Anon key for that project. |

## Exit codes

| Code | Meaning |
| --- | --- |
| `0` | Success. |
| `1` | Runtime or network error. |
| `2` | Usage error (bad flags, ambiguous match, refused confirmation). |
| `3` | Auth failure — wrong or missing board password. |
| `4` | Not found — board, card or column. |

## JSON mode

`--json` works on every command. It prints exactly one JSON object to stdout and nothing else; diagnostics always go to stderr. Errors print `{"error":{"code":"...","message":"..."}}` to stderr and set the exit code above.

```sh
kbplus ls --json | jq '.cards[] | select(.column == "Doing") | .title'
```

See [AGENTS.md](AGENTS.md) for the response shapes and non-interactive recipes.

## Security

Read this before putting anything sensitive on a board.

- **The board id is the capability.** KanbanThing has no user accounts. Anyone holding a board's uuid can read and write it unless the board has a password. Treat board ids like secrets.
- **A board password is checked against a hash server-side** on hosted boards (bcrypt) and locally (scrypt), which means the client must send the plaintext on every call. The CLI therefore stores your password **in plaintext** in `~/.kanban/config.json` — the same tradeoff the web app makes with `localStorage`. If that is not acceptable, omit `--password`, leave nothing stored, and pass `KANBAN_PASSWORD` per invocation instead.
- The config directory is created with mode `0o700` and the file with `0o600`. Those modes are no-ops on Windows; on Windows the file is protected only by your user profile's ACL.
- The local database is created with mode `0o600` in the same directory. Anyone who can read the file can read every local board.
- The CLI never prints your stored password or the Supabase anon key. The anon key is public by design — it already ships to every browser that loads the site.
- `kbplus share` mints a **read-only** token. Anyone with that link can read the board but cannot change it. `kbplus share --revoke` invalidates it. Locally the "link" is a snapshot file with the same shape.
- Hosted boards expire automatically (`--days`, 1–60, clamped server-side) and are deleted after expiry. Local boards never expire unless you ask them to.

## Update check

After a successful command the CLI may fetch `https://kanbanthing.com/api/cli/version?v=<your version>` and cache the answer in `~/.kanban/update.json` for 24 hours. If a newer version exists it prints one dim line to **stderr**; it never changes the exit code, never delays your output, and fails silently when offline (2-second timeout).

The request sends only your installed version number — no board ids, no board contents, no identifiers.

It is skipped entirely when `--json` is set, when stdout is not a TTY (so scripts and agents never see it), when the board is local, or when `KANBAN_NO_UPDATE_CHECK=1`.

**The CLI never updates itself.** It only tells you a newer version exists; npm is the delivery channel. Run `npm i -g kanbanthing` yourself.

## Self-hosting

Point the CLI at your own Supabase project running the same schema:

```sh
export KANBAN_SUPABASE_URL="https://yourproject.supabase.co"
export KANBAN_SUPABASE_ANON_KEY="your-anon-key"
```

That is for hosted-style boards shared with the web app. For a purely local board, set `KANBAN_BACKEND=local` instead — no project, key or network needed.

## Development

Node 24 is required for development in this repo (to build/test the local SQLite backend). The repo ships an `.nvmrc` (`24`), so with nvm:

```sh
nvm use            # picks up .nvmrc
npm install
npm run build      # tsc -> dist/
npm run typecheck
npm test           # vitest
```

## License

MIT © Tron Schell
