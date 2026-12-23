Using the Web Modeling Editor
=============================

This guide explains how to use the BESSER Web Modeling Editor.

Accessing the Editor
----------------------

You can access the BESSER Web Modeling Editor in two ways:

1. Public online version: Visit `editor.besser-pearl.org <https://editor.besser-pearl.org>`_ in your web browser
2. Local deployment: Deploy the editor locally by following the instructions in :doc:`./deploy_locally`

Dashboard Structure
-------------------

.. note::
   The BESSER Web Modeling Editor is organized around **projects**. Projects allow you to group related diagrams together, manage multiple models within a single workspace, and maintain better organization of your work. A project can contain multiple diagrams of each type.

.. image:: ../images/wme/editor/wme_docs.png
  :width: 800
  :alt: WME Dashboard
  :align: center

The numbered elements in the interface are described below.

1. File Menu
~~~~~~~~~~~~

The *File* menu provides project and diagram management:

- *New / Open / Import Project*: Opens the project hub where you can create a blank project, build a class diagram from data (spreadsheet files or a statistics API), open a recent one, import an existing project, or continue from a GitHub repository. Diagram types available in a project: Class, Object, State Machine, Agent, User, GUI No-Code, Quantum Circuit, Neural Network and BPMN — up to five diagrams of each.
- *Load Template*: Start from one of the bundled templates (class-diagram patterns, agents, state machines, BPMN processes, neural networks, quantum circuits, or two complete example projects).
- *Export Project*: Export your project or the current diagram in B-UML, JSON, SVG or PNG format.
- *Import Diagram*: Add a single diagram to the current project from ``.json``, ``.py``, ``.bpmn`` or ``.xml``. A B-UML ``.py`` file you exported and edited can update its diagram and keep the layout (see :doc:`projects`).
- *Import Class Diagram from Image*: Use AI to convert a picture of a class diagram into a model.
- *Import Class Diagram from KG*: Import a class diagram from a knowledge graph file (TTL/RDF/JSON).

2. Generate Menu
~~~~~~~~~~~~~~~~

Once your model is complete, use the *Generate* menu to produce code using the
`BESSER code generators <https://besser.readthedocs.io/en/latest/generators.html>`_.
Select a generator from the dropdown and the output will be downloaded to your machine.

3. Deploy Menu
~~~~~~~~~~~~~~

The *Deploy* menu lets you publish your generated application:

- **Connect GitHub to Deploy**: Sign in with GitHub (appears when not yet authenticated).
- **Publish Web App to Render**: Deploy the generated web application to
  `Render <https://render.com>`_ for cloud hosting. Requires a connected GitHub account.

4. Community Menu
~~~~~~~~~~~~~~~~~

The *Community* menu connects you with the BESSER community:

- **Contribute**: Opens the BESSER contribution guide on GitHub.
- **GitHub Repository**: Opens the BESSER GitHub repository.
- **Send Feedback**: Opens a feedback dialog to share your experience with the team.
- **User Evaluation Survey**: Opens an evaluation survey to help improve the editor.
- **Report a Problem**: Opens the GitHub issue tracker to report bugs.

5. Help Menu
~~~~~~~~~~~~

The *Help* menu provides guidance and information:

- **How does this editor work?**: Overview of the editor's features: one
  section per diagram type, and a *GitHub* section on keeping a project in a
  repository.
- **Start Tutorial**: Launches an interactive walkthrough of the editor.
- **Keyboard Shortcuts**: Displays available keyboard shortcuts.
- **About BESSER**: Information about the BESSER project.

6. Quality Check
~~~~~~~~~~~~~~~~

On a class diagram, **Quality Check** has two entries:

- Use **Quality Check > Syntactic check** to validate your model.
  The editor checks for errors including duplicate class names, invalid OCL
  constraint syntax, and structural model consistency. Validation results are
  displayed with specific error messages.
- Use **Quality Check > Semantic check** to verify the satisfiability of the
  model and its OCL constraints. Note that the semantic check performs a bounded analysis.
  See the `docs <https://besser.readthedocs.io/en/latest/examples/semantic_check_example.html>`_
  for details.

7. GitHub and Utilities
~~~~~~~~~~~~~~~~~~~~~~~

The right side of the top bar provides quick-access utilities:

- **Theme toggle**: Switch between light and dark mode.
- **Star**: Star or unstar the BESSER GitHub repository (when signed in).
- **GitHub**: one control for everything GitHub. Signed out it reads
  **Connect**; once you are signed in the Deploy menu becomes available
  and the control reads **Link to GitHub** until the project has a repository.
  For a linked project it shows the repository and a dot for its state (in sync,
  unsaved model changes, or new commits on GitHub). Click it for a menu to save
  the model, get the latest version, see the history, open the repository,
  change or unlink it, and sign out (see :doc:`projects`).

8. Left Sidebar
~~~~~~~~~~~~~~~

The left sidebar provides navigation and diagram management:

- **Diagram type tabs**: Switch between diagram types — Class, Object, State
  Machine, Agent, BPMN, Component, Deployment, User Profile, Neural Net, GUI, KG
  (knowledge graph) and Quantum.
  Types you have hidden through *Modeling Perspectives* do not appear here.
- **Diagram tabs**: Within each type, tabs above the canvas let you switch
  between diagrams of that type. The **+** button adds one (up to five per
  type); double-click a tab to rename it.
- **Agent Customization**: Expanding the Agent entry reveals the agent
  configuration page.
- **Settings**: Opens the project settings page.

9. Palette
~~~~~~~~~~

The palette contains the shapes and elements you can drag and drop onto the canvas. The available elements change depending on the active diagram type. For class diagrams, the palette includes:

- **Class** (with attributes only)
- **Class** (with attributes and methods)
- **Abstract Class**
- **Interface**
- **Enumeration**
- **OCL Constraint**

Other elements like Associations, Generalizations, and Association Classes are created by connecting elements directly on the canvas.

10. Canvas
~~~~~~~~~~

The canvas is the main drawing area where you design your model. You can:

- Drag elements from the palette onto the canvas.
- Connect elements by clicking and dragging from connection points.
- Double-click elements to edit their properties. While the properties panel is
  open, clicking anywhere else (another element, several elements, or the
  empty canvas) closes it; double-click an element to open it for that element.
- Pan and zoom to navigate large diagrams.
- Find an element by name: press *Ctrl+K* (*Cmd+K* on a Mac) and type part of
  the name of a class, attribute, method, state or other element. The list
  covers all diagrams of the project except the GUI, quantum circuit and
  knowledge graph ones; choosing an entry opens its diagram and centres the
  canvas on the element.

11. AI Assistant
~~~~~~~~~~~~~~~~

The **Modeling Assistant** is the chat button in the bottom-right corner, or the
drawer that slides up over the canvas. Describe what you want in plain language
and it builds and edits the diagrams for you; ask it to generate and it either
runs a BESSER generator or hands the project to the Spec-Driven Agent, which
assembles a whole application. See :doc:`ai-assistant`,
:doc:`spec-driven-agent` and :doc:`ai-keys`.
