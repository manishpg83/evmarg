# Interface text

Each folder is a language and each file belongs to one page or part. `index.ts` explains how they are
loaded.

## Text that is not checked yet (`hi-test`)

Hindi may reach drivers only after a native speaker has checked it (Q-12). Folders whose name ends in
`-test` hold unchecked text, for the layout tests of AC-70. A build leaves them out unless this
variable is set while it runs:

```bash
VITE_TEST_LANGUAGES=on npm run build    # staging and browser tests only
npm run build                           # production: never set the variable
```

| Where                                | Hindi test text                             |
| ------------------------------------ | ------------------------------------------- |
| `npm run dev`, `dev:mocks`, `vitest` | Always there                                |
| A build with the variable            | There. Open any page with `?lang=hi-test`   |
| A build without it                   | Not in the files, and `?lang=` does nothing |

The choice of `?lang=` lasts until the tab is closed. `?lang=en` goes back to English.

The variable is read when the site is built, not when it is served, so staging with Hindi needs its
own build. That build must not go to production. To check a build, search it for the folder name:

```bash
grep -rl 'hi-test' web/dist && echo 'Has unchecked text: not for production'
```

When the Hindi text has been checked, put it in a folder named `hi`.
