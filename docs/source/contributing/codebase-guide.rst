Understanding the Codebase
==========================

This guide explains the internal structure of each package so you know where
to find things and where your changes should go.


Library Package (``packages/library``)
--------------------------------------

The editor library is the core modeling engine. Built on React Flow + Zustand,
it is published as ``@besser/wme`` on npm. The webapp embeds it, but external
applications can use it directly.

.. code-block:: text

   packages/library/lib/
   ├── besser-editor.tsx        # Public API (BesserEditor class)
   ├── index.tsx                # npm entry point — re-exports public types
   ├── nodes/                   # React Flow node components per diagram
   │   ├── classDiagram/        #   Class, AbstractClass, Interface, Enumeration, OCL
   │   ├── objectDiagram/       #   Object instances, links
   │   ├── stateMachineDiagram/ #   States, transitions, initial/final nodes
   │   ├── agentDiagram/        #   Agent states, intents, transitions
   │   ├── nnDiagram/           #   NN container, layers, references
   │   ├── userDiagram/         #   User-modelling nodes
   │   ├── bpmn/                #   BPMN tasks, events, gateways, pools/lanes
   │   ├── flowchart/           #   Flowchart shapes
   │   └── common/              #   Shared node wrappers / handles
   ├── edges/                   # React Flow edge renderers and connection logic
   │   ├── edgeTypes/           #   ClassDiagramEdge, StateMachineDiagramEdge, …
   │   ├── EdgeProps.ts         #   Shared edge data types
   │   └── Connection.ts        #   Routing helpers
   ├── components/
   │   ├── inspectors/          # Property panels per diagram type
   │   ├── popovers/            # PopoverManager + per-edge popovers
   │   ├── svgs/                # Palette preview SVGs
   │   ├── toolbars/            # Node / canvas toolbars
   │   └── ui/                  # Shared inputs, dividers, dropdowns
   ├── store/                   # Zustand stores
   │   ├── diagramStore.ts      #   Nodes / edges / selection (Yjs-backed)
   │   ├── metadataStore.ts     #   Diagram name, type, mode, view
   │   ├── popoverStore.ts      #   Active popover / inspector state
   │   ├── assessmentSelectionStore.ts
   │   ├── alignmentGuidesStore.ts
   │   └── context.tsx          #   React context providers + hooks
   ├── services/                # Domain logic (NO UI)
   │   ├── diagramBridge.ts     #   Cross-diagram data sharing
   │   ├── settingsService.ts   #   Application settings
   │   ├── errors.ts            #   BesserError broadcast channel
   │   └── userMetaModel/       #   User-Diagram reference metamodel
   ├── sync/                    # Yjs collaboration adapter
   ├── types/                   # DiagramType + per-node data shapes
   ├── utils/                   # Pure utility functions
   │   ├── versionConverter.ts  #   v3 → v4 migrator
   │   ├── autoLayout.ts        #   ELK auto-layout (editor.autoLayout / layoutModel)
   │   ├── helpers.ts           #   React Flow / B-UML adapters
   │   ├── classifierMemberDisplay.ts
   │   ├── multiplicity.ts
   │   ├── typeNormalization.ts
   │   └── layoutUtils.ts
   ├── hooks/                   # React hooks (useConnect, useEdges, …)
   ├── App.tsx                  # Top-level React Flow root
   └── constants.ts             # Layout constants, palette sizes, grid snap

Translation *strings* for both packages live outside the workspaces, in
``packages/i18n/<locale>/{editor,webapp}.json`` (``en``, ``lb``, ``de``, ``fr``,
``es``, ``ca``). English is the source of truth and the runtime fallback.

**Key patterns:**

- Each diagram folder contains the node components plus an ``index.ts`` that
  registers them under their v4 ``node.type`` strings. Edge renderers live in
  ``edges/edgeTypes/``. Inspector panels live in
  ``components/inspectors/<diagramType>/``.
- The library uses Zustand for state management, not Redux. Stores are created
  in ``store/`` and consumed via the context hooks in ``store/context.tsx``.
- The public API (``besser-editor.tsx`` + ``index.tsx``) is the ONLY stable
  interface. Internal modules can change without notice.


Web Application (``packages/webapp``)
--------------------------------------

The webapp is the React SPA deployed at editor.besser-pearl.org. It embeds
the editor and adds project management, the AI assistant, code generation, and
deployment.

.. code-block:: text

   packages/webapp/src/main/
   ├── app/                        # Application shell
   │   ├── application.tsx         #   Root component (routing, modals, layout)
   │   ├── shell/                  #   Top bar, sidebar, menus
   │   │   ├── WorkspaceTopBar.tsx #     File, Generate, Deploy, Quality Check, Help
   │   │   ├── WorkspaceSidebar.tsx#     Diagram type navigation + settings
   │   │   ├── WorkspaceShell.tsx  #     Layout container
   │   │   └── menus/             #     Individual menu components
   │   │       ├── FileMenu.tsx
   │   │       ├── GenerateMenu.tsx
   │   │       ├── DeployMenu.tsx
   │   │       ├── QualityCheckMenu.tsx
   │   │       ├── HelpMenu.tsx    #     Help, with the Community links
   │   │       ├── MoreMenu.tsx    #     Deploy, Help and utilities on phones
   │   │       └── TopBarUtilities.tsx  # Theme, Star, GitHub
   │   ├── store/                  #   Redux store
   │   │   ├── workspaceSlice.ts   #     Unified project + diagram state
   │   │   ├── errorManagementSlice.ts
   │   │   └── (specDrivenSlice lives in features/spec-driven/state)
   │   └── hooks/                  #   App-level React hooks
   ├── features/                   # Feature modules (one folder per feature)
   │   ├── editors/                #   Editor wrappers + diagram tab strip
   │   │   ├── uml/BesserEditorComponent.tsx  # Main editor wrapper
   │   │   ├── gui/                #     GrapesJS GUI editor
   │   │   ├── quantum/            #     Quantum circuit editor
   │   │   └── user-profile-form/  #     Form-based user-profile creator
   │   ├── project/                #   Project hub, settings, templates
   │   ├── generation/             #   Code generation dialogs and logic
   │   ├── deploy/                 #   Render deployment
   │   ├── github/                 #   GitHub sign-in, repo storage, push
   │   ├── import/                 #   Import dialogs (file, image, KG, BPMN XML)
   │   ├── export/                 #   Export dialogs (BUML, JSON, SVG, PNG, PDF)
   │   ├── agent-config/           #   Agent-specific configuration
   │   ├── assistant/              #   AI assistant (WebSocket client, converters)
   │   └── spec-driven/            #   Spec-Driven Agent runs (HTTP + SSE)
   ├── shared/                     # Cross-feature shared code
   │   ├── types/project.ts        #   BesserProject, ProjectDiagram types
   │   ├── constants/constant.ts   #   Environment variables, URLs, storage keys
   │   ├── perspectives.ts         #   Diagram-visibility presets
   │   ├── services/               #   Storage, validation, analytics, SSE,
   │   │   │                       #   telemetry, llmKeyStorage, confirm
   │   │   ├── errors/             #   reportError: error toast + Sentry
   │   │   └── storage/            #   The only Web Storage access: projects,
   │   │                           #   GitHub, assistant, preferences
   │   ├── components/             #   Reusable UI, incl. byok/LlmKeyDialog
   │   ├── hooks/                  #   Shared React hooks
   │   ├── dialogs/                #   Shared dialog components
   │   ├── i18n/                   #   react-i18next setup + language list
   │   ├── api/                    #   ApiClient (centralised fetch wrapper)
   │   └── utils/                  #   Pure utility functions
   └── templates/                  # Starter project templates

**Key patterns:**

- ``app/`` contains the shell (layout, menus, store). This is the entry point.
- ``features/`` follows the feature-folder pattern — each feature owns its
  components, hooks, and logic. Each feature's ``index.ts`` is its public API:
  other features import it only through that index, never its internals.
- ``shared/`` contains code used by multiple features. If you need something
  in two features, move it here. ``shared/`` never imports from ``app/`` or
  ``features/``.
- ESLint (``no-restricted-imports`` in ``packages/webapp/.eslintrc.js``)
  enforces both rules as errors.
- Browser storage is read and written only through the typed modules in
  ``shared/services/storage/``, ``shared/services/llmKeyStorage.ts`` and
  ``features/spec-driven/storage.ts``; every key is a constant in
  ``constant.ts``. ESLint rejects ``localStorage`` / ``sessionStorage``
  (including ``window.localStorage``, casts and aliases) anywhere else in
  ``src/`` outside tests.
- A failure the user should see is reported with ``reportError()`` from
  ``shared/services/errors/reportError.ts``: the error toast, plus the caught
  error to Sentry when ``SENTRY_DSN`` is set and the user accepted analytics.
  Offline, aborted and 4xx failures are not sent, and every Sentry event is
  reduced to the error type, HTTP status and stack (no messages). The message of
  a failed request comes from ``describeRequestFailure(error)`` in the same
  folder: plain words and a next step, with the server's text under "Details". A
  notice uses
  ``globalAlert()`` (the confirm dialog with one button). ESLint rejects
  ``toast.error(``, an error ``toast.update(`` (use the ``updateToast``
  option) and ``alert(`` anywhere else in ``src/`` outside tests.
- The single ``workspaceSlice.ts`` manages all project and diagram state.
  There are no separate project/diagram slices.
- Menu components (``app/shell/menus/``) are where top-bar actions are defined.

Where the database import lives
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

The path from an existing database or ``.sql`` file to a class diagram, a trace
and Component diagrams (user guide: :doc:`../user-guide/import-database`) spans
the editor and the BESSER backend. Read the backend page first: the mapping
rules, the round-trip check and the trace are built there (``besser/BUML/notations/db_to_buml``,
documented in ``model_building/db_to_buml.rst`` of the BESSER docs). The editor
only asks for them and keeps the result.

.. list-table::
   :header-rows: 1
   :widths: 38 62

   * - File (under ``packages/webapp/src/main/``)
     - Job
   * - ``shared/api/reverse.ts``
     - The four calls: ``/reverse/db-to-domain-model`` (import),
       ``/reverse/resync`` (source given again), ``/reverse/resync-recovery``
       (source already read, as for a repository's ``.sql``) and
       ``/reverse/application-view`` (View B after a generation). Types come from
       ``shared/api/generated/besser-openapi.d.ts``.
   * - ``features/project/DatabaseSourceFields.tsx``
     - The source form (dump or live, dialect), the import and re-sync requests,
       and ``DatabaseDeviations``, the list of features not covered yet, shared
       by the import tab and the Settings card.
   * - ``features/project/ProjectHubDialog.tsx``
     - The *Database / SQL* tab: reads the schema, shows the list, creates the
       project.
   * - ``features/project/ReSyncDialog.tsx``, ``RepoResyncHost.tsx``
     - The re-sync review. The host shows it for a repository re-read from
       GitHub (``shared/services/github/pendingRepoResync.ts`` holds the result
       between the call and the dialog).
   * - ``features/project/ProjectSettingsPanel.tsx``
     - The *Source import report* card, *Clear generated parts*, the re-sync
       button.
   * - ``app/store/workspaceSlice.ts``
     - ``setSourceImportThunk`` (keeps the report, the trace and the Component
       diagrams), ``applyResyncThunk`` (merges the source's changes).
   * - ``shared/utils/mergeComponentDiagram.ts``
     - Merges the drawn Component diagram into the project's, by ``db:`` id, and
       refreshes the Pipeline view (``PIPELINE_DIAGRAM_TITLE``).
   * - ``shared/utils/applicationViewRequest.ts``
     - Builds the ``application-view`` request once a generator has run.
   * - ``features/github/keepSourceImport.ts``,
       ``shared/services/github/continueFromGithub.ts``
     - The same import for a repository's ``.sql`` file.
   * - ``shared/components/RecordImportTraceOption.tsx``
     - The *Record a trace* checkbox of the hub and the GitHub dialog.
   * - ``shared/traceability/sourceDeviations.ts``, ``resyncImpact.ts``
     - Lineage helpers: which artifact is a recovery source, which generated
       files a re-sync reaches.
   * - ``features/traceability/lineage/SourceCodePanel.tsx``,
       ``DeviationMarks.tsx``
     - The source code panel of the Lineage view and its marks.

Things to know before you change it:

- **The wire contract belongs to the backend.** A field of the import, re-sync or
  application-view response is added in the backend first, then the OpenAPI
  document is regenerated (``npm run api:generate``) and the type here follows.
  Never edit ``besser-openapi.d.ts`` by hand.
- **User-visible name.** The UI says *Features not covered yet*; the code and
  the API keep ``deviation``. Do not rename the identifiers, and do not put
  "deviation" in a string a user reads.
- **The URL of a live import is a credential.** It is sent to the backend and
  never stored, logged or put in the report; keep it out of error messages.
- **``baseDiagram`` is what makes a re-sync possible.** The three-way merge
  compares the source's new read, the diagram the import left and the diagram as
  the user edited it. Anything that rewrites ``baseDiagram`` other than an applied
  re-sync loses the user's edits on the next one.
- **Component diagram elements with ``db:`` ids belong to the import.** The merge
  replaces them when the build changed; the user's own elements have other ids and
  are never touched. A new generated element needs a ``db:`` id.
- **Strings.** English is complete in ``packages/i18n/en/webapp.json``
  (``project.hub.spreadsheet.db*``, ``project.resync.*``,
  ``project.settings.sourceImport.*``, ``github.importTrace.*``,
  ``traceability.lineage.source.*``); other locales fall back to English.
  ``node scripts/i18n-check.mjs`` fails on a missing English key.
- **Tests** sit next to the code: ``features/project/__tests__``
  (``DatabaseSourceFields``, ``ReSyncDialog``, ``RepoResyncHost``),
  ``app/store/__tests__/sourceImport.test.ts``,
  ``shared/utils/__tests__/mergeComponentDiagram.test.ts``,
  ``shared/traceability/__tests__/resyncImpact.test.ts``.

Left open on purpose (decide before you build on them):

- Reopening a repository that is linked to a project made by an earlier import.
- The message for a composite primary key is short.
- Whether a column's minimum and maximum are read from the schema.
- The backend has its own ``read_sql``; the two readers should converge.
- Lineage labels such as ``order.total`` could be shortened to ``total``.
- Data migration, data export and impact analysis were left out of this feature.


Server (``packages/server``)
-----------------------------

The Express server is deliberately minimal. It serves the compiled webapp and
exposes two small endpoints.

.. code-block:: text

   packages/server/src/main/
   ├── server.ts              # Express setup, static hosting, Sentry, route mounting
   ├── routes.ts              # API routes (/api/uml-agent/rate-limit, /api/svg)
   ├── resources/             # Request handlers
   │   ├── svg-export-resource.ts            #   POST /api/svg: headless model → SVG (optional ELK auto-layout)
   │   └── uml-agent-rate-limiter-resource.ts #   POST/DELETE /api/uml-agent/rate-limit/check
   ├── services/              # Business logic
   │   ├── conversion-service/ #   Renders a UML model to SVG with BesserEditor under jsdom
   │   ├── storage-service/    #   File-system helpers
   │   └── uml-agent/          #   Rate-limiter service
   ├── constants.ts           # Paths to build/webapp and the diagram store
   └── utils.ts               # Shared helpers

**Key patterns:**

- ``POST /api/svg`` accepts an editor JSON model (v4, or legacy v3 which is
  lifted automatically) and returns ``{ svg, clip }``; pass
  ``autoLayout: false`` to keep the incoming positions.
- The server does NOT run code generation, validation, or GitHub OAuth — all of
  that is handled by the BESSER Python backend at ``BACKEND_URL``.
- It does NOT talk to the modeling agent either; the browser opens that
  WebSocket directly (``UML_BOT_WS_URL``).
- The listening port is hardcoded to ``8080``.
- On start-up it rewrites literal ``http://localhost:8080`` strings inside
  ``build/webapp/*.js`` using ``DEPLOYMENT_URL`` — the one piece of runtime
  configuration in the whole frontend.

.. note::
   Real-time collaboration and server-side shared diagram storage (the
   ``diagram-service`` and the ``APOLLON_REDIS_*`` variables) have been removed.
   Projects are stored in the browser; see :doc:`../webapp/local-projects`.


Where Code Lives: Quick Lookup
-------------------------------

.. list-table::
   :header-rows: 1
   :widths: 40 60

   * - I want to change...
     - Look in...
   * - A top-bar menu item
     - ``webapp/src/main/app/shell/menus/``
   * - The sidebar (diagram type navigation)
     - ``webapp/src/main/app/shell/WorkspaceSidebar.tsx``
   * - Project creation / import / export
     - ``webapp/src/main/features/project/``
   * - Code generation dialogs
     - ``webapp/src/main/features/generation/``
   * - GitHub deploy / OAuth
     - ``webapp/src/main/features/github/``; the tab's sign-in is one store,
       ``shared/services/github/githubAuth.ts``, read through
       ``shared/hooks/useGitHubAuth`` (a 401 on any request carrying
       ``X-GitHub-Session`` marks it expired everywhere)
   * - The AI assistant (chat, WebSocket client, diagram converters)
     - ``webapp/src/main/features/assistant/``
   * - The Spec-Driven Agent (full-app generation runs)
     - ``webapp/src/main/features/spec-driven/``
   * - The BYOK / API-key dialog
     - ``webapp/src/main/shared/components/byok/LlmKeyDialog.tsx``
   * - An element's visual appearance
     - ``library/lib/nodes/<diagramType>/<Node>.tsx`` (edges: ``library/lib/edges/edgeTypes/``)
   * - An element's data model
     - ``library/lib/types/nodes/NodeProps.ts``
   * - The palette for a diagram
     - ``library/lib/components/svgs/nodes/<diagramType>/``
   * - A property panel / popover
     - ``library/lib/components/inspectors/<diagramType>/`` + ``library/lib/components/popovers/PopoverManager.tsx``
   * - Cross-diagram data (bridge)
     - ``library/lib/services/diagramBridge.ts``
   * - Auto-layout
     - ``library/lib/utils/autoLayout.ts``
   * - Undo/redo
     - ``library/lib/store/diagramStore.ts``
   * - Translations
     - ``packages/i18n/<locale>/webapp.json`` (webapp) and ``packages/i18n/<locale>/editor.json`` (library)
   * - Environment variables
     - ``webapp/src/main/shared/constants/constant.ts``
   * - Project data model
     - ``webapp/src/main/shared/types/project.ts``
   * - Local storage persistence
     - ``webapp/src/main/shared/services/storage/ProjectStorageRepository.ts``
   * - Browser project storage
     - ``webapp/src/main/shared/services/storage/``
   * - Headless SVG export endpoint
     - ``server/src/main/resources/svg-export-resource.ts``
