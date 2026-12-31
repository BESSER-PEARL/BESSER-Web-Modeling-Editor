Import an Existing Database
===========================

Start from a database you already have. The editor reads its schema and builds a
class diagram from it, without an AI: the same schema always gives the same
model. From there you can generate code, draw the application around it, and
keep the model in step with the database when the database changes.

What you get:

* a **class diagram**: a class per table, an attribute per column, an
  association per foreign key;
* the list of **features not covered yet**: what the model or the code
  generators cannot hold yet, so that nothing is lost silently;
* optionally, two **Component diagrams** (the database and the application
  around it, and a *Pipeline view* of how BESSER handled the source);
* optionally, a **trace** that links each table, column and key to the model
  element recovered from it.

This page describes the editor. The mapping rules (which SQL type becomes which
B-UML type, how keys and constraints are read) are in the
`BESSER documentation <https://besser.readthedocs.io/en/latest/buml_language/model_building/db_to_buml.html>`_.

.. contents:: On this page
   :local:
   :depth: 2

Choose a source
---------------

Open the project hub (**File > New Project…**, or **More options** on the start
screen), choose **From Data**, then the **Database / SQL** tab. Pick the *Kind
of source*:

**SQL dump**
   The ``CREATE TABLE`` statements of a dump made by ``mysqldump``, ``pg_dump``
   or ``sqlite3 .dump``. Choose a ``.sql`` file, or paste the SQL. A file can be
   at most 5 MB; export the schema only (``mysqldump --no-data``) for a big
   database. Statements that are not part of the schema (``INSERT``, ``SET``)
   are skipped.

**Live database**
   A SQLAlchemy connection URL, for example
   ``mysql+pymysql://user:password@host:3306/database``. The URL carries your
   password, so it is **not stored** and not shown again: the project keeps the
   database's name and dialect only. A live import must be switched on in the
   backend (``BESSER_DB_IMPORT_ALLOW_LIVE``, off by default because the server
   opens the address it is given). Where it is off, use a dump.

Then give the **SQL dialect**: MySQL, SQLite or PostgreSQL. MySQL and SQLite are
the ones BESSER is tested with.

Read the schema
---------------

Select **Read the schema**. Nothing is created yet. The editor shows
**Features not covered yet: N**, one line per item, each with the table or
column it concerns and, for a dump, the line it was read on.

Each item carries a tag that says what lacks the feature:

``model``
   B-UML itself cannot hold it (a composite key, an index, an ``ON DELETE``
   action, a view).
``generator``
   The model can hold it, but the code generators do not write it (a column
   comment, a generated name).

The same list stays available after the import (see `The source import report`_),
so you do not have to copy it now.

Before you create the project, two options:

**Draw the component diagrams** (on by default)
   Adds the database, its groups of tables and the application to be generated
   to the project's Component diagram, and a second diagram, the **Pipeline
   view**. See `The component diagrams`_.

**Record a trace of this import** (off by default)
   Turns trace recording on for the new project and links each database item to
   the model element recovered from it. See `The trace of an import`_.

Select **Create from database**. The project opens on its class diagram.

The component diagrams
----------------------

Both are ordinary Component diagrams (see :doc:`diagrams/component-diagram`).
They answer different questions and are never merged.

**The application view**
   The first Component diagram. It shows the imported database and its groups of
   tables, and the application to be generated from them. Once you run a
   generator on the model, the parts it writes appear too (a REST API, a
   backend, a schema script), each tagged with the generator that wrote it, so
   the diagram shows the application as it is, not as it was planned.

**The Pipeline view**
   A second Component diagram titled *Pipeline view*. It is a report on how
   BESSER processed the source, one box per step: the source, the importer, the
   class model, the generators of the SQL path (SQL, SQLAlchemy, Pydantic, REST
   API, backend, web application), the editor's import flow and the traceability.
   It shows what each step cannot carry. Each box has a status:

   ``requires update``
      The step owns a feature that is lost or changed.
   ``untested``
      A feature reached the step, but its output was not read for it, or
      nothing of the source reached it at all.
   ``compatible``
      Everything that reached the step was read and survived.
   ``includes others``
      A generator that includes other generators (the REST API includes
      Pydantic, for example). Its own files are not read again, so it is not
      charged with theirs.

   A feature that an earlier step dropped is charged to that step only, never to
   the later ones.

Elements the import draws have ids starting with ``db:``. In the application
view, move, resize or rename them as you like: a re-sync leaves them as you set
them, and replaces them by the new build only when the database or the set of
generated parts really changed. The Pipeline view is a report: every read
replaces its content and keeps only where you placed and how big you made each
box. Boxes you add yourself are never touched.

The application view lists every generator that ran. To forget those runs and
show the imported database alone, use **Clear generated parts** in the
`The source import report`_; the next generator run starts the list again.

The source import report
------------------------

Open the project's **Settings** page: the card **Source import report** shows
what was read (a live database or a SQL dump, its dialect and when it was read)
and the same list of features not covered yet. It is a **snapshot of that
import**: it does not change when you edit the model.

The card also holds **Clear generated parts** (when generators have run) and
**Re-sync from source**.

Keep the model in step with the source
--------------------------------------

When the database changes, do not import it again as a new project: **re-sync**.
Open **Settings > Source import report > Re-sync from source**:

1. Give the source again (a dump or a connection). It is read and compared with
   the class diagram *the last import left*, not with what you have edited
   since, so the editor can tell what the source changed from what you changed.
2. Select **Compare**. The review lists:

   * the elements the source changed;
   * **conflicts**: elements changed on both sides. Your version is kept;
   * the **generated files that contain code from the changed elements**, when
     the project records a trace. Generate again to update them;
   * **SQLite statements** that bring a database made from the last import up to
     date.

3. Nothing changes until you select **Apply**. Applying merges the source's
   changes into your diagram, by element id, and your own edits stay.

If the source has not changed, the editor says so and leaves the diagram as it
is. Re-sync is offered only for a project that was made from a source with the
import left on it; a project made before this was kept has no Re-sync button.

If you turn on *Record a trace* when you re-sync a project that was not
recording, **Apply** turns recording on and links each table of the source to the
class recovered from it.

Start from a ``.sql`` file in a GitHub repository
-------------------------------------------------

You do not need to download the dump. In **Continue from GitHub** (or
**GitHub > Start from a GitHub repository…**), choose a repository that has a
``.sql`` file BESSER can read and no BESSER model of its own. The repository
gets a class diagram proposed from the file, with its features not covered yet
and, if you choose, a trace, exactly as for a dump.

The option **Record a trace of this import** applies here as well. What the
editor does depends on what it finds:

* **The repository holds a saved BESSER model**: that model is loaded and the
  ``.sql`` file is not read. No trace is recorded.
* **The repository is already open as a project made from that file**: the file
  is read again and merged into the project, with the same review as a re-sync.
  Nothing changes until you apply.
* **The repository is already open as a project that was not made from the
  file**: nothing is read again and no trace is recorded; the editor tells you.

The trace of an import
----------------------

With **Record a trace** on, the project's trace gets a *model extraction*: the
reverse of a code generation. Instead of a model that produced files, files (the
schema) that produced a model. Open the **Traceability** page (see
:doc:`traceability`):

* The **Timeline** has a filter **Recovered from source**, and a summary line
  ("N source items read, M model elements written").
* The **Lineage** view starts from a **Source file** card. Pick a table there,
  or the class it became, and the left panel shows the **source code** it was
  read from: the lines of the table, with the features not covered yet that sit
  on them marked and listed.
* The legend also marks the elements you drew or edited since the import.
* A link from the source to the recovered model is **out of date** once you edit
  that model, until a generation has read the edited model. That is the same
  signal as for any other link: the model changed, so what depends on it may
  need regenerating.

Limits and good to know
-----------------------

* **One schema.** Only the default schema of the database is read.
* **No data.** Rows are not imported, and neither are triggers or procedures: a
  statement the reader does not understand is listed as a feature not covered
  yet, with its line, not silently dropped.
* **Views** are listed, not modelled.
* **Names.** A table or column whose name is not a valid B-UML name is renamed;
  the original is kept in the report.
* **Where it is stored.** The report, the Component diagrams and the trace are
  stored in the browser with the project, like everything else (see
  :doc:`projects`). The source URL of a live import is never stored.
* **Not working?** See :ref:`import-database-troubleshooting`.

.. _import-database-troubleshooting:

Troubleshooting
---------------

*The Live database option says it is not allowed*
   The backend has live imports switched off. Use a SQL dump, or run your own
   backend with ``BESSER_DB_IMPORT_ALLOW_LIVE=true`` (see
   `the backend documentation <https://besser.readthedocs.io/en/latest/web_editor_backend.html>`_).

*"This file is larger than 5 MB"*
   Export the schema only (``mysqldump --no-data``, ``pg_dump --schema-only``).

*The list of features not covered yet is long*
   That is expected for a real database: constraints, indexes and engine details
   have no place in the model yet. Read the tags: ``model`` items are
   limitations of B-UML, ``generator`` items of the code generators.

*Re-sync is missing*
   The project was not made from a database or ``.sql`` import, or it was made
   before the import left its base diagram on the project.
