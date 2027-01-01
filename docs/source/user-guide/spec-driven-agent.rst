The Spec-Driven Agent
=====================

The **Spec-Driven Agent** turns a BESSER project into a working application. You
ask for it in the :doc:`assistant <ai-assistant>` chat — *"generate the web
app"* — and it produces a downloadable codebase, streaming its progress into the
conversation while it works.

It is a different mechanism from the classic **Generate** menu:

.. list-table::
   :header-rows: 1
   :widths: 25 35 40

   * -
     - Generate menu
     - Spec-Driven Agent
   * - What it does
     - Runs one BESSER generator over one diagram
     - Assembles a whole application, filling gaps a generator cannot cover
   * - How it runs
     - A single HTTP request, result downloaded immediately
     - A long-lived streaming run you watch in the chat
   * - Cost
     - Free, deterministic
     - Uses a language model — the free tier or your own key
   * - Output
     - The generator's artefact
     - A project archive you download, or push straight to GitHub

Where deterministic BESSER generators already cover the work, the agent uses
them — the finished run card tells you what percentage of the result was
produced deterministically rather than by the model.

The end-to-end flow
-------------------

1. **Describe the system.** Ask the assistant for what you want. It builds the
   class diagram (and, for a web app, a GUI no-code diagram and any agent
   diagram) on the canvas.
2. **Review the model.** The agent works from the model, so look at the canvas
   before generating. A *Review the spec* chip closes the chat so you can see
   it.
3. **Ask for the application.** Say *"generate the web app"*. The editor never
   starts a generation run on its own — it always waits for you to ask
   explicitly.
4. **Authorise the run.** See `What you have to confirm`_ below.
5. **Watch it run.** A run card appears in the chat with a live phase list, a
   line saying what the agent is doing now, its checklist, an elapsed-time meter
   and streamed commentary. You can **Stop** at any moment, or **Finish now**
   when the work you asked for is done.
6. **Download or save.** When the run finishes, the card offers **Download** and
   **Save to GitHub**. Nothing is saved to your machine until you click.
7. **Iterate.** Ask for a change — *"add a search page"* — and the agent edits
   the application it just produced instead of rebuilding it from scratch.

What you have to confirm
------------------------

The run is gated so nothing expensive or destructive happens implicitly.

**Explicit request.** A generation run only starts from a message that asks for
one. Creating or editing a model never triggers generation.

**A model to run on.** If the free tier is available and you have no API key,
the first run silently opts you into it and starts — no dialog. If you have
already saved your own key, that key is used and the run starts immediately,
incurring provider charges. The
key dialog only interrupts you when neither is available, in which case it opens
titled **Spec-Driven Agent — Run** with a *Save & run* button. Dismissing it
cancels the run and the assistant says so in the chat.

**Run budget (optional).** Inside that dialog, a collapsed *Spec-Driven Agent
settings* section sets **max spend per run** (USD) and **max time per run**
(minutes). The defaults and the ceilings come from the server, which enforces
them regardless of what you type.

**One run at a time.** Asking for a second run while one is live is refused with
*"Spec-Driven Agent is already running — please wait for it to finish or click
Stop."*

**Download is manual.** A finished run is never written to disk automatically.
The button changes to *Download again* after the first click; the artefact stays
available on the server for about **30 minutes**.

**GitHub push signs you in first.** If you are not connected, clicking *Push to
GitHub* starts the OAuth redirect and reopens the push dialog when you come
back, rather than failing.

Reading the run card
--------------------

While running, the card shows:

* a **phase list** — *Selecting generator*, *Running deterministic generator*,
  *Analysing gaps*, *Customising output*, *Validating* — each ticking off as it
  completes;
* a strip that says what the agent is doing now, in every phase: *Planning the
  work*, then for each step of the work *Reading the code*, *Editing
  src/App.jsx (checklist item 3)*, *Running the app's checks*, *Running a
  command the agent wrote*, then each check and fix attempt of the validation.
  These lines are built from what the agent does, never from its own text. A
  step that runs long shows how long it has been running, and after about 45
  seconds the strip reminds you that big steps take a few minutes;
* the agent's **checklist**, collapsed to a count (*Checklist: 3 of 8 done*,
  with the blocked items named); click it to see every item and whether it is
  open, done, blocked or dropped (an item the request did not ask for);
* streamed prose from the model;
* **Finish now** and a red **Stop** button (see `Finish now or Stop`_).

When it finishes the card collapses to a single line: *Application ready* (what
was built, *Ready: Go command line tool*, when that is not a web app), the
generator that was used, the file count, and a clickable *N% deterministic*
badge. **Show steps** expands the detail again. The message below it names the
README of the download, which says how to install and use what was built.

Each phase row shows how long the phase took and how many LLM turns it used;
once the run has ended it adds the phase's estimated cost (token counts at list
prices, not a bill). Open a row to see its tool calls: the files the agent
read, wrote and edited, and the commands it ran.

The *Validating* row starts as soon as the checks start. When a check fails,
the row opens on the run as it happened: the **first check** and the blockers
it found, each **fix attempt** with its tool calls, and each **re-check**
marking which blockers were *fixed*, which are *still failing* and which are
*new*. If the agent made things worse, the run goes back to its best earlier
version and the last line says so.

**View files** shows the generated project. Beside the line numbers a coloured
bar says who wrote each line: the **AI** (violet), a **BESSER generator**
(grey), a **person** who edited the code between two runs (amber), or no record
(no bar). The file header counts the lines of each kind, the file tree tags
files with AI-written lines, and the title shows the AI's share of all lines.
It is read from the Agent Trace record the run ships in its ZIP; a file that
changed after that record was written shows no colours rather than wrong ones.

All of this survives a page reload: the editor replays the run's recorded
events, during the run and after it.

If the model is switched mid-run (for example because a free-tier quota ran out)
the card says so explicitly rather than silently changing.

When something goes wrong
-------------------------

The card of the latest run says what you can do next. **Try again** sends the
same request again, after a question that names the key the run uses.
**Reconnect** follows a run whose connection was lost: it may still be working
on the server. **Resume** continues an interrupted run (see below).

The card, the summary in the chat and the notices use the language of the
editor. What the run itself writes (its steps, notes, findings and error
messages) is in English.

Errors are reported on the card with a code:

``COST_CAP`` / ``TIMEOUT`` / ``INCOMPLETE``
   The run hit your budget or ran out of road. These are **not** fatal — you
   usually have partial output and can ask the agent to continue.

``INVALID_KEY``
   The model provider refused the key. Your own key is removed, and the next
   run uses the free model, or asks for a key when the server offers none. A
   refused key of the server never removes yours.

``UPSTREAM_LLM`` / ``INTERNAL`` / ``BAD_REQUEST``
   The model provider or the backend failed. Retry.

``CANCELLED``
   You pressed Stop, or the connection was abandoned.

Plan the architecture first
---------------------------

A project can ask the agent to plan the application's architecture before it writes
code. It is **off** for a new project. To turn it on, open **Traceability** in the
sidebar and tick **Plan the architecture before generating** in the page header. The
choice is per project and saved with it. It costs one more model call per run, and
it does not depend on trace recording.

Each run then starts by planning the parts of the application (frontend, backend,
database, external services, agents) and what each one uses, and writes the code to
that plan. You see the plan as soon as it is made, before the agent writes code. The run
does not wait for you: look at the plan, and **Stop** the run when it is not what you want.

* **A new application.** The plan is added to the project right away as a **Component
  diagram** named *Planned architecture*. Your current view does not change. It is a normal diagram: open, edit, export or delete it.
  It takes the project's empty Component tab or a new one, never a diagram you drew. The
  run card lists the components, with **Open the diagram**, while the run goes on and after it.
* **An edit.** The agent starts from the planned diagram as it is now, your changes
  included. Most edits leave it as it is and the card says so. When an edit changes the
  architecture, the card offers **Update the diagram** during the run, and asks first,
  because changes you made since the run started would be lost.
* **The plan could not be made.** The card says so, and the run goes on without one.

The run keeps to the plan it made. Changes you make to the diagram while it works are
kept, and count from the next run. If you delete the diagram, it does not come back by
itself. It stays when the run is stopped or fails.

The card offers **Add the diagram to the project** when the diagram is not in the
project, for example because you deleted it or because the project already had five
Component diagrams.

The diagram shows what the agent *planned*. Nothing checks that the finished code
matches it. The agent does not read Component diagrams you drew yourself.

Finish now or Stop
------------------

**Finish now** tells the agent to stop working and run its final checks on
what it has made. It stops at its next step (the step in progress still
finishes), then the run checks and packages the result as any finished run,
without spending more turns on repairs: what the checks find is reported on
the card. Use it when the
change you asked for is done but the agent is still working, for example
writing and running its own test scripts. The finished card says the run
finished early at your request, and its checklist shows the items that were
not done. The button is disabled once the final checks have begun, since there
is nothing left to cut short, and it is shown only when the server offers it.
If the request does not reach the run, the card says so and the run keeps
working; try again or use Stop.

**Stop** ends the run at once and skips what is left, the checks included. If
the run had written files, they are kept: the card reads **Stopped — files
kept**, offers **Download**, and says whether the run had reached its final
checks (if not, nothing was built, started or checked). A follow-up request
edits these files, as it would after a finished run. A stopped run is never
pushed to GitHub on its own. The stop button of the message box ends the
assistant's reply only: a run that is working goes on.

**If the progress stream goes quiet** for 60 seconds the editor closes it and
tells you the run may still be finishing on the server — it does not pretend the
run froze. The stream reconnects automatically up to four times before giving
up.

**Reloading the page does not cancel a run.** A small pointer (run id and
project id only — no key, prompt or content) is kept so the editor can reattach
to a run in progress and replay the events you missed.

**Closing the page can stop a run.** A server may stop a run when nobody has
been connected to it for a while. The running card then says for how long. The
card of a run stopped this way says that nobody was connected; its files are
kept, as after a Stop.

**Opening another project stops a run.** The editor asks first, and *Keep it
running* leaves everything as it is. The run belongs to its own project: open
that project again and its card comes back with the files the run had written.
Deleting the project stops the run too, and its files are lost.

**Resuming an interrupted run.** When the server restarts during a run, or stops
it because no browser reconnected in time, it keeps the run's last saved step
when it can. The run card then offers **Resume**: the run continues from that
step on a new card, with the same request and model it started with. Resume is
not offered for a run you stopped or one that finished, and it is offered only
in the tab that started the run, before a reload or a newer run (the editor
keeps the run's request only in that page's memory).

Changing an application you already generated
---------------------------------------------

Ask for a change in the same project and the agent switches to *modify* mode:
it starts from the previous run's output and edits it, instead of regenerating
everything. This works while the previous run is still within the server's
retention window (about 30 minutes by default); after that you get a fresh
build. A run you stopped after it had written files counts as the previous run.

Starting from a GitHub repository
---------------------------------

The agent can keep building on any GitHub repository, whether BESSER made it or
not. In the GitHub menu in the top bar choose **Start from a GitHub repository…**
(or **Continue from GitHub** in the project hub), sign in if prompted, then paste
a link such as ``github.com/owner/repo`` or pick the repository and branch.

The repository opens as a **new project**, linked to the repo at that commit,
and your next request edits that application's code as it is on GitHub:

- **A BESSER repository** opens with the model stored in it.
- **Any other repository**: BESSER reads its data classes (SQLAlchemy, Django,
  Pydantic or dataclass models) and draws them as a class diagram. A banner on
  the canvas says which files the model came from; edit it, then click
  **Accept model**, or **Discard** it to work on the code alone. When BESSER finds
  no database models, it can have an AI model read the code (schemas,
  migrations, entity classes) and propose the diagram, marked as an AI reading,
  but only after you agree (see below). When neither works, or you decline,
  the canvas starts empty and the agent works on the code.

While a project is linked, a line above the chat shows the repository, its
branch and whether your model is saved there; click it to open the GitHub
panel. Importing never overwrites the project you currently have open.

When a run updates an existing application, its card shows **What changed**:
how the model differs from the one the app was built from, and the code files
the agent wrote, edited or deleted.

.. _spec-driven-model-offer:

When the change you asked for adds to the data model ("add a Course that groups
quizzes"), the run adds the new classes, new attributes of existing classes and
new enumeration literals to the model it builds from. The card then lists what
the run added to the model, with two buttons:

* **Update my diagram** loads the run's class diagram into your project. The
  classes and attributes that were already there keep their place on the canvas;
  your other diagrams are not touched.
* **Not now** leaves your diagram as it is and folds the offer to one line,
  **Show what the run added to the model**, which opens it again for as long as
  the server keeps the run.

The editor never loads it on its own: the run works the change out with an AI
model, which can be wrong, and you may have edited the diagram while the run was
working. If the diagram changed after the run started (or the editor cannot
tell), the card says so and offers **Replace my diagram** instead: the run's
class diagram then takes the place of yours, and the changes you made to it since
the run started are lost.

A project set to push every finished run to GitHub gets this model with the push
(see `Saving the result to GitHub`_), so its card offers nothing. A model you
took from the card is not taken or asked about again when you later save the run
to GitHub; if you keep your own model when saving it, the card folds the offer as
**Not now** does. The run's model stays available as long as its download.

Coming back later
~~~~~~~~~~~~~~~~~

A finished run stays on the server for a limited time, but a project linked to a
repository can always continue. Ask for a change, even days later, and the agent
works on the code on GitHub rather than rebuilding the app. The chat first says
what was done last, what was still open and which commits are new.

- If GitHub has newer commits, they come into your project first.
- If GitHub has newer commits and your model has changes not saved there, nothing
  runs: use **Save to GitHub** in the GitHub menu to merge them, then ask again.
- If BESSER cannot read the repository, for example because this tab is not
  connected to GitHub, it asks before rebuilding from your model.

Each time you push a run to GitHub, BESSER also keeps a short section in the
repository's ``AGENTS.md`` with the same recap, for your team and for other coding tools. BESSER
rewrites only that section; anything else you write in the file stays, and the
agent reads it as notes about the code on later runs.

.. _github-ai-reading:

Reading a repository with AI
~~~~~~~~~~~~~~~~~~~~~~~~~~~~

Nothing in a repository is read with AI unless you agree. When BESSER cannot
read the data classes directly, it asks first, from every place that opens a
repository (the project hub, the GitHub menu and the chat):
it can send a short excerpt of the code, up to about 40,000 characters with
secret files and keys removed, to the AI model the BESSER server uses. That
model may be run by a third-party provider, so the excerpt leaves BESSER's
server. **Read with AI** sends it and opens the proposed model; **Not now**
opens the repository without a proposal, and the agent can still work on its
code.

Saving the result to GitHub
---------------------------

*Save to GitHub* on a finished run card creates a new repository, or pushes into
the project's linked one. If a repository with the chosen name already exists the
dialog tells you to push to it as an existing repo rather than silently
overwriting.

A push changes only what the run changed. It is compared with the commit the run
started from: files the run did not touch are not sent, an executable file stays
executable, and what the run never held is left alone, such as ``build/`` and
``dist/`` output, ``*.db`` files, symlinks and secret ``.env`` files. A file the
run deleted is deleted; a run that did not start from the repository (a first
generation from the model) never deletes anything, so the repository's README
and other files stay. A push that changes nothing makes no commit, so
pushing the same run twice is harmless. The result counts the files changed.

A run gets the required links of your class diagram open in both directions, so
that its forms ask for them. When it changed the model, the push is followed by
a small commit that puts these links back as drawn, on the same branch, and
your next change starts from that commit. If GitHub refuses it, your model
counts as not yet saved: **Save to GitHub** in the GitHub menu then puts the
links right.

A push to the linked repository never reverts other people's work. If commits
landed on the branch since your last sync (a teammate's push, an edit on
github.com), BESSER merges them with the run's changes, then loads the merged
model and uses the merged code as the next run's starting point. The code is
merged by GitHub and the model element by element (see :doc:`projects`). If
they cannot be merged, the push stays on a ``besser/sync-…``
branch and the GitHub menu keeps offering its pull request. You can also choose
**Open a pull request** up front, so your team reviews the change before it
lands. Either way, when the run changed the model the editor shows that model,
counted as not yet saved to the branch until the pull request is merged.

The run's model replaces the one on the canvas only while the canvas still holds
the model the run started from. If you edited the model during the run, the
editor asks: **Take the run's model** (your edits since the run started are
lost) or **Keep my model**, which keeps your edits as unsaved changes you can
save to GitHub on top of the run's commit.
If you already took the run's model from its card, and have not edited it since,
the push neither asks nor loads it again.

Pushes go to the repository's real owner, so a project linked to an
organization's repository, or to one you collaborate on, pushes there. When
picking a repository to push to, the dialog lists only those you can write to.

Configuration
-------------

The agent runs on the BESSER Python backend (``BACKEND_URL``), under
``/spec-driven/``. Nothing extra is needed in the frontend build. The backend
decides which models the free tier offers, the cost and runtime ceilings, and
how long finished artefacts are retained; the editor reads all of that from the
backend at page load and never hardcodes it. See :doc:`ai-keys` for what is
stored in your browser.
