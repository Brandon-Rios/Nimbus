# TypeScript development

All first-party server, browser, CLI, hook, computer agent and test modules live in `src/`. The TypeScript build tool lives in `tools/`. Third-party browser libraries stay in `public/vendor/`.

Nimbus runs on Node 22.13+ without runtime npm dependencies. Existing entry points, browser URLs and executable scripts use generated JavaScript. Keep these files in Git for installations that run directly from a checkout. GitHub treats them as generated through `.gitattributes`.

## Editing and testing

1. Run `npm ci` to install the pinned development tools.
2. Edit the source named in the generated file's banner. For example, edit `src/server.ts` for `server.js`, or `src/bin/nimbus.mts` for `bin/nimbus.mjs`. Use runtime extensions in imports and `import type` for type-only dependencies.
3. Run `npm run build` to type-check and regenerate the JavaScript. Commit source and output together. When deleting a module, remove both files.
4. Run `npm run typecheck` and `npm test`. For browser changes, also run `npm run smoke` with Chromium available. Set `CHROME` to the executable if needed.

The build maps paths under `src/` to the same paths at the repository root. It preserves shebangs and module imports. The type check compares outputs without writing them and reports stale, missing or orphaned JavaScript. CI runs the type checks and default test suite on pushes and pull requests.

## Type coverage

- `tsconfig.json` checks all source files. The migrated application still permits implicit `any` and nullable values under this configuration.
- `tsconfig.strict.json` adds strict checks for the build tool, core modules, selected browser modules, scripts and tests. Add new modules here when their dependencies also pass strict checking.
- `types/` holds shared contracts and compile-time tests. Validate external inputs at runtime before relying on their types.

The next strictness work is to type the database query results, HTTP payloads and browser state that flow through the largest modules. Narrow each boundary and move its consumers into the strict project as they pass.
