The AI Assistant
================

The **Modeling Assistant** is the conversational way to build models in the
BESSER Web Modeling Editor: instead of dragging every element onto the canvas by
hand, you describe what you want in plain language and the assistant creates and
edits the diagrams for you. You stay in control — the assistant applies changes
to the live canvas, and you keep refining by chatting.

The assistant is powered by the
`modeling agent <https://modeling-agent.readthedocs.io/en/latest/>`_, a separate
BESSER service the editor connects to over a WebSocket. On the public editor at
`editor.besser-pearl.org <https://editor.besser-pearl.org>`_ the agent is hosted
for you; for a local deployment you point the editor at your own instance (see
`Running it locally`_).

.. note::
   The assistant edits **the model**. Turning a finished model into a running
   application is the job of the :doc:`Spec-Driven Agent <spec-driven-agent>`,
   which you also start from the same conversation.

Once the project has a generated application, a small **Changes go to** chip
beside the message box says whether your next change goes to *the app* (its
code) or *the model* (the diagrams). It starts on the app after a run, and on
the model when you have changed the diagrams since the run; click it to switch.
It is hidden once the run's result has expired and no linked GitHub repository
holds the app's code, as there is then no app left to change.
The assistant follows it for a change that could mean either (*"make it
nicer"*); an explicit request (*"add a Payment class"*) still does what it
says, and a question about the app (*"how do I run it?"*) is answered in the
chat.

Opening the assistant
---------------------

On your first visit the editor asks how you want to work — **Model it**
(low-code canvas) or **Describe it** (agentic workspace). Whichever you pick, the
assistant is available afterwards through two surfaces that share one
conversation:

* **The chat bubble.** A floating button in the **bottom-right corner** of the
  editor. Click it to open a compact chat card.
* **The workspace drawer.** A bottom sheet that slides up over the canvas, with
  a drag handle you can pull down to open and push up to close (Enter or Space
  toggles it, Escape closes it). The drawer replaces the floating bubble while
  it is open.

The drawer opens automatically when you create a project in *agentic* mode, or
when you load the editor with ``?agentic`` (or ``?mode=agent``) in the URL.
Whether you left the drawer open or closed is remembered for the rest of the
browser tab. No message is ever sent on your behalf — the assistant waits for
you to type.

A coloured dot next to the title shows the connection status:

* **green** — connected and ready
* **amber** — connecting
* **red** — disconnected (the modeling-agent service is unreachable)

Type a request, press Enter, and watch the assistant apply the result to the
canvas. **Escape** clears the composer and **Arrow Up** recalls your last
message.

What you can ask it to do
-------------------------

The assistant understands natural-language modeling requests such as:

* **Create a model from scratch** — *"Model a library with books, authors and
  members, where a member can borrow many books."*
* **Modify the current diagram** — *"Add an* ``email`` *attribute to Member and
  make it the identifier."*, *"Rename Book to Publication."*, *"Delete the Loan
  class."* When several links join the same two elements, such as the
  transitions *approve* and *reject* from Review to Done, say which one you
  mean: *"Delete the approve transition."* If that stays open, the assistant
  changes nothing and lists the ones that exist.
* **Add OCL constraints in plain language** — *"Add a constraint that a
  member cannot borrow more than 5 books."* The assistant authors the B-OCL and
  attaches a constraint box to the target class. (OCL is only emitted when you
  explicitly ask for it.)
* **Add a diagram** — it can create a new diagram tab of a supported type and
  switch the canvas to it.
* **Trigger code generation** — ask it to generate and it launches the same
  BESSER generator pipeline as the *Generate* menu.
* **Build a whole application** — ask for a web app and it hands the project to
  the :doc:`Spec-Driven Agent <spec-driven-agent>`.
* **Export, deploy, or import from GitHub** — the same actions available from
  the top-bar menus.
* **Ask about the trace** — *"Why does Book have an isbn?"*, *"What is out of
  date?"*, *"Which requirements are not covered?"*, *"What did you change in
  the last session?"* The answer ends with a button that opens the
  Traceability page on the matching view (lineage, coverage or timeline).
  This works only in a project that records traces, once something has been
  recorded; otherwise the assistant says so. To turn recording on, see
  :doc:`traceability`. See *Asking the assistant about
  the trace* in :doc:`../webapp/traceability-recording` for what is sent.

* **Change the screens of your app** — *"Put a chart above the orders table"*,
  *"Show only the paid orders"*, *"Make the app dark green"*, *"Translate this
  page to French"*, *"Add a page for one customer"*, *"Open the app with
  Products"*. The assistant knows the page you have open and the element you
  selected, so *this* and *here* work.

Suggested **quick actions** appear as one-click chips underneath the
assistant's replies (for example *Generate web app*, *Open the GUI*, *Replace* /
*Keep both* when an import would collide, or *Try again* after a recoverable
error). Most chips simply send their text as your next message; a couple are
purely local — *Review the model* closes the chat so you can see the canvas,
and the GUI chips switch the active diagram.

Review a change
---------------

For a small first request, open the library model from
:doc:`../tutorials/first-project` and ask:

.. code-block:: text

   Add an integer attribute named publication_year to the existing Book class.
   Keep Author and the written_by association unchanged.

.. figure:: ../images/wme/v8/assistant-result.png
   :width: 520
   :alt: Modeling Assistant response confirming an attribute was added to Book, with a Review the model action

   A captured response from the hosted assistant. **Review the model** returns
   you to the canvas to inspect the change.

Check that ``Book`` now contains ``publication_year: int`` and that ``Author``
and the association are unchanged. Click **Quality Check** in the top bar
and resolve any reported model errors before generating code.

The reply can vary between runs. A **Modified** response confirms an edit was
applied; use the canvas and Quality Check to inspect the resulting model.
That check validates the model, not the behaviour of a generated application.

When only some of the changes could be made, the reply says how many, which ones,
and which not with the reason, for example *"I made 2 of the 3 changes."* The mark
under the reply names the diagram they were applied to.

You can keep working on your screens while the assistant answers: only the
pages it changed are replaced. If you changed the same page meanwhile, you
choose which version to keep. **Undo this change** under the reply takes back
what the assistant changed; under later messages the button is called **Undo the
assistant's last change**, and it takes back one change after the other, up to the
last ten. If you changed a page after the assistant did, it asks first: undoing
also removes your later changes on that page. What you did on other pages stays.
Reloading the editor ends this list.

.. _assistant-undo:

Undoing a change
~~~~~~~~~~~~~~~~

Write *"undo that"*, in your own words and language, and the assistant takes back
what it changed for your last request: in every diagram that request touched, also
when another one is open. The reply names the diagram and repeats what is undone.
Say it again to take back the request before. The assistant remembers about ten
changes, and always the whole last request; reloading the editor ends this list.

What you did since stays. If you changed the very same element, or attached
something to an element the assistant added, the assistant asks before it undoes
your change too; an element that was there before goes back to its old place and is
never removed. It also asks when code was generated after the
change, because the undo leaves generated code as it is; a generation that is
running goes on with the model it started with.

*"Undo the due date"* names one part of a change: the assistant removes that part and
keeps the rest.

Supported diagram types
-----------------------

The assistant can create and edit ten of the editor's twelve diagram types:

* Class diagrams (including OCL constraints)
* Object diagrams
* State machine diagrams
* Agent diagrams
* User diagrams (user profiles)
* GUI (no-code) diagrams
* Quantum circuit diagrams
* BPMN diagrams
* Component diagrams
* Deployment diagrams

**Neural network diagrams are not supported** — the chat bubble is hidden while
an NN diagram is active. The assistant does not edit Knowledge Graphs either.

Diagrams are laid out by a deterministic layout engine so results are stable and
readable, not scattered across the canvas.

Voice and file input
--------------------

Beyond typing, you can:

* **Speak your request** — the microphone button appears when your browser
  grants microphone access. Recording stops automatically after 60 seconds. Your
  message first appears as *"🎤 Transcribing…"* and is replaced by the
  transcript once the agent returns it.
* **Attach files** (up to **10 MB each**) — for example a screenshot, a
  hand-drawn sketch, or an existing model to convert into a B-UML diagram. Use
  the paperclip, drag files onto the chat, or paste a long block of text (over
  3000 characters is automatically turned into a ``.txt`` attachment).

Safety and limits
-----------------

**Rate limits.** Requests are throttled per browser tab. Heavier operations
(generation, deploy, export) are throttled more aggressively than plain chat.
When you hit a limit the assistant tells you how long to wait.

**No API key by default.** Out of the box the assistant runs on the service's
own model credentials under those rate limits. Supplying your own key removes
that dependency — see :doc:`ai-keys`.

**Prompt-injection guard.** The assistant's replies can carry structured
actions. Actions with real side effects — anything that changes your model,
imports a repository, exports, deploys, or starts a paid generation run — are
honoured **only** when they arrive as the whole structured reply, never when
found inside ordinary prose. A JSON blob smuggled into a message (for example
through an uploaded file) therefore cannot mutate your project or start a run.

**Undo.** Write *"undo that"* to take back the assistant's last change: see
:ref:`assistant-undo`. Your own changes undo with :kbd:`Ctrl+Z`.

**Report an issue.** The chat header has a *Report an issue* button that opens a
pre-filled GitHub issue containing the recent conversation context.

Privacy
-------

Your messages and the diagram data needed to answer them are sent to the
modeling-agent service. Projects themselves stay in your browser — the assistant
is sent a snapshot of the current project so it can reason about it, not a copy
that is stored. The chat header links to a privacy summary.

When the project records traces, each message also carries a bounded summary of
the trace (recent operations, requirements, out-of-date links and the history of
the elements your message names), never generated file contents. Nothing of the
trace is sent when recording is off or nothing has been recorded.

Recording is **off** for a new project: you turn it on with the switch at the
top of the project's Traceability page. From then on every message carries this
summary. It includes who made each change, by name (the project owner's name as
entered in the project settings, or "anonymous"), and the values of the changes
it lists: names, types, and also longer values such as a method's code or a
constraint's expression, each cut at 500 characters. Turning recording off again
keeps this out of your messages; the trace already recorded stays in your
browser and is no longer sent.

While recording is on, the assistant also lists the requirements a long request
for a class diagram states and reports which classes realize each one, for the
trace's Requirements view. This takes one more, small LLM call per such request;
with recording off the assistant skips it.

Research study mode
~~~~~~~~~~~~~~~~~~~

For facilitated research studies the editor has an opt-in study mode. It is
off unless you open the editor through a study link, one ending in
``?study=<label>`` (links of the older form ``?pilot=<label>`` work the same
way). The label is a short code such as ``P3`` that identifies a study
session, never your name or email. Links without it record nothing. The
editor removes the label from the address bar once it has read it; study mode
then lasts until you close the tab.

While study mode is on, a notice under the chat says so, and the following
is recorded against the label and a random per-tab session id:

- your assistant prompts (up to 2000 characters each) and what the assistant
  did with each one;
- a summary of each Spec-Driven Agent run (outcome, duration, model, tokens,
  cost and validation results) and its step-by-step trace, which includes the
  start of your instructions;
- when you download the generated code, push it to GitHub, or continue from a
  repository.

The records go to the BESSER server the editor is connected to, and only if
its operator has turned study collection on (``BESSER_TELEMETRY_ENABLED``).
Study mode lasts for the browser tab: close the tab to stop it. The server
side, including storage, is documented in the BESSER backend's *Web Editor
Backend* page.

Running it locally
------------------

The assistant is optional: the editor works without it, but the chat only
connects when a modeling-agent service is reachable. When running the editor
from source, point it at your agent instance with the ``UML_BOT_WS_URL``
environment variable (default ``ws://localhost:8765``). See
:doc:`../reference/environment` for the full variable list and the
`Modeling Agent setup guide <https://modeling-agent.readthedocs.io/en/latest/getting_started.html>`_
for how to run the service.

.. note::
   Code generation, validation and B-UML export triggered from the assistant
   still rely on the BESSER backend at ``http://localhost:9000/besser_api``.
   Start it alongside the editor and the modeling agent for the full
   experience.
