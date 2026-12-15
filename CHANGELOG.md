# Changelog

## Unreleased

- Local boards: `KANBAN_BACKEND=local`, `--local`, or `--remote` switch between the hosted Supabase backend and a local SQLite file (`~/.kanban/kanban.db`, or `KANBAN_DB`). Every command works the same way against both.
- Each saved board remembers its backend, so local and hosted boards can be mixed in one `~/.kanban/config.json`. Existing entries keep working and stay remote.
- Local boards never expire unless `--days` is passed; `--no-expiry` makes that explicit. Passwords are hashed with scrypt inside the database.
- Local `share` writes a read-only JSON snapshot to `~/.kanban/exports/<token>.json` instead of minting a URL; `--revoke` deletes it.
- `backend` is now reported by `create`, `login`, `boards` and `board`, and local URLs print as `kanban://local/<uuid>`.
- Local runs skip the update check, so they never touch the network.
- New `KANBAN_DB` and `KANBAN_BACKEND` environment variables.
- Requires Node 24+ (built-in `node:sqlite`).

## 0.1.0

First release.

- `login`, `logout`, `boards`, `use` — save and switch between boards in `~/.kanban/config.json`.
- `create`, `board`, `rename`, `password`, `share`, `delete` — board lifecycle, including read-only share links.
- `ls`, `add`, `mv`, `edit`, `rm` — cards, with resolution by uuid, uuid prefix or title.
- `columns`, `column add|rename|rm` — columns.
- `--json` on every command, with `{"error":{"code","message"}}` on stderr and exit codes `0/1/2/3/4`.
- `KANBAN_BOARD` and `KANBAN_PASSWORD` for non-interactive use; `KANBAN_SUPABASE_URL` and `KANBAN_SUPABASE_ANON_KEY` for self-hosting.
- Update notice on stderr, checked at most once a day, suppressed under `--json`, when stdout is not a TTY, or with `KANBAN_NO_UPDATE_CHECK=1`.
- Zero runtime dependencies.
