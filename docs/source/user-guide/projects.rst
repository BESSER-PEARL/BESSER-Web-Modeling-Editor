Project Management
==================

The Web Modeling Editor organizes your work into **Projects**. A project acts as a container for all your related diagrams, allowing you to manage complex systems effectively.

Projects live **in your browser** (``localStorage``, under keys prefixed
``besser_``). Nothing is stored on a BESSER server, so clearing site data
removes your projects — export or push to GitHub anything you want to keep.

The first thing you see
-----------------------

On a first visit the editor asks how you want to work:

.. figure:: ../images/wme/v8/interface-choice.png
   :width: 640
   :alt: Editor welcome screen with visual modeling and natural language choices

   Choose the visual canvas or the assistant when starting a project.

* **Model it** — the low-code canvas: drag elements from the palette and edit
  them by hand.
* **Describe it** — the agentic workspace: the :doc:`AI assistant
  <ai-assistant>` opens next to the canvas and builds the model from your
  plain-language description.

Tick *Remember my choice* to skip the question next time (stored as
``besser_preferred_interface``). You can also force a mode with a URL
parameter: ``?agentic`` or ``?mode=agent`` opens the assistant workspace,
``?mode=model`` opens the low-code canvas. Either way the model is the same —
the choice only decides which surface opens first, and you can switch at any
time.

Under the two choices, **Or open an example** opens a ready project with one
click: *Library app* (a class diagram and the screens of its web app), *Museum
guide* (an agent and the web page it is part of) or *Bug-fixing agents* (a
process, its agents and their deployment). **See all** lists every example; each
one opens as a new project, next to the ones you have. The app of an example
shows its project's name: rename the project, and the app's header follows. A link
can open an example too (see `Linking to an example`_).

To start from code you already have, choose **Open a repository** under the
GitHub row of the same screen. It opens **Continue from GitHub** (signing in to
GitHub first when needed): a repository BESSER did not make gets a class
diagram proposed from its data classes (see `Continuing from a GitHub
repository`_).

Choosing **More options** opens the project hub, which offers four ways to
start:

* **Create Blank** — an empty project with all editors available.
* **From Data** — build a class diagram from data, from one of two sources:

  * *Files (CSV, XLSX)*: upload one or more ``.csv``, ``.xlsx`` or ``.xls``
    files and the backend derives a class diagram from them.
  * *Statistics API (SDMX)*: pick a provider (Eurostat, the ECB, the OECD, the
    IMF, national statistics offices...) or enter the https URL of any SDMX 2.1
    API, then a dataflow id (``une_rt_m``, or ``AGENCY,ID,VERSION`` such as
    ``ECB,EXR,1.0``). The backend reads the dataflow's structure, its dimensions
    and codelists, and turns it into a class diagram: an ``Observation`` class,
    an enumeration per small codelist and a class per large or hierarchical one.

  * *Database / SQL*: a class diagram from the schema of a ``.sql`` dump or a
    live database, with the features the model cannot hold yet listed, and
    optionally Component diagrams and a trace of the import. See
    :doc:`import-database`.
* **Import Project** — load an exported ``.json`` or a B-UML ``.py`` file.
* **Continue from GitHub** — reopen a GitHub repository, BESSER-made or not, and
  keep building on it (see `Continuing from a GitHub repository`_).

Recently opened projects are listed underneath.

Linking to an example
~~~~~~~~~~~~~~~~~~~~~

Add ``?template=<id>`` to the editor's address to link to an example, in a
tutorial or a mail for instance::

    https://editor.besser-pearl.org/?template=library-full-stack

The example opens as a new project with nothing to choose or fill in. Projects
already in that browser stay as they are; when one has the example's name, the new
one gets a number. For an id that does not exist, the editor says so and starts as
usual.

The id is the example's name in lower case, with a hyphen for everything that is
not a letter or a digit:

.. list-table::
   :header-rows: 1
   :widths: 25 75

   * - Group
     - Ids
   * - Full Project
     - ``library-full-stack``, ``personalized-gym-agent``, ``museum-agent-and-gui``
   * - Multi-agent
     - ``multi-agent-bug-fixing``, ``multi-agent-security-library-migration``
   * - Class Diagram
     - ``library``, ``library-with-ocl``, ``team-player-with-ocl``,
       ``digital-product-passport``, ``ai-sandbox``, ``nexacrm``
   * - Agent Diagram
     - ``greeting-agent``, ``database-agent``, ``gym-agent``, ``faq-rag-agent``,
       ``chatbot-agent``, ``library-agent``
   * - State Machine Diagram
     - ``traffic-light``
   * - BPMN Diagram
     - ``parallel-document-review``, ``car-wash-collaboration``,
       ``pizza-store-collaboration``, ``agentic-bug-fixing-process``
   * - Neural Network
     - ``cifar-10-cnn-with-training-test``, ``alexnet``, ``lstm``
   * - Quantum Circuit
     - ``empty-circuit``, ``single-qubit-gates``, ``superposition``, ``bell-state``,
       ``ghz-state``, ``quantum-teleportation``, ``grover-search``,
       ``quantum-fourier-transform``

Creating a New Project
----------------------

.. image:: ../images/wme/v8/new-project.png
  :width: 600
  :alt: New Project Dialog
  :align: center

1.  Click the **Home** icon 🏠 or select **File > New Project**.
2.  Choose **Low-code** for the visual canvas or **Agentic** for the assistant.
3.  Enter the project details:

    *   **Name**: A descriptive name for your project.
    *   **Description**: (Optional) A brief summary of the project's purpose.
    *   **Owner**: The name of the project owner.
    *   **Modeling Perspective**: Choose Data Modeler, Agent Developer,
        Multi-Agent, Full Web Application, Quantum, or Show All to select the
        diagrams visible in the sidebar. Multi-Agent shows the BPMN, Agent,
        Component, and Deployment diagrams and enables
        :ref:`agentic BPMN <agentic-bpmn>`. You can change this later in
        Settings.

4.  Click **Create Project**.

**Save it on GitHub**, under the project details, is ticked by default once
GitHub is connected (the first-run screen and this form both offer **Connect
GitHub**; you come back to where you were after signing in). The project is
created first, then a **private** repository named after it (``Shop`` becomes
``shop``, or ``shop-2`` when that name is taken) receives its model, and the
project is linked to it and shown as in sync. If the repository cannot be
created, the project is kept and stays unlinked; you can link or create a
repository later from the GitHub menu in the top bar.

Importing Projects
------------------

You can import existing projects to continue your work or use templates.

.. image:: ../images/wme/project/import_project.png
  :width: 600
  :alt: Import Project Dialog
  :align: center

1.  Click **File > Import > Project file**.
2.  Select the file to import. Supported formats are:
    *   **B-UML (.py)**: The standard Python-based format for BESSER models.
    *   **JSON (.json)**: The internal format used by the web editor.

Importing always creates a **new** project — it never overwrites the one you
have open.

Individual diagrams can also be imported into the current project with
**File > Import > Diagram file**. It accepts ``.json``, ``.py``, ``.bpmn`` and
``.xml``, and adds a new tab. Only a ``.py`` file can also update a diagram you
already have, and only after you confirm it (see `Updating a diagram from its
B-UML file`_). Two AI-assisted importers under **File > Import > Class Diagram
from** convert external material into a class diagram:

*   **Image** (``.png``, ``.jpg``) — reads a picture of a class diagram.
*   **Knowledge Graph** (``.json``, ``.ttl``, ``.rdf``) — reads a knowledge graph.

Both add a **new** class diagram to the project and open it; the diagrams you
have stay as they are. While nothing is drawn in the open class diagram, the
import takes its place. The diagram is read by an AI model, so check it.

Updating a diagram from its B-UML file
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

You can export a class, agent or state machine diagram as B-UML, edit the
``.py`` file outside the editor, and bring it back without losing your layout:

1.  Export the diagram as **B-UML**. The file is named after the diagram:
    *Library System* becomes ``library_system.py``.
2.  Edit the file and keep its name. The ``(1)`` a browser adds to a second
    download does not matter.
3.  Choose **File > Import > Diagram file** and select the file. When exactly one
    diagram of that type has the file's name, the editor asks what to do:

    *   **Update diagram** replaces the diagram's content with the file. Elements
        that are still in the file keep their position, size and links; new ones
        are placed next to an element they are connected to. This cannot be
        undone, and what a B-UML file does not hold, such as colors, is lost.
    *   **Add as new diagram** leaves the diagram unchanged and adds the file as a
        new tab.

After an update, a message lists what was kept in place, renamed and added, and
what was removed because it is not in the file.

In every other case the file is added as a new tab, with a new layout: a name no
diagram has or several share, an empty diagram, or another diagram type.
**Import Project** always creates a new project, with a new layout for these
three diagram types.

.. note::

   The backend currently reads an exported state machine file as an **agent**
   diagram, so for now it is added as a new agent tab. The dialog names the type
   of the diagram it would update.

Diagram tabs
------------

Each diagram type has its own tab strip above the canvas, showing only the
diagrams of the type currently selected in the left sidebar.

*   **Add**: the ``+`` button creates another diagram of the active type. A
    project holds at most **five diagrams per type**; the button disappears at
    the cap.
*   **Rename**: double-click a tab, type, then Enter (Escape cancels).
*   **Delete**: the ``×`` on the tab. The last remaining diagram of a type
    cannot be closed.

Object and GUI No-Code diagrams additionally show a **Linked Diagrams** row
where you pick the class diagram they draw their types from; object diagrams get
a wand button that scaffolds objects from that class diagram. User diagrams show
a validation dot and an **Edit as Form** toggle that swaps the canvas for a
guided form.

Exporting Projects
------------------

To save your work or use it with other BESSER tools:

.. figure:: ../images/wme/v8/export-project.png
   :width: 700
   :alt: Current Export Project dialog with project backup options on the left and diagram assets on the right

   Use **Export as JSON** on the left for a project backup; image exports
   on the right save only the current diagram.

1.  Click **File > Export Project**.
2.  The dialog has two halves.

**Multiple diagrams** — every diagram type is ticked; untick what you do not
want in the file, then:

*   **Export as JSON**: the ticked diagrams as ``<Project_Name>.json``. This is
    the file the import flow reads back.
*   **Export as B-UML**: the ticked diagrams as a single ``<project>_besser.py``.

**Current diagram** — requires a UML diagram to be open:

*   **Export as SVG**
*   **Export PNG (White)** / **Export PNG (Transparent)**
*   **Export Diagram as JSON**
*   **Export Diagram as B-UML** (the model is validated first)

The JSON and B-UML files hold none of an agent's API keys, tokens and passwords:
``[REDACTED]`` stands in their place, and the editor says so. The project in your
browser keeps them. Enter them again in a project you import from such a file.
A password written by hand in the code of a tool is not recognized: read such code
before you share the file.

Project Settings
----------------

You can modify project metadata at any time.

.. image:: ../images/wme/project/project_settings.png
  :width: 600
  :alt: Project Settings
  :align: center

1.  Click the **Settings** icon ⚙️ in the sidebar.
2.  Update the Name, Description, or Owner.
3.  View the unique **Project ID**.

The settings page also holds:

*   **Display** — show instanced objects, show association names, properties
    panel, and the class-diagram notation switch (**UML** or **ER**; this
    changes rendering only, not the model).
*   **AI / LLM API Key** — see :doc:`ai-keys`.
*   **Diagrams** — which diagrams currently hold content, and when each changed.
*   **Modeling Perspectives** — which diagram types appear in the sidebar (see
    :doc:`diagrams/index`).

Language and theme are not here: the language selector and the light/dark toggle
live in the top bar.

GitHub Integration
------------------

The editor supports syncing projects with GitHub repositories, allowing version control
and collaboration on your models.

Connecting to GitHub
~~~~~~~~~~~~~~~~~~~~

1. Click **Connect**, beside the GitHub logo, in the top bar.
2. You are redirected to GitHub to authorise the BESSER OAuth app, and sent back
   to the editor signed in. A toast confirms *Signed in as …*.

The editor never sees your GitHub access token: the BESSER backend performs the
OAuth exchange, keeps the token server-side, and hands the browser only an
opaque session id. That session id and your username are kept in this
browser (``localStorage`` of the editor's site), so closing the tab or the
browser does not sign you out; the session expires after **24 hours**.

The whole editor shares one sign-in: signing out in the GitHub menu signs out
the chat, the push dialog and the repository browser at once, in every open
tab. On a shared computer, sign out when you leave. When you reload,
the editor checks the stored session with the backend before offering
**Connect GitHub** again, so a GitHub action clicked during that check waits for
it instead of sending you to GitHub. If the backend no longer accepts the
session, or it is over 24 hours old, every GitHub control switches to
**Reconnect GitHub**, and a linked project keeps its repository and your unsaved
changes.

The GitHub menu
~~~~~~~~~~~~~~~

Once you are signed in, the same top-bar control is your project's GitHub menu.
It reads **Link to GitHub** while the project has no repository; once linked it
shows the repository's name and a dot for its state (green when in sync, amber
when there are unsaved model changes or new commits on GitHub). Hover it to read
the state in words, and click it for everything you do with the repository:

- **Save to GitHub…**: commit the model, with an optional message.
- **Get latest**: appears when GitHub has commits you do not have.
- **Preview the changes**: appears with it, and shows those commits on the canvas first.
- **Open a pull request to merge it** / **View the pull request**: appear while
  a save or push waits on its own branch (see `Changes waiting for a pull
  request`_).
- **History…**: the model's earlier versions, with a restore for each.
- **Open on GitHub**: the repository's branch in a new tab.
- **Change repository…** and **Unlink**.
- **Start from a GitHub repository…**: open any repository, BESSER-made or
  not, as a project; the assistant then summarises what it found.
- **How GitHub works in BESSER**: opens the Help guide at its GitHub section,
  which explains linking, what a save writes to the repository, merging, pull
  requests, history and starting from any repository.
- **Sign Out**, under *Signed in as …* at the bottom of the menu.

The chat's *Working on …* line above the conversation opens the same menu.

One repository per project
~~~~~~~~~~~~~~~~~~~~~~~~~~

A project is linked to **one** repository. The GitHub menu, the Spec-Driven
Agent's *Save to GitHub* and *Continue from GitHub* all use that same link, and
the link is also written into the repository, so any browser that opens the repo
finds its project again. Every repository BESSER writes has the same layout:

- ``buml/diagrams.json``: the model, the only file the editor reads back.
- ``buml/*.py``: the same model as B-UML Python source, for reading without the
  editor.
- ``.besser/project.json``: which BESSER project the repository belongs to.
- the app code, when the Spec-Driven Agent built one.

BESSER also tags the repository with the ``besser`` topic, which is how the
repository browser lists your BESSER projects first. Older repositories that
hold a ``besser-project.json`` still open; the first save moves the model to
``buml/diagrams.json`` and removes the old file in the same commit.

Linking a repository
~~~~~~~~~~~~~~~~~~~~

Click **Link to GitHub** in the top bar. For a project without a repository you
can:

- **Create a repository for this project**: name it and choose private or
  public. The first commit holds the model and a README.
- **Link an existing repository…**: the browser lists your BESSER projects first
  (search reaches every repository). It holds every repository you can open:
  your own, those you collaborate on and your organizations'. A repository you
  can only read is marked **Read only** and cannot be linked, since BESSER
  could not save to it. Selecting one shows its model, its diagrams and
  classes, and its last commit with who made it. If it already holds a model
  you choose between **Load the repository model** (it replaces the model you
  have open) and **Keep my model and link** (your next save replaces the
  repository's model). **Cancel**, Escape or closing the dialog links nothing.

A project linked by the earlier GitHub sidebar, which saved the model as
``<folder>/<project-name>.json``, keeps that file name; the first save to
``buml/diagrams.json`` removes the old file in the same commit.

**Change repository…** in the menu of a linked project opens the same browser.

Staying in sync
~~~~~~~~~~~~~~~

The top bar shows the linked repository and a dot for its state: in sync,
model changes not saved yet, new commits on GitHub, or both. The editor checks
the repository when you open the menu, when you return to the tab and once a
minute. The GitHub menu and the chat's repository line share that one check,
so they always show the same state.

- **Save to GitHub…** commits the model. The commit message is optional. If
  someone pushed since your last sync, BESSER merges their commits with yours
  instead of overwriting them, and the editor then shows the merged model. The
  model is merged element by element, not line by line: two people who each
  add a class, or change different classes, both keep their work. Only a value
  both of you changed differently (the same class renamed twice, a class one of
  you deleted and the other edited) is a conflict; moving the same box is not.
  On a conflict your save goes to a ``besser/sync-…`` branch and nothing is
  overwritten (see `Changes waiting for a pull request`_).
- **Get latest** loads the repository's model, and its code as the starting
  point of the next Spec-Driven Agent run. It asks first when you have unsaved
  model changes.
- **Autosave to GitHub**, in the GitHub menu and in the project's **Settings**
  once it is linked and you are signed in to GitHub, saves for you. It is off by default and kept in
  this browser only, so turning it on never changes a teammate's editor. When on,
  it commits the model a few seconds after you stop editing, at most once a
  minute, and only when the model changed. Before each commit it checks the
  branch: if someone pushed, it commits nothing and waits until you take their
  work in with **Get latest** or **Save and merge** on the teammate card. It also
  waits while a save waits for a pull request, or until you reconnect an expired
  session; when GitHub cannot be reached it tries again later, waiting longer
  each time. The GitHub menu and the setting show when it last saved, or why it
  waits. The browser's own autosave of the project is not affected.
- **Push generated code to GitHub**, next to it, pushes the code of a
  Spec-Driven Agent run to the linked repository and branch as soon as the run
  finishes, so the result is kept after its download expires. It pushes as the
  run card's **Push to GitHub** does: merged with newer commits, and on a conflict
  to its own branch. It is off by default and kept in this browser only. It
  pushes only a run of the open project that finished with its whole output (not
  one you stopped or one cut short), and only with a GitHub session in the tab;
  the run card can still push any run by hand.
- **Know when a teammate pushed.** While the project is open, a card appears
  within a minute of someone else's push, or when you come back to the window. It
  says who pushed and what they wrote, with **Get latest**, or **Save and merge** if
  you have unsaved edits. Closing it leaves the state in the GitHub menu.
- **Preview before taking it in.** **Preview**, on the card or in the GitHub menu,
  draws new classes, new or changed rows and new relationships on your canvas in the
  teammate's colour, and marks removed classes. Your model does not change. **Get
  latest** then makes them real in the same place; Escape closes the preview. Only
  class diagrams are drawn: other diagrams and the code come along when you take the
  change in.
- **See who added what.** Each save records who added a class, attribute or
  relationship, by their GitHub account. What a teammate added since your last sync is tinted on
  the canvas in their colour, with their login beside it and a summary at the top,
  until you choose **Clear marks**. Hover any of them to read who added it and
  when. The marks are drawn over the canvas: they are not part of the model,
  and a colour someone chose for a class stays as it is. Anything saved before this
  existed has no author and is never marked as new.

To bring the repository's app code in line with your model, ask the Spec-Driven
Agent in the chat; you review the run, then push it.

Changes waiting for a pull request
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

A save or push that did not land on the branch, because GitHub could not merge
it or because you chose to open a pull request, is remembered with the project,
also after you close the dialog or reload. The GitHub menu then shows it:

- before a pull request exists: **Open a pull request to merge it**. The pull
  request takes the message you saved with, and its description lists the
  model changes (``class Loan added``) and the files. GitHub shows any conflict
  to resolve before merging.
- once it is open: **View the pull request**.
- **Stop tracking it** forgets it here; the branch stays on GitHub.

When the pull request is merged or closed, or its branch deleted, the menu
drops it on its own; after a merge, **Get latest** brings the merged model in.

Going live
~~~~~~~~~~

For a project linked to a repository, **Deploy > Go live from GitHub** puts the
app that is in the repository online
on Render. What goes live is exactly the repository's code, so the app the
Spec-Driven Agent built, with every change it made, is the app people use.

1. BESSER adds Render's deploy file to the repository, written for the app's
   real folders, and commits nothing else. A project that was in sync before
   stays in sync: that commit does not count as a new commit on GitHub.
2. You open Render, sign in with GitHub and click **Apply**, once. A private
   repository needs Render to be given access to it first.
3. From then on every code save to GitHub updates the live app, and saving only
   the model does not.

Go live supports apps with a FastAPI backend and an optional React (Vite)
frontend. For anything else it says why and offers the classic deploy, which
builds a web app from the diagrams into a separate repository. That is not the
main button when the repository has no FastAPI backend (a command line tool, a
library, another framework): its code would not be used. For a repository that
holds only the saved project it is. Render's free
plan puts an idle app to sleep, and the app's data is lost each time it sleeps,
restarts or is published again.

Model history
~~~~~~~~~~~~~

**History…** in the GitHub menu lists recent commits that changed the model.
Each one says who made
it (the Spec-Driven Agent, the editor, or a person on GitHub), when, and what
it changed in the class diagram, for example ``class Loan added``. Restore any
earlier version into the editor; it then counts as an unsaved change.

Continuing from a GitHub repository
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

Any repository can be reopened from the project hub's **Continue from GitHub**
card, which uses the same repository browser. A repository BESSER generated
opens with its stored model; for any other, BESSER reads the model from its code
and proposes it on the canvas for you to accept (see
:doc:`spec-driven-agent`). When BESSER cannot read the data classes directly it
asks before anything is read with AI (see :ref:`github-ai-reading`).
**Discard** on the proposal empties only the diagram BESSER proposed, never
another class diagram of the project. Either way the repo is linked at the imported commit,
so the :doc:`Spec-Driven Agent <spec-driven-agent>` can keep editing that
application. If a project in this browser is already linked to
that repository, the hub pulls into that project instead of making a copy.

A repository with no BESSER model that holds a ``.sql`` file BESSER can read is
imported from that file like a dump, with the same report and the option to record
a trace (see :doc:`import-database`).
