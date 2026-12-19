# kbplus CLI for agents

`npm i -g kanbanthing` provides the `kbplus` binary. Every command accepts `--json`, which prints exactly one JSON object to stdout and nothing else. All diagnostics, prompts and update notices go to stderr. Always pass `--json`.

## Non-interactive auth

There are no accounts. A board's uuid is the write capability; a password is an optional extra gate.

```sh
export KANBAN_BOARD="b77d8a21-d09a-44f8-950c-a557e830ceea"   # alias or uuid
export KANBAN_PASSWORD="s3cret"                              # omit if the board has none
kbplus ls --json
```

Both env vars override anything saved on disk, so an agent never needs `kbplus login`, never writes to `~/.kanban`, and never hits a prompt. `--board <alias|uuid>` does the same per command.

A board is served by the hosted Supabase backend or by a local SQLite file. Saved boards remember which one, so mixed setups just work; `KANBAN_BACKEND=local` (or `--local`) selects SQLite for new boards, and `--local`/`--remote` force it per command. Local boards are created with `kbplus create ... --local`, store data in `~/.kanban/kanban.db` (override with `KANBAN_DB`), never expire unless `--days` is passed, and never make a network request — the update check is skipped for them. `kbplus share` writes a JSON snapshot instead of minting a URL.

If a board needs a password and none is supplied, the CLI exits `3` rather than prompting when stdin is not a TTY. `kbplus delete` exits `2` rather than prompting when stdin is not a TTY and `--yes` is absent.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | success |
| 1 | runtime / network error |
| 2 | usage error — bad flags, ambiguous card or column match, refused confirmation |
| 3 | wrong or missing board password |
| 4 | board, card or column not found |

Errors in `--json` mode print to **stderr**:

```json
{"error":{"code":"wrong_password","message":"Wrong password for this board. Pass --password or set KANBAN_PASSWORD."}}
```

Codes you will see: `network`, `rpc_failed`, `rpc_status`, `invalid_column`, `invalid_card`, `usage`, `ambiguous`, `bad_date`, `no_board`, `not_found`, `card_not_found`, `column_not_found`, `wrong_password`, `password_required`, `confirm_required`, `cancelled`.

## `--json` response shapes

```jsonc
// kanban create <name>
{"id":"<uuid>","name":"CLI smoke test","alias":"cli-smoke-test","backend":"remote","url":"https://kanbanthing.com/board?id=<uuid>","columns":["Backlog","To Do","Doing","Done"]}
// local boards: "backend":"local" and "url":"kanban://local/<uuid>"

// kanban login <id|url>
{"ok":true,"alias":"smoke","id":"<uuid>","name":"CLI smoke test","backend":"remote","url":"https://kanbanthing.com/board?id=<uuid>"}

// kanban boards
{"boards":[{"alias":"smoke","id":"<uuid>","current":true,"backend":"remote","hasPassword":false}],"current":"smoke"}

// kanban use <alias>              {"ok":true,"current":"smoke","id":"<uuid>"}
// kanban logout [alias]           {"ok":true,"alias":"smoke"}

// kanban board
{"id":"<uuid>","name":"CLI smoke test","backend":"remote","createdAt":"2026-08-02T15:12:32.827251+00:00",
 "expiresAt":"2026-10-01T15:12:32.827251+00:00","requiresPassword":false,
 "url":"https://kanbanthing.com/board?id=<uuid>","cardCount":2,
 "columns":[{"id":"<uuid>","name":"Backlog","position":-1,"cardCount":0}]}
// local boards have "expiresAt":null unless --days was passed

// kanban ls [--column <name>] [--columns <a,b>] [--except <a,b>] [--match <text>] [--title-only|--desc-only] [--color <name|hex>] [--all]
{"cards":[{"id":"<uuid>","column_id":"<uuid>","title":"Write the README","description":null,
           "color":null,"due_date":"2026-08-05T00:00:00+00:00","position":0,
           "created_at":"2026-08-02T15:12:51.655568+00:00","column":"To Do"}]}

// kanban add | kanban mv | kanban edit
{"ok":true,"card":{"id":"<uuid>","column_id":"<uuid>","title":"Ship v0.1.0","description":"publish to npm",
                   "color":"#ff8800","due_date":null,"position":0,"column":"Done"}}

// kanban rm <card>                {"ok":true,"id":"<uuid>"}
// kanban show <card>              {"card":{"id":"<uuid>","column_id":"<uuid>","title":"Write the README","description":null,"color":null,"due_date":null,"position":0,"created_at":"...","column":"To Do"}}
// kanban columns                  {"columns":[{"id":"<uuid>","name":"To Do","position":0,"cardCount":1}]}
// kanban column add|rename        {"ok":true,"column":{"id":"<uuid>","name":"In Review","position":1}}
// kanban column rm <name>         {"ok":true,"id":"<uuid>"}
// kanban rename <name>            {"ok":true,"id":"<uuid>","name":"New name"}
// kanban password --set|--remove  {"ok":true,"id":"<uuid>","requiresPassword":true}
// kanban share                    {"token":"<uuid>","url":"https://kanbanthing.com/board?view=<uuid>"}
//                                 {"token":"<uuid>","url":"/Users/you/.kanban/exports/<uuid>.json"}  (local)
// kanban share --revoke           {"ok":true,"revoked":true}
// kanban delete --yes             {"ok":true,"id":"<uuid>"}
// kanban version                  {"version":"0.1.0"}
```

`ls` card objects are raw database rows plus a `column` name. Key order is not stable; read by key.

## Referring to cards and columns

- Card: full uuid, uuid prefix of 4+ characters, or exact case-insensitive title. Ambiguity is exit `2` with the candidates in the message — prefer uuids from a previous `ls --json`.
- Column: exact case-insensitive name, else a unique case-insensitive prefix.
- `--due`: `2026-08-14`, a full ISO timestamp, `today`, `tomorrow`, `+3d`, `+2w`.

## Recipes

**Create a board and seed columns**

```sh
BOARD=$(kanban create "Agent run $(date +%F)" --columns "To Do,Doing,Done" --days 7 --json | jq -r .id)
export KANBAN_BOARD="$BOARD"
```

**Seed several cards**

```sh
for title in "Read the spec" "Write the patch" "Run the tests"; do
  kanban add "$title" --column "To Do" --json > /dev/null
done
```

**List open work as JSON**

```sh
kbplus ls --json | jq '[.cards[] | select(.column != "Done") | {id, title, column, due_date}]'
```

**Add a card with a description and due date**

```sh
kbplus add "Cut the release" --column Doing --desc "tag, build, publish" --due +2d --json
```

**Move a card to Done by id**

```sh
ID=$(kanban ls --column Doing --json | jq -r '.cards[0].id')
kbplus mv "$ID" Done --json
```

**Export the whole board**

```sh
jq -n --argjson board "$(kanban board --json)" --argjson cards "$(kanban ls --all --json)" \
  '{board: $board, cards: $cards.cards}' > board-export.json
```

**Check a command succeeded**

```sh
if ! kanban add "New task" --json >/tmp/out.json 2>/tmp/err.json; then
  jq -r '.error.code' /tmp/err.json   # e.g. wrong_password
  exit 1
fi
```

## Notes

- The update check is suppressed under `--json`, whenever stdout is not a TTY, and for local boards, so it can never corrupt parsed output. `KANBAN_NO_UPDATE_CHECK=1` disables it outright.
- Hosted boards expire (1–60 days, set at create time) and are then deleted. Do not use one as durable storage. Local boards never expire unless you pass `--days`.
- `kbplus column rm` deletes the column's cards too.
- The board id grants write access to anyone who holds it. Do not paste board ids into shared logs.
- Remote/hosted usage works on Node 20+ (matching upstream). Local SQLite boards need Node 24+ (built-in `node:sqlite`) and a writable `~/.kanban` (or `KANBAN_CONFIG_DIR`). The SQLite file is `kanban.db` there; back it up by copying it while no command is running.
- Local boards are invisible to kanbanthing.com and to other machines. `kbplus share` exports a JSON snapshot instead of a URL.

## Upstream merge checklist

This fork (`main`) tracks upstream `origin/master` but adds `kbplus` branding and a local SQLite backend. Expect conflicts in `src/cli.ts`, `src/args.ts`, `src/config.ts`, command handlers, docs/package metadata, and committed `dist/`.

- **Merge upstream only on explicit request.** Never merge or sync `origin/master` automatically. Upstream may update infrequently; only when the user explicitly asks to work on a merge, run `git fetch origin && git merge origin/master`. Optional: `git config rerere.enabled true`.
- **Keep the store seam.** Add board capabilities to `src/store/types.ts` (`BoardStore`), then implement in `src/store/remote.ts` and `src/store/sqlite.ts`. Keep command handlers backend-agnostic; route backend selection through config/store only.
- **Preserve invariants.** `--json` => one JSON object to stdout only (diagnostics/errors to stderr). Exit codes stay `0/1/2/3/4`. Saved boards with no `backend` field mean `remote`. Local runs make no network requests (including update/share behavior).
- **Do not hand-merge `dist/`.** Resolve source conflicts, rebuild, then stage generated output: `npm run build && git add dist`.
- **Port API changes deliberately.** Map upstream remote/RPC changes into `src/store/remote.ts`; update `types.ts`/`sqlite.ts` when the feature should work for local boards too.
- **Verify before finishing.** `npm run typecheck && npm test && npm run build`. Smoke changed commands on both backends (`--local` and remote path), including `--json` and error exits.
- **Limit drift.** Keep `kbplus` naming/docs changes isolated to identity spots; upstream generic fixes when practical.
