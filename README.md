# EVMarg

Find EV charging stations. The website is in `web/`, the API and the `evmarg` command are in `api/`,
and the whole-product tests are in `e2e/`. Requirements, design and architecture are in `docs/`.

## Set up (Windows, Git Bash)

You need Node 24.11 or later (24.x), Git, and PostgreSQL 18 running on this computer. Run everything
from the repository root.

```bash
git config core.autocrlf false    # files keep LF line endings
npm ci
"/c/Program Files/PostgreSQL/18/bin/createdb.exe" -U postgres evmarg_dev
"/c/Program Files/PostgreSQL/18/bin/createdb.exe" -U postgres evmarg_test
cp .env.example .env
```

`createdb` asks for the password of the local `postgres` user. Open `.env` yourself and fill in
`DATABASE_URL` and `TEST_DATABASE_URL`. Never commit or share that file. Then:

```bash
npm run db:migrate
npm run db:seed:reference
npx playwright install chromium firefox webkit
```

To see the map on this computer, put a region file in `web/.tiles/`. It is not kept in git.

## Each day

| Command                                       | What it does                                                               |
| --------------------------------------------- | -------------------------------------------------------------------------- |
| `npm run dev`                                 | Site on http://localhost:5173, API on http://localhost:3000                |
| `npm run dev:mocks`                           | Site only, in Vite's `mocks` mode, for work without a database             |
| `npm run evmarg -- <command>`                 | A maintainer command                                                       |
| `npm run lint`, `npm run format`              | ESLint, Prettier and line endings. `format` repairs what Prettier can      |
| `npm run typecheck`                           | TypeScript in every folder                                                 |
| `npm test`                                    | All unit, API and import tests. Needs `TEST_DATABASE_URL`                  |
| `npm run test:unit`                           | Only the tests that need no database                                       |
| `npm run test:migrations`                     | Every migration up, down and up again, on the test database                |
| `npm run test:contract`                       | The contract is valid, its types are current, and the API's answers fit it |
| `npm run test:e2e`, `test:speed`, `test:load` | Browser, speed and load tests                                              |
| `npm run build`                               | `api/dist/` and `web/dist/`                                                |
| `npm run contract:types`                      | Makes the types again after `api-contract.yaml` changes                    |
| `npm run release:build`                       | Packs a built, committed version for the server                            |

A command whose work is not finished prints `NOT BUILT YET` and fails.

## Where new code goes

| Adding         | Where                                                                                              |
| -------------- | -------------------------------------------------------------------------------------------------- |
| An API route   | `api/src/http/`, from `buildApp` in `index.ts`                                                     |
| A command      | `api/src/cli/`, from `addCommands`. The import: `api/src/import/`, from `addImportCommand`         |
| An exit code   | Throw `CommandError` from `api/src/command.ts`                                                     |
| A migration    | `api/migrations/<number>_<name>.sql`, with `-- Up Migration` and `-- Down Migration`               |
| Contract types | Import from `contract/types.ts` in `api/src/` or `web/src/`. The API also has `openapi.json` there |
| Interface text | `web/src/i18n/en/<page>.json` and `hi-test/<page>.json`. See the naming rule below                 |
| A page         | `web/src/pages/<name>/`                                                                            |

**Interface text (AC-44).** Lint refuses text in the `.vue` and `.ts` files of `web/src/`, except in
`i18n/`, `contract/`, `mocks/` and tests. When a property or variable holds text, end its name in a
word such as `text`, `label`, `title` or `message` (`buttonText`, `empty-message`), so that lint also
sees single words there. End the names of class lists in `class`. The top of
`scripts/lint/no-text-in-components.ts` has the full list, what lint cannot see, and what to write
instead when it refuses valid code.

**Missing `await`.** Lint reports it in `.ts` files and in the scripts of `.vue` files, but not in
their templates, such as `@click="save()"`.

Test files sit beside the code and their names choose how they run:

| Name                  | Runs in                                             |
| --------------------- | --------------------------------------------------- |
| `*.test.ts`           | `npm test`, without a database                      |
| `*.db.test.ts`        | `npm test`, with the test database already migrated |
| `*.contract.test.ts`  | `npm run test:contract`, with the same database     |
| `e2e/tests/*.spec.ts` | `npm run test:e2e`                                  |

All packages are already installed. `js-beautify` is held at 1.14.8 in `package.json`, because later
1.x versions bring packages with known security problems. Only the tests use it.
