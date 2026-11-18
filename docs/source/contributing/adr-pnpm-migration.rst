ADR: Migrating from npm to pnpm
===============================

.. list-table::
   :widths: 20 80

   * - Status
     - Decided: **not migrated yet**. This page records why and how to do it
       when the trigger below is met.
   * - Scope
     - This repository and the parent BESSER repository, which builds this
       repository as a git submodule.

.. contents:: On this page
   :local:
   :depth: 2

Context
-------

Package management today
~~~~~~~~~~~~~~~~~~~~~~~~

* The repository is an npm workspaces monorepo (``workspaces`` in the root
  ``package.json``: ``packages/server``, ``packages/webapp``, ``packages/library``,
  ``packages/i18n``, ``packages/desktop``). There is one ``package-lock.json`` at
  the root, and the root ``package.json`` carries npm ``overrides`` (``semver``,
  ``postcss``, ``crypto-js``, ``minimatch``, ``brace-expansion``, ``underscore``).
* Node comes from ``.nvmrc`` (22). CI installs through the composite action
  ``.github/actions/setup`` (``actions/setup-node`` with ``cache: npm``, then
  ``npm ci --no-audit --no-fund``). ``desktop-release.yml`` runs its own
  ``npm ci``.
* Workspace packages depend on each other with ``"@besser/i18n": "*"``, which
  npm resolves to the local workspace package.

Who else installs this repository
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

* The parent BESSER repository vendors this repository as a git submodule
  (``besser/utilities/web_modeling_editor/frontend``). Its ``ci.yml`` has a
  ``frontend-build`` job that checks out the submodule, sets up Node with
  ``cache: npm`` and ``cache-dependency-path`` pointing at this repository's
  ``package-lock.json``, runs ``npm ci --no-audit --no-fund`` and then
  ``npm run build:webapp``. Changing the package manager here therefore breaks
  that job at the next submodule bump unless the parent is changed first or in
  step.
* The ``Dockerfile`` of this repository (``node:22-alpine`` builder) copies the
  whole tree, runs ``npm install --no-audit --no-fund`` (with retry flags and an
  optional ``NPM_STRICT_SSL`` build argument for TLS-inspecting proxies) and
  ``npm run build``, then copies ``build/`` into a second ``node:22-alpine``
  stage. The parent's ``docker-compose.yml`` builds the frontend image from the
  submodule directory with this Dockerfile.
* Developers run ``npm install`` and the root scripts documented in
  :doc:`development-workflow` and ``CONTRIBUTING.md``.

What relies on npm's hoisted layout
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

npm installs most dependencies flat in the root ``node_modules``. pnpm's default
is a strict, symlinked layout where a package only sees what it declares. The
following places assume the flat layout and would need attention:

* ``scripts/typecheck.mjs`` and ``scripts/lint-ratchet.mjs`` call
  ``node_modules/typescript/bin/tsc`` and ``node_modules/eslint/bin/eslint.js``
  by path from the repository root. Both must be declared as root
  ``devDependencies`` (they are today) for the path to exist under pnpm, or the
  scripts must resolve the binaries through ``require.resolve``.
* ``packages/webapp/vite.config.ts`` notes that ``vite-plugin-svgr`` and
  ``@tailwindcss/vite`` are hoisted to the root ``node_modules`` and casts their
  ``Plugin`` types because another vite copy is installed there. Both plugins
  are declared in ``packages/webapp/package.json``, so they resolve under pnpm;
  the cast and the multiple vite versions (webapp ``^7.1.5``, library ``7.3.7``,
  desktop ``^7.1.5``) must be re-checked, since pnpm would give each package its
  own copy.
* ``packages/server/webpack/webpack.config.js`` bundles ``@besser/wme`` from the
  library *source* through an alias
  (``../../library/lib/index.tsx``) and maps ``@`` to ``../../library/lib``. The
  library's own imports (React, Zustand, React Flow, Yjs, ...) are then resolved
  from the library's files, so the server package, which does not declare them,
  relies on npm finding them in the hoisted root. With pnpm they resolve through
  ``packages/library/node_modules``, which works only if the library declares
  every package its sources import. ``webpack`` itself, ``ts-loader`` and
  ``copy-webpack-plugin`` are resolved from the server package.
* ``packages/webapp/vite.config.ts`` and ``vitest.config.ts`` share
  ``packages/webapp/atAlias.ts``, which resolves ``@/x`` against the library's
  ``lib/`` for importers under ``packages/library/`` and against the webapp's
  ``src/`` otherwise. The aliases are path based (not ``node_modules`` based) and
  keep working, but ``@besser/wme`` is aliased to the library source, so
  Vite and Vitest also depend on the library's dependencies being resolvable
  from the library's directory.
* The ESLint configurations (``.eslintrc.js`` in the webapp and the server)
  ``require`` ``@typescript-eslint/*`` and ``eslint-plugin-react-hooks`` by
  name; those are root ``devDependencies`` today and are resolved from the
  config file's location.
* ``packages/desktop`` packages with electron-builder (``asar: true``,
  ``files`` limited to ``dist-electron``, ``dist-webapp``, ``static``). Native
  and Electron tooling is the usual casualty of symlinked ``node_modules``;
  pnpm needs ``node-linker=hoisted`` (or an ``electron-builder`` check) for
  ``npm run dist --workspace=@besser/desktop``.
* ``.github/workflows/ci.yml`` runs ``npx playwright install --with-deps
  chromium`` and several ``npm run ... --workspace=...`` commands. The latter
  become ``pnpm --filter`` invocations. Note that the library package is named
  ``@besser/wme``, so a filter by directory is safer than by name.
* ``package.json`` ``overrides`` becomes ``pnpm.overrides`` (or
  ``pnpm-workspace.yaml`` ``overrides``), and ``"@besser/i18n": "*"`` should
  become ``"workspace:*"``.
* Documentation (``CLAUDE.md``, ``CONTRIBUTING.md``,
  :doc:`development-workflow`, :doc:`codebase-guide`) and the parent repository's
  ``contributor_guide.rst`` quote ``npm`` commands.

Decision
--------

We do **not** migrate to pnpm now.

* npm works for every consumer today (developers, CI here, the parent's
  ``frontend-build`` job, the Docker image, the desktop release) and the lockfile
  is already reproducible with ``npm ci``.
* The migration touches two repositories whose CI is coupled through the
  submodule pin, plus the desktop packaging, for a gain that is mainly install
  speed, disk use and protection from undeclared (phantom) dependencies. The
  third one is real: the hoisting assumptions listed above are exactly the
  undeclared dependencies pnpm would surface.
* Dependency updates are handled by Renovate (see ``renovate.json``), which
  supports both managers, so the choice can be deferred without blocking it.

Revisit when one of these holds: CI installs become a bottleneck, a phantom
dependency causes a production break, or the parent repository changes how it
builds the frontend anyway.

Migration plan
--------------

Do the work on a branch of this repository first (steps 1 to 6), then change the
parent (steps 7 and 8). The parent keeps working with ``npm ci`` against any
submodule pin whose commit still has ``package-lock.json``, so the order below
keeps both repositories green at every point.

1. **Make the hoisting assumptions explicit, still on npm.** In a PR that does
   not change the package manager: declare every dependency each package imports
   in that package's own ``package.json`` (the library's runtime dependencies,
   which the server's webpack build also needs, and so on); make
   ``scripts/typecheck.mjs`` and ``scripts/lint-ratchet.mjs`` resolve binaries
   with ``require.resolve``; change ``"@besser/i18n": "*"`` to ``"workspace:*"``
   only in the pnpm PR. A dry run with ``npm install --install-strategy=nested`` is a cheap way to find
   remaining phantom dependencies, since it removes the hoisting.
2. **Add pnpm.** Add ``"packageManager": "pnpm@<version>"`` to the root
   ``package.json`` (pin an exact version and enable it with ``corepack
   enable``), a ``pnpm-workspace.yaml`` listing the five ``packages/*``
   directories, and move ``overrides`` to ``pnpm.overrides``. Run ``pnpm import``
   to seed ``pnpm-lock.yaml`` from ``package-lock.json`` so resolved versions
   do not drift, then ``pnpm install``.
3. **Choose the linker.** Start with a ``.npmrc`` of ``node-linker=hoisted`` (a
   flat layout like npm's), which keeps the server webpack build, Vite and
   electron-builder behaving as today. Move to the default isolated layout later,
   as its own PR, once step 1 has made every dependency explicit.
4. **Convert the commands.** Replace ``npm run x --workspace=<name>`` with
   ``pnpm --filter <name> run x`` (the library is ``@besser/wme``), the
   ``concurrently`` scripts that call ``npm run``, ``npx playwright`` with
   ``pnpm exec playwright``, and the ``update`` script (``ncu``) as needed.
   Keep ``npm run <script>`` working for muscle memory only if it costs nothing;
   otherwise update the documentation listed in the context section.
5. **Update CI in this repository.** In ``.github/actions/setup``, add
   ``pnpm/action-setup`` (pinned to a commit SHA like the other actions), set
   ``cache: pnpm`` on ``actions/setup-node`` and install with ``pnpm install
   --frozen-lockfile``. Do the same in ``desktop-release.yml``. Verify the full
   suite: lint, ``lint:ratchet``, prettier, ``check:file-size``, typecheck,
   unit tests of every package, ``build``, the library build, i18n checks, the
   e2e job and the desktop job (including ``npm run dist`` on a branch with the
   release workflow in dry-run mode).
6. **Update the Dockerfile.** Replace the ``npm config`` and ``npm install`` lines
   by ``corepack enable``, ``pnpm install --frozen-lockfile`` (with the
   registry retry settings in ``.npmrc`` and the strict-SSL switch mapped to
   ``strict-ssl``) and ``pnpm run build``. Build the image once and diff the
   ``build/`` output against the npm build. Switching ``npm install`` to a
   frozen install also makes the image reproducible, which today it is not.
7. **Land it, then bump the parent.** Merge steps 1 to 6 here (the lockfile
   switches in one commit: delete ``package-lock.json``, add ``pnpm-lock.yaml``).
   In the parent repository, change the ``frontend-build`` job in the same PR
   that bumps the submodule pin: ``cache: pnpm`` with ``cache-dependency-path``
   ``.../frontend/pnpm-lock.yaml``, ``pnpm/action-setup``, ``pnpm install
   --frozen-lockfile`` and ``pnpm run build:webapp``. Until that PR merges the
   parent must not move its pin past the commit that removes
   ``package-lock.json``.
8. **Finish.** Update ``contributor_guide.rst`` in the parent,
   ``CONTRIBUTING.md``, ``CLAUDE.md`` and the pages of this documentation.
   Renovate (``renovate.json``) detects the new lockfile by itself.

Risks
-----

* **Phantom dependencies** surface as build or runtime failures after the
  switch. Mitigation: steps 1 and 3 (hoisted linker first, isolated later).
* **Desktop packaging** (electron-builder, native modules, ``asar``) may break
  with symlinked packages. Mitigation: ``node-linker=hoisted``, a
  release-workflow dry run before merging.
* **Coupled repositories.** A submodule pin ahead of the parent's CI change
  fails ``frontend-build``. Mitigation: the ordering in step 7, with the parent
  PR prepared before this repository's change is tagged.
* **Version drift** when generating the lockfile. Mitigation: ``pnpm import``
  and a comparison of the resolved versions of the direct dependencies before
  and after.
* **Contributor friction**: local ``node_modules`` and muscle memory. Mitigation:
  ``corepack`` via ``packageManager``, a note in ``CONTRIBUTING.md`` and a
  ``preinstall`` check that fails fast when ``npm install`` is used.
* **Docker build** time and layer caching differ; the ``NPM_STRICT_SSL``
  workaround must be kept working for users behind TLS-inspecting proxies.

Rollback
--------

The migration is reversible because it is concentrated in a few files.

* Before step 7 (parent not yet changed): revert the merge commit in this
  repository. ``package-lock.json`` comes back with it and every consumer is on
  npm again. Keep the revert ready as a single ``git revert -m 1 <merge>``.
* After step 7: revert the parent's pin bump to the last commit that still has
  ``package-lock.json`` (the parent's ``frontend-build`` then passes unchanged),
  and revert the parent CI change with it. Then revert here.
* Throughout, keep ``package-lock.json`` in the history of the commit that
  removed it, so ``git checkout <commit>^ -- package-lock.json`` restores it, and
  do not delete the old lockfile from release branches or tags that CI or
  deployments build from.
