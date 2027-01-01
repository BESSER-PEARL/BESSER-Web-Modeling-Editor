Generate code from a diagram
============================

**Goal:** download deterministic generated code from a reviewed model.
This uses the **Generate** menu and does not need an AI key.

1. Open the diagram you want to generate from.
2. Use **Quality Check** (on a class diagram, **Quality Check > Syntactic
   check**) and fix the model errors it reports.
3. Open **Generate** and choose a target compatible with the diagram.
4. Complete any generator settings and download the result. A message names the
   downloaded file.
5. Read the generated project's run instructions before starting it locally. A
   web application comes as a ZIP file, and the message gives one command that
   unpacks it and starts the app: copy it, paste it in Terminal (macOS and
   Linux) or PowerShell (Windows) and press Enter. The computer needs Python
   3.11 or later and Node.js 22 or later. The command looks for the file in
   your Downloads folder; if it is somewhere else, change the command, or unzip
   the file yourself and follow the README inside. A phone can download the
   file but not start the app; it can open the running app in the same network.

The class diagram is checked before it is generated, also for a web application
and when you ask for code in the chat with another diagram open. When it has
errors, the class diagram opens with all of them in one list; click one to go
to its class or line. When it only has warnings, you are asked whether to
generate anyway.

.. figure:: ../images/wme/v8/generate-python.png
   :width: 700
   :alt: Code Generation menu showing OOP and the Python Classes target

   For Python classes, choose **Generate > OOP > Python Classes**.

Choose a target
---------------

.. list-table::
   :header-rows: 1
   :widths: 35 35 30

   * - Result
     - Generator
     - Required diagrams
   * - Python classes
     - OOP > Python Classes
     - Class
   * - Database schema
     - Database > SQL DDL
     - Class
   * - REST backend
     - Web > Full Backend
     - Class
   * - Web application
     - Web Application
     - Class and a linked GUI No-Code diagram
   * - Conversational agent
     - BESSER Agent
     - Agent, with its components configured

The dialog of a generator shows its main settings first; the rarely needed ones
are under **More options**, which is open when the project already changed one.

For the full list and generator options, use the
`BESSER generator catalogue <https://besser.readthedocs.io/en/latest/generators.html>`_.

Add features with AI
--------------------

For application features the templates do not provide, or a different stack,
ask the assistant to generate an application with those requirements. This
starts a :doc:`spec-driven-agent` run with a provider and a budget.

Save the model too
------------------

A code download is not a project backup. Use **File > Export Project** to
save the model and reopen it later. See :doc:`projects`.
