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

The wand in the toolbar, and **Generate from class diagram** on an empty page, create screens for the classes of the class diagram. A dialog shows what will be made; every class can be left out or added there.

* **Overview**: the start page, with cards that count the records of the classes (up to eight) and up to two charts of classes with an enumeration attribute.
* **A list page per class**: a table that starts with what names a record. A click on a row opens its record.
* **A record page per class**: the fields of one record, the class's methods as buttons, a form to edit it, and a table for each kind of related record. **Add** in such a table already fills in the open record.

Parts of a class (composition) and classes that only link two others get no page of their own unless you tick them: they are shown on the pages of the records they belong to. An abstract class has no records of its own, so its subclasses get the pages.

The pages share a navigation panel that shows the project's name, or the class diagram's title while the project still has its default name. On a phone the panel becomes a header above the content. The pages share one set of ``.screen-*`` class rules for their layout and colours.

What the button does later depends on the pages:

* **The class diagram has new classes, associations or attributes**: the dialog offers the missing pages, related tables and columns. The pages you have, and your changes to them, stay.
* **The open page is empty**: **Fill page** puts the list of one class on it and leaves the other pages alone.
* **You want to start over**: **Replace all pages by new screens** keeps the pages it replaces until you close the browser tab. **Restore the previous screens**, in the message and in the dialog, brings them back.

When the Class Diagram Changes
------------------------------

A page keeps the ids of the classes and attributes it shows. After a rename the editor updates the pages the next time the GUI is opened; a label you wrote yourself stays. Association ends have no id: a column whose end was renamed is reported as lost.

When a page shows something that no longer exists, a notice on the canvas counts the settings that lost their class or field. **Review** lists them by page: choose another class, open the component, remove it, or remove the whole page. The same list is shown in the dialog before a web app is generated, where those parts stay empty.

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
