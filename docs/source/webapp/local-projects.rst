Local Projects
==============

The webapp stores user projects entirely in the browser. Each project can contain
**multiple diagrams per type** and tracks the active diagram for each type.
Understanding the layout of this storage makes it easier to add new features or
diagnose issues.

Data model
----------

``packages/webapp/src/main/shared/types/project.ts`` defines the core types:

``BesserProject``
   Project metadata (name, description, owner, timestamps), current diagram type
   (`SupportedDiagramType`), ``currentDiagramIndices`` (tracks the active diagram
   index per type), and a ``diagrams`` map with a **list** of ``ProjectDiagram``
   entries for each supported type (Class, Object, State Machine, Agent, GUI,
   Quantum Circuit).

``ProjectDiagram``
   Holds the diagram ``id``, ``title``, optional ``model`` (``UMLModel``, ``GrapesJSProjectData``, or ``QuantumCircuitData`` depending on diagram type),
   ``lastUpdate`` timestamp, free-form description, and optional ``references``
   (a map of diagram type to referenced diagram ID for cross-diagram resolution).
   The initial model is a basic diagram created via ``createEmptyDiagram``.

``BesserProject.assistantConversation``
   Optional. The modeling assistant's conversation (its latest 50 user and
   assistant turns, each cut to 4000 characters), so the user's specification
   is kept with the project. It is saved with the project in the browser and,
   being part of the project file, written to ``buml/diagrams.json`` on a GitHub
   save; provider tokens are redacted from it there like from the rest of the
   model, and the BYOK key stored in the tab is replaced before it is kept at
   all. Opening a project that has no conversation in this browser (below)
   restores it; a field that is not
   a list of turns restores nothing. Generation requests and gists leave it
   out, and so does a GitHub save or push of a project whose
   ``settings.publishAssistantConversation`` is ``false`` (the push dialog's
   "Save the assistant chat in the repository"). Each turn has its time (``at``); the last reply of an exchange has the
   ``model`` and the ``llmUsage`` the modeling agent reported for it (``model``,
   ``provider``, ``inputTokens``, ``outputTokens``, ``cachedTokens``, and
   ``costUsd`` when every call had a price).

``BesserProject.assistantUsage``
   Optional. The running total of what the assistant chat used in this project
   (turns, tokens, cost of the priced turns, ``unpricedTurns``), overall and per
   model in ``byModel``, one total per copy of the project, keyed by the local
   project id that recorded it: copies that push to one repository each change
   only their own entry, so their pushes merge without a conflict, and a pull
   keeps this copy's entry. The project's total is the sum of the entries. A
   turn the agent reports several times counts once. When several models served
   a turn (``llmUsage.models``), each model's own tokens and cost go to its
   ``byModel`` total; otherwise the whole turn goes to its main model. It is kept
   when the chat is cleared or cut to its latest 50 turns, and still written to
   ``buml/diagrams.json`` when the chat is left out of the repository.

``BesserProject.sourceImport``
   Optional (``SourceImportReport``). What the project's first model was read
   from: ``kind`` (``ddl`` for a ``.sql`` dump, ``live`` for a database), the
   ``dialect``, the dump's ``name`` (absent for a live database), ``importedAt``,
   and the ``deviations`` found then (``code``, ``message``, ``object``, ``line``
   and ``limit``: ``model`` or ``generator``). A snapshot: it is not updated when
   the model changes. Two more fields are internal: ``baseDiagram``, the class
   diagram as the import left it, which a re-sync compares the edited diagram
   with, and ``generatedWith``, the ids of the generators that ran on the model,
   in the order they first ran, which the application view is built from. The
   connection URL of a live import is never stored. It is the only place the
   source is recorded: the Settings card *Source import report* and the Re-sync
   button read it, and a project without it has neither. See
   :doc:`../user-guide/import-database`.

``multiplicitiesAsDrawn`` (on ``edge.data`` in a class diagram)
   Optional, ``"source"`` or ``"target"``: nobody has edited the multiplicities
   of this relationship, which was drawn from the class at that end. The editor
   keeps them at ``1`` and ``0..*``, or at ``0..1`` and ``0..*`` as long as one of
   the two classes takes part in a generalization or the relationship is part of
   a circle (``applyNewRelationMultiplicities`` in
   ``packages/library/lib/utils/multiplicity.ts``). Editing a multiplicity
   removes the key. A relationship without it, as in every older project, is
   never changed. The numbers mean the same with and without the key, and
   generators ignore it.

``SupportedDiagramType`` / ``toUMLDiagramType``
   Guard the subset of diagram types available through the project UI.

Persistence
-----------

``ProjectStorageRepository`` (``shared/services/storage/ProjectStorageRepository.ts``)
handles read/write operations:

* Projects are serialised to JSON and stored in ``localStorage`` under keys with
  the ``besser_project_`` prefix.
* ``besser_latest_project`` points to the most recently opened project.
* ``besser_projects`` lists all known project IDs to populate the home modal.
* The project's trace, when the project records traces (``settings.traceabilityEnabled``),
  is kept apart from the project in the browser's IndexedDB (database ``besser_traces``,
  one record per project id), which holds far more than ``localStorage``. It is written by
  ``shared/traceability/traceStore.ts`` (loaded once per session, kept in memory, saved in
  the background and when the page is hidden) and deleted with the project. Each stored record carries a
  revision (``storeRevision``, storage bookkeeping, not part of the trace format): a save names the revision
  it was made from and, when another tab saved in between, re-reads the stored trace and applies its own
  unsaved changes on top of it; every save is announced on the ``besser_traces`` ``BroadcastChannel`` so the
  other tabs read the trace again. When the storage is full, the stored content of older generated files is
  dropped (one per path is kept) and the save tried again; other write errors drop nothing. A trace an
  earlier version kept in ``localStorage`` (``besser_traces_<projectId>``) is moved over
  when first read. Each generator keeps the trace links of its newest 5 runs, the operation and
  file hashes of up to 20, and no older ones. The *Export Project* dialog can bundle it into a project export
  (``trace`` of the JSON envelope, or a ``TRACEABILITY`` section of the B-UML file; an export of some diagram
  types bundles only their part of the trace); importing that file stores it under the new project id once
  the project itself is stored. Its format mirrors the backend traceability metamodel
  (``shared/types/traceability.ts``). What is recorded: :doc:`traceability-recording`.
* ``besser_github_link_<projectId>`` is the project's one GitHub repository
  (``shared/services/storage/projectGitHubLink.ts``): owner, repo and branch,
  the commit last synced (``baseCommitSha``) with a fingerprint of the model at
  that commit, a model BESSER proposed from the repo's code until it is
  accepted, and ``pendingChange``, a save or push waiting on its own branch for
  a pull request. Every GitHub path reads and writes this one record.
* ``besser_assistant_conversation_v2_<projectId>`` is the project's full
  assistant conversation in this browser (``shared/services/storage/assistantStorage.ts``):
  the latest 100 messages within 200K characters, run cards and message
  details included, with the stored BYOK key removed. Every tab that opens the
  project shows it and continues it; a tab already open on the project picks
  up another tab's turns through the ``storage`` event, and its next message
  starts a new agent session that carries the history. A new chat is stored as
  an empty conversation with a new id, so it clears the other tabs too. The 20
  most recently saved conversations are kept, within 1M characters together;
  deleting a project deletes its conversation, and a project save that finds
  storage full drops them all and retries. When a project has none here, the
  text copy in ``assistantConversation`` is restored. Before v8.9.3 the
  conversation lived in ``sessionStorage``, one per tab
  (``besser_assistant_conversation_v1``). The first project a tab opens takes
  that copy once when it is under 48 hours old, the project has no
  conversation in this browser yet, and the project's text copy matches it or
  is absent; otherwise it is dropped.
* Helper methods exist to save projects, switch active diagram types, retrieve
  metadata lists, and delete projects safely.
* After each save, ``checkLocalStorageQuota`` (``localStorageQuota.ts``) fires the
  ``besser:storage-quota-warning`` event once ``localStorage`` passes 4 MB of its
  ~5 MB. ``app/shell/StorageQuotaWarning.tsx`` turns it into a warning that says
  how to free space and opens the *Free up browser storage* dialog
  (``features/project/StorageCleanupDialog.tsx``). The dialog lists the saved
  projects, least recently edited first, with their size (a pre-migration
  backup included), read as stored so listing writes nothing, offers to export each
  one, and deletes the selected ones after a confirm through
  ``storageCleanup.ts``, which never deletes the open project (nor the one the
  next load opens) and deletes through ``ProjectStorageRepository.deleteProject``.

Pre-migration backups and rolling back
--------------------------------------

The React Flow editor stores diagrams in the v4 model shape (``nodes`` /
``edges``). Projects saved by the previous editor hold v3 models
(``elements`` / ``relationships``) and are converted the first time they are
loaded. The previous editor cannot read v4 models: it shows a converted
project as empty, and its autosave then overwrites it with an empty v3 model.
While a React Flow editor tab has that project open, it does not take such a
save from the other tab: where it brings a v3 model for a diagram this tab holds
as a non-empty v4 model, the tab keeps its own diagram, saves it back and asks
the user to reload the other tab (``useStorageSync``).

When another tab changes the model of the diagram on the UML canvas or of the pages in the page editor, the editor
shows that model at once, with the same zoom or the same open page and a new undo history. When an edit made here is
not saved yet, or the other tab's change has not arrived when it is saved, the user is asked which of the two versions
stays (``BesserEditorComponent``, ``watchOtherTab`` in ``GraphicalUIEditor``).

To make a rollback safe, ``ProjectStorageRepository.loadProject`` copies the
stored JSON of any project that still contains v3 models to
``besser_project_<id>_v3backup`` **before** converting it. The copy is written
once and never overwritten, so it always holds the project exactly as the
previous editor last saved it. It is not listed as a project, and it is removed
when the project is deleted or when the editor runs out of browser storage. If the browser storage quota is full the backup
is skipped (a console warning is logged) and the project still opens.

To restore after rolling back to the previous editor, close every editor tab
except one, open the browser developer console on the editor's origin and run:

.. code-block:: javascript

   // One project (the id is the part after "besser_project_")
   const id = '<project id>';
   const backup = localStorage.getItem(`besser_project_${id}_v3backup`);
   if (backup) localStorage.setItem(`besser_project_${id}`, backup);

   // Or every project that has a backup
   Object.keys(localStorage)
     .filter((key) => key.startsWith('besser_project_') && key.endsWith('_v3backup'))
     .forEach((key) => localStorage.setItem(key.slice(0, -'_v3backup'.length), localStorage.getItem(key)));

Then reload the page. Changes made in the React Flow editor after the
conversion are not part of the backup. Opening a restored project in the React
Flow editor again converts it again and leaves the existing backup untouched.

Redux slice
-----------

A single unified slice coordinates project and diagram state with the editor:

``workspaceSlice`` (``app/store/workspaceSlice.ts``)
   Manages the current project, active diagram, diagram switching, editor
   options, autosave logic, and updates to diagram metadata. Async thunks
   load projects from storage, create new projects, and keep the editor
   in sync. It also updates the diagram bridge when object diagrams need
   class diagram context. All diagram edits flow back through the
   ``updateDiagramModelThunk`` thunk.

Adding a new supported diagram type
-----------------------------------

1. Introduce the type in ``SupportedDiagramType`` and update
   ``toSupportedDiagramType`` / ``toUMLDiagramType``.
2. Extend ``createDefaultProject`` to initialise the new diagram.
3. Update `ProjectStorageRepository` to understand the new diagram key if any
   specialised logic applies.
4. Extend the project and diagram slices to handle switching, creation, and
   persistence of the new diagram type.
5. Update UI components (sidebar selectors, templates, modals) to expose the
   diagram to end users.

Troubleshooting tips
--------------------

* Inspect the browser's ``localStorage`` entries prefixed with ``besser_`` to
  confirm projects persist as expected.
* ``loadProjectThunk`` logs warnings when the persisted structure no longer
  matches the expected schema. Resetting the offending project entry usually
  resolves legacy issues.
* When project synchronisation fails, ``updateDiagramThunk`` propagates the
  error—check the console output to identify write failures or serialisation
  issues.
