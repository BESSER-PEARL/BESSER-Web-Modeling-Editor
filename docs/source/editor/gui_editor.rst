GUI Editor
==========

The GUI Editor enables the visual design of graphical user interfaces for BESSER applications. It leverages the power of **GrapesJS**, a popular open-source web builder framework, to provide a rich, drag-and-drop editing experience.

Features
--------

* **Visual Canvas**: A WYSIWYG (What You See Is What You Get) canvas where you can design your UI.
* **Component Library**: A set of standard HTML/CSS components (Blocks) that can be dragged onto the canvas.
* **Style Manager**: A panel to style selected components (typography, dimensions, decorations, etc.) without writing CSS manually. A change applies to the selected component, not to every component of its class.
* **Theme**: One panel for the colours, the font and the corners of all pages.
* **Layer Manager**: View and manage the hierarchy of DOM elements on your page.
* **Code Export**: View and export the generated HTML and CSS code.
* **Navigation Map**: A read-only graph of the GUI's pages and the links between them.

Usage
-----

1.  **Create a Project**: Start a new project and select "GUI" as the diagram type.
2.  **Drag Components**: Open the Blocks tab on the right and drag elements like "Text", "Image", "Link", or "Table" onto the canvas, or click one to add it.
3.  **Style Elements**: Select an element on the canvas and use the Style Manager to adjust its appearance.
4.  **Preview**: Switch to preview mode to see how your interface behaves. Links and buttons open the pages they lead to.

Default Screens
---------------

**Generate GUI** replaces the GUI's pages with one page per class of the class diagram: a navigation panel, a table of the class's records and a button per method. The panel shows the project's name, or the class diagram's title while the project still has its default name. On a phone the panel becomes a header above the content. The pages share one set of ``.screen-*`` class rules for their layout and colours.

Theme
-----

The theme is one ``:root`` rule of the GUI's stylesheet with ``--ds-*`` variables (``--ds-primary``, ``--ds-background``, ``--ds-surface``, ``--ds-text``, ``--ds-border``, ``--ds-radius``, ``--ds-font`` and others). The default screens, the ``.ds-*`` classes of assistant-made pages and new buttons read them, and the generated app receives the same rule. ``features/editors/gui/theme/theme.ts`` holds the presets and the font list.

Pages saved before the theme existed repeat its colours as literal values. The first theme change replaces those values in the rules of classes (such as ``.ds-card``), and in buttons that still have their default look, by the variables. Other colours are left alone.

The variables and the ``.ds-*`` rules come from ``gui_design_system.py`` of the modeling agent; ``features/editors/gui/designSystem.ts`` is generated from it (the command is in its header).

Blocks
------

``features/editors/gui/setup/setupPalette.ts`` lists the blocks by group and order; a block registered elsewhere is shown after them. Block names are translated under ``editors.gui.blocks`` in ``packages/i18n``.

Navigation Map
--------------

The **Map** button next to **Add Page** in the Pages panel opens a map of the GUI's pages and the links between them. The map is read-only: links are changed on the pages themselves.

* **Links are resolved like the generated app**: a navigate button points at its target page by id (or, failing that, by name), and an ``<a href>`` link points at the page whose route matches. A page's route is ``/`` followed by its lowercased name, with spaces as hyphens, and ``/`` is the first page (the start page). A custom route set with **Edit URL route** is not used by the generated app, so the map does not use it either.
* **Navigation bar hub**: links inside a nav bar, header or footer appear on every page, so they are grouped into one *Navigation bar* node instead of being drawn from each page.
* **Layout**: pages are arranged in columns by the number of clicks from the start page; pages that cannot be reached sit in a last column.
* **Needs attention**: lists pages that cannot be reached from the start page and links that point to a page that does not exist.
* **Navigation**: clicking a page opens it in the editor; clicking a broken link opens its page with the link selected.

Integration
-----------

The GUI Editor is integrated into the BESSER Web Modeling Editor via the ``GraphicalUIEditor`` component. It wraps the GrapesJS editor instance and handles the persistence of the designed template.
