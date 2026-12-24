GUI Diagrams
============

GUI diagrams allow you to visually design the graphical user interface for your application without coding. These designs are powered by the BESSER GUI metamodel (based on IFML).

.. image:: ../../images/wme/gui/node_code_editor.png
  :width: 500
  :alt: GUI Editor
  :align: center

Editor Sections
---------------

1. Canvas
~~~~~~~~~

The main area where you design your interface. Each page is represented as a separate canvas area.

2. Device Preview
~~~~~~~~~~~~~~~~~

Allows you to preview how your GUI looks on Desktop, Tablet, and Mobile devices to ensure responsiveness.

3. Toolbar
~~~~~~~~~~

Provides quick access to actions like Undo/Redo, Full Screen, and **Manage Pages**.

.. image:: ../../images/wme/gui/pages_list.png
  :width: 200
  :alt: Manage Pages
  :align: center

The **Map** button next to **Add Page** opens a read-only map of the pages and the links between them, and lists pages that cannot be reached from the start page and links to pages that do not exist (see :doc:`../../editor/gui_editor`).

4. Editing Panels
~~~~~~~~~~~~~~~~~

*   **Style Manager**: Modify visual properties (colors, fonts, margins).
*   **Settings**: Bind UI elements to entities and attributes from your Class Diagram.
*   **Layer Manager**: View the hierarchical tree of UI elements.
*   **Blocks Palette**: Drag and drop components like Layouts, Forms, Charts, and Data Tables.

Generating a Web Application
----------------------------

You can generate a full-stack web application from your GUI and Class diagrams:

1.  Ensure your GUI elements are correctly bound to Class Diagram entities.
2.  Click **Generate Code**.
3.  Select **Web App**.

If the GUI diagram has no screens yet, the dialog offers **Create screens and generate**: the editor first creates one page per class, with a table and a button for each method, and then generates the application from them. Each page is headed with the name of your project, and on a phone its navigation moves above the content. Without classes and screens there is nothing to generate, and the dialog links to the class editor instead.

If the GUI diagram has screens and a class has none, for example one you added to an example project, the dialog offers **Add a page for** that class. Your other pages stay as they are and only get a link to it in their menu. Untick it to generate the screens you have.

The generator produces:

*   **Backend**: FastAPI application with SQLAlchemy.
*   **Frontend**: React application.
*   **Deployment**: Docker Compose configuration.
