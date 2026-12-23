GUI Editor
==========

The GUI Editor enables the visual design of graphical user interfaces for BESSER applications. It leverages the power of **GrapesJS**, a popular open-source web builder framework, to provide a rich, drag-and-drop editing experience.

Features
--------

* **Visual Canvas**: A WYSIWYG (What You See Is What You Get) canvas where you can design your UI.
* **Component Library**: A set of standard HTML/CSS components (Blocks) that can be dragged onto the canvas.
* **Style Manager**: A panel to style selected components (typography, dimensions, decorations, etc.) without writing CSS manually.
* **Layer Manager**: View and manage the hierarchy of DOM elements on your page.
* **Code Export**: View and export the generated HTML and CSS code.
* **Navigation Map**: A read-only graph of the GUI's pages and the links between them.

Usage
-----

1.  **Create a Project**: Start a new project and select "GUI" as the diagram type.
2.  **Drag Components**: Open the Block Manager (usually on the right) and drag elements like "Text", "Image", "Link", or "Grid" onto the canvas.
3.  **Style Elements**: Select an element on the canvas and use the Style Manager to adjust its appearance.
4.  **Preview**: Switch to preview mode to see how your interface behaves.

Default Screens
---------------

**Generate GUI** replaces the GUI's pages with one page per class of the class diagram: a navigation panel, a table of the class's records and a button per method. The panel shows the project's name, or the class diagram's title while the project still has its default name. On a phone the panel becomes a header above the content. The pages share one set of ``.screen-*`` class rules for their layout and colours.

Pages
-----

The **Pages** panel lists the pages in the order of the menu, with the address of each page. **Add Page** makes a page with the menu and the footer of the open page. The **⋯** button of a page opens its actions:

* **Set as start page**: the app opens on this page. Without a choice it opens on the first page.
* **Move up**, **Move down**: change the order of the pages. The start page stays the start page.
* **Rename page**: also renames the page in the menus, where they show its name. The address stays, so that links from outside the app keep working.
* **Change address**: links to the page follow. Two pages never have the same address: the second page called "Author" gets ``/author-2``.
* **Duplicate page**: copies the content, with styles and element ids of its own. Personalized variants are not copied.
* **Delete page**: also removes the page's links from the menus, headers and footers. The question before deleting names the links and buttons in the content of other pages that open it: these stay.

Every page has its own copy of the menu, and the editor keeps the copies in step, personalized variants included. It treats a menu as a list of pages when the menu names at least two of them; a menu of other links is left alone. The link to the open page is marked on the canvas and in the generated app.

To give all pages the same menu or footer, select it on one page and click **Use on all pages** in its settings. Personalized variants keep the one they have.

Links
-----

The settings of a link start with **Goes to**: a page of the GUI, chosen from a list, or a web address. ``example.com`` becomes ``https://example.com``, and an e-mail address becomes a ``mailto:`` link. **Opens in** chooses the same or a new tab.

Navigation Map
--------------

The **Map** button next to **Add Page** in the Pages panel opens a map of the GUI's pages and the links between them. The map is read-only: links are changed on the pages themselves.

* **Links are resolved like the generated app**: a navigate button points at its target page by id (or, failing that, by name). A link points at the page it names in ``data-navigate-to``, or else at the page with the address in its ``href``; ``/`` is the start page. A table, a card list or a form points at the page set in its settings.
* **Navigation bar hub**: links inside a nav bar, header or footer appear on every page, so they are grouped into one *Navigation bar* node instead of being drawn from each page.
* **Layout**: pages are arranged in columns by the number of clicks from the start page; pages that cannot be reached sit in a last column. A page that shows one record is opened from a list, so it is not reported as unreachable.
* **Needs attention**: lists pages that cannot be reached from the start page and links that point to a page that does not exist.
* **Navigation**: clicking a page opens it in the editor; clicking a broken link opens its page with the link selected.

Integration
-----------

The GUI Editor is integrated into the BESSER Web Modeling Editor via the ``GraphicalUIEditor`` component. It wraps the GrapesJS editor instance and handles the persistence of the designed template.
