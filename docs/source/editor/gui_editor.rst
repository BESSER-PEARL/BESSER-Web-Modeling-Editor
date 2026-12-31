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

The wand in the toolbar, and **Generate from class diagram** on an empty page, create screens for the classes of the class diagram. A dialog shows what will be made; every class can be left out or added there.

* **Overview**: the start page, with cards that count the records of the classes (up to eight) and up to two charts of classes with an enumeration attribute. An enumeration that a class inherits is charted once, for the first class that has it.
* **A list page per class**: a table that starts with what names a record. It shows up to six columns, chosen by what the class diagram says: the declared key first, then what every record has (a value of an enumeration, then a required related record, then the other required attributes), then what may be missing (a related record or a value of an enumeration, then the other attributes). The columns keep the order of the class. Add others in the table's settings; the dialog below offers a column only to a table with fewer than six. A click on a row opens its record. When you add a button that works on a row of such a table, the table gets a column to select a row in.
* **A record page per class**: the fields of one record, the class's methods as buttons, a form to edit it, and a table for each kind of related record. The form asks first for what a record cannot be saved without, has its fields beside each other where the page is wide enough, and ends with a list to choose the records of a many-to-many relation from (the authors of a book), which exist on their own. **Add** in such a table already fills in the open record. The form leaves out what the server sets (an id, ``created_at``), passwords, and a one-to-one relation that is stored with the other record. A page whose class has the same name in the singular and plural is called "Equipment details".

Parts of a class (composition) and classes that only link two others get no list page unless you tick them: they are shown on the pages of the records they belong to. A link with attributes (the grade of an enrollment) is a row there beside the other record, and has a record page of its own to open and edit it. An abstract class has no records of its own, so its subclasses get the pages.

A menu of up to eight lists has them in the order of the classes. A longer menu is grouped: a class whose records each need a record of exactly one other class of the menu is listed below that class, set in (the invoices below their contracts, the payments below the invoices). A class that needs none, or two, stays on the first level. The links are ordinary links of the page: move them, or remove the class ``screen-link-below`` from one, as you like. When you delete a page of the first level, the lists below it move to the first level.

The pages share a navigation panel that shows the project's name, or the class diagram's title while the project still has its default name. Its header follows when you rename the project later, on every page; a header you wrote yourself stays as it is. Undo does not bring an earlier name back. On a phone the panel becomes a header above the content, with the links behind a menu button. ``features/editors/gui/navigation/menuButton.ts`` adds the button to every menu of three or more links, also those of templates and of the assistant, in the phone view of the canvas; it is not saved with the page, and the generator adds its own. The pages share one set of ``.screen-*`` class rules for their layout and colours.

What the button does later depends on the pages:

* **The class diagram has new classes, associations or attributes**: the dialog offers the missing pages, related tables, columns and fields of edit forms. The pages you have, and your changes to them, stay.
* **The open page is empty**: **Fill page** puts the list of one class on it and leaves the other pages alone.
* **You want to start over**: **Replace all pages by new screens** keeps the pages it replaces until you close or reload the browser tab. **Restore the previous screens**, in the message and in the dialog, brings them back, also after you left the diagram and opened it again. After more than one replacement it goes one step further back each time, past generated pages you did not change. The GUI the pages belong to has to be open; otherwise a message says that nothing was restored.

Naming the Pages
----------------

The user guide describes the dialog (:doc:`../user-guide/diagrams/gui-diagram`, *Name the
pages*). What the code does:

* ``features/editors/gui/screenNames.ts`` decides the names. A ``ScreenNaming`` is a
  ``mode`` (``default``, ``prefix`` or ``suffix``), the ``text`` of the word and ``custom``, the names
  the user gave, by class id. ``pageNamesOf(cls, naming)`` returns the names of one
  class's pages (``list``, the candidates for ``record``, and ``label``, what the class is called in the
  texts of its pages). The word is joined **as typed**, with no separator of its own, and the result is
  trimmed; a blank word is none. A custom name wins over the word, and the record page of a custom name is
  ``<name> details``, or ``<name> record`` when the name already ends in "details".
* The page remembers how it was named in the GrapesJS page property ``page_naming``
  (``PageNaming``: ``classId``, ``how`` = ``prefix``, ``suffix`` or ``custom``, and the ``text``). It is
  absent on a page called as its class is. Pages are tied to classes by id, so the class
  diagram keeps its names. ``namingOfPage`` reads it; ``inheritedNaming(pages)`` is the word the pages
  already carry, which pages added later get too.
* ``defaultScreens.ts`` (``buildDefaultScreens(editor, appName, listed, naming)``) and ``screenAdditions.ts``
  (``applyAdditions(editor, chosen, naming)``) build pages from ``pageNamesOf``; ``namedRef`` puts the naming
  on the page reference, and ``addPage`` sets ``page_naming``.
* ``screenRenames.ts`` renames pages that exist: ``pagesOfClasses`` lists each class with the name of its
  page, ``renamePages`` renames it and gives the texts that repeat the name (title, back links, the card of the
  overview) the new one, and keeps the page of one record unrenamed when another page already has the name
  (``recordsKept`` in the message). It sets or clears ``page_naming``: a page given the class's own name again is
  not marked.
* ``GenerateScreensDialog.tsx`` produces a ``ScreensRequest`` (``create``, ``add`` with optional ``naming`` and
  ``renames``, ``fill``, ``restore``) and ``GraphicalUIEditor.tsx`` runs it. In ``add``, pages are renamed
  **first**, so pages added in the same request are placed among the names the pages have now. The request
  carries ``naming`` only when it differs from what it implies (nothing for ``create``, the inherited word for
  ``add``).
* **Known limit:** *Replace all pages by new screens* sends ``create`` without ``naming``, so the pages start from the
  class names again. Making it apply the dialog's names is an open improvement.
* The trace reads ``page_naming`` (``namingRule`` in ``shared/traceability/guiModelDiff.ts``) and links the page
  to its class with a rule that starts with ``PAGE_NAMED_RULE`` ("Page named by the user"): see :doc:`../webapp/traceability-recording`.
* Tests: ``features/editors/gui/__tests__/screenNaming.test.ts``, ``GenerateScreensDialog.test.tsx`` and
  ``guiRegenerationTrace.test.ts``; ``shared/traceability/__tests__/traceGui.test.ts``. Strings are under
  ``editors.gui.generateScreens.naming`` in ``packages/i18n/en/webapp.json``.

When the Class Diagram Changes
------------------------------

Pages keep the ids of what they show, and the names it had when they were written (``modelNames`` in the GUI model). After a rename of a class, attribute, association end, method or enumeration value, all pages take the new name, whether the page editor is open or not: columns, form fields, conditions, formulas, chart settings, map layers, buttons and the personalized versions of a page. A label you wrote yourself stays. A name that is empty or that two things share is not taken over until it is unique. Something that was deleted and drawn again under the same name is found by its name. A project from before these names existed opens unchanged and gets them with its next change.

An association end without a role is called like the class it leads to. When several associations lead there, the ends are called like in the generated app: ``airport`` and ``airport_1`` for the two airports of a flight, shown as "Airport" and "Airport 1". Role names in the class diagram, such as ``origin`` and ``destination``, read better.

When a page shows something that no longer exists, a notice on the canvas counts the settings that no longer work: they name a class, field, method, relation or enumeration value that is gone, or a page or an agent that was deleted or renamed. **Review** lists them by page, with one entry for a field or value that several components name: choose another class, relation, page or agent, open the component, or remove what is lost. That is the column, the condition, the choice, the map layer, the chart series or the setting that names it, and the component when nothing is left to show without it. In a filter with "or" you can only choose something else. A page of a deleted class can be removed as a whole, unless it is the only one. The same list is shown in the dialog before a web app is generated, where those parts stay empty or do nothing.

The same notice tells what is new in the class diagram and on no page: an attribute, relation or enumeration value with the pages that can show it, and a class without a page. One click adds it to those tables, forms and record pages, or makes the pages of the class. **Not now** dismisses it for good. No page changes without that click.

Theme
-----

The theme is one ``:root`` rule of the GUI's stylesheet with ``--ds-*`` variables (``--ds-primary``, ``--ds-background``, ``--ds-surface``, ``--ds-text``, ``--ds-border``, ``--ds-radius``, ``--ds-font`` and others). The default screens, the ``.ds-*`` classes of assistant-made pages and new buttons read them, and the generated app receives the same rule. ``features/editors/gui/theme/theme.ts`` holds the presets and the font list.

Pages saved before the theme existed repeat its colours as literal values. The first theme change replaces those values in the rules of classes (such as ``.ds-card``), in default screens and buttons that still have their former look, and in the page and menu bar of assistant-made pages, by the variables. Other colours are left alone: a rule of the page's own design that mixes them with the theme's keeps all of its colours, and so does the text in a part that keeps its background.

In a theme with a dark background the menu panel and the heads of tables are dark surfaces (``--ds-nav``, ``--ds-table-head``) with the main colour as accent. A menu or table head whose colour was chosen by hand keeps it.

The Style panel shows a colour that comes from a variable as the colour it has now. It is replaced only when another one is picked.

The variables and the ``.ds-*`` rules come from ``gui_design_system.py`` of the modeling agent; ``features/editors/gui/designSystem.ts`` is generated from it (the command is in its header).

Blocks
------

``features/editors/gui/setup/setupPalette.ts`` lists the blocks by group and order; a block registered elsewhere is shown after them. Block names are translated under ``editors.gui.blocks`` in ``packages/i18n``.

Pages
-----

The **Pages** panel lists the pages in the order of the menu, with the address of each page. **Add Page** makes a page with the menu and the footer of the open page. The **⋯** button of a page opens its actions:

* **Set as start page**: the app opens on this page. Without a choice it opens on the first page.
* **Move up**, **Move down**: change the order of the pages. The start page stays the start page.
* **Rename page**: also renames the page in the menus, where they show its name. The address stays, so that links from outside the app keep working.
* **Change address**: links to the page follow, and keep the section or query they name (``/about#team``). Two pages never have the same address: the second page called "Author" gets ``/author-2``.
* **Duplicate page**: copies the content, with styles and element ids of its own. Personalized variants are not copied.
  A copy of a page or of a part of it (paste, the Duplicate icon, Ctrl+D) keeps to itself: a button copied with its table works on the copy of the table, a label names the copy of its field. A button copied alone keeps its table.
* **Delete page**: also removes the page's links from the menus, headers and footers. The question before deleting names the links and buttons in the content of other pages that open it: these stay.

Every page has its own copy of the menu, and the editor keeps the copies in step, personalized variants included. It treats a menu as a list of pages when the menu names at least two of them; a menu of other links is left alone. The link to the open page is marked on the canvas and in the generated app.

To give all pages the same menu or footer, select it, or a link in it, on one page and click **Use on all pages** in the settings. Personalized variants keep the one they have.

The page itself holds the version that is open: the base, or the variant of a user profile. The other versions are stored beside it (``besserBaseSnapshot``, ``besserPageVariants``), and opening one of them stores the former and starts a new undo history. A generated app takes the open version from the page and the others from their copies (``shared/utils/buildWebAppVersions.ts``).

An edit of the assistant, and its undo, changes the version that was open when it was asked for, also when another one was opened since; the reply says so. The menus of all versions follow the pages it adds, renames or removes.

Links
-----

The settings of a link start with **Goes to**: a page of the GUI, chosen from a list, or a web address. ``example.com`` becomes ``https://example.com``, and an e-mail address becomes a ``mailto:`` link. **Opens in** chooses the same or a new tab.

A page that shows one record needs to know which one, so a link or a button is offered such a page only on a page of the same class: "Edit" on the page of an order opens that order. After saving, a form can open the page of the record it saved.

Records and amounts
-------------------

**Fields shown** in the settings of the record details chooses which fields of the record appear.

Amounts are shown in one currency for the whole app. It is chosen at any table column or metric card with the currency format.

On a page that shows one record, **Which records** in the settings of a table, a card list, a key figure or a chart chooses between all records and those of the open record: the tasks of this project, the total of this order's lines, this project's tasks by status. The choices are the relations of the class diagram that lead from the class of the page to the class of the component; a chart's choice holds for all its series. The line under the sample on the canvas names the choice where it holds. On other pages there is no open record and all records are shown, whatever was chosen.

**Search box** in the settings of a card list puts a search field above the cards, as a table has one. In the app it looks in the title, the text below it and the badge of each card. The canvas draws the field where the app has it.

**Only show records where** takes conditions on the attributes of the class, joined with "and". A condition on a date is compared with a date of the calendar, with **today**, or with a number of **days before today** or **days after today**: "Due on is before today" lists what is overdue, "Starts on is on or after today" and "Starts on is on or before 7 days after today" the coming week, "Paid on is on or after 30 days before today" the last thirty days. The app takes the day from the device it is used on, each time it shows the records. A date with a time is compared with the whole day: it "is today" from midnight to midnight, and "is after today" from tomorrow on. The filter keeps the text ``due_on < 'today'``, ``'today-30'`` or ``'today+7'``.

Each setting that is one field carries the name of its label, so a screen reader says "Which records" and not only the value that is chosen. Settings with several fields, such as the conditions, name each field themselves.

Navigation Map
--------------

The **Map** button next to **Add Page** in the Pages panel opens a map of the GUI's pages and the links between them. The map is read-only: links are changed on the pages themselves.

* **Links are resolved like the generated app**: a navigate button points at its target page by id (or, failing that, by name). A link points at the page it names in ``data-navigate-to``, or else at the page with the address in its ``href``; ``/`` is the start page. A table, a card list or a form points at the page set in its settings.
* **Navigation bar hub**: links inside a nav bar, header or footer appear on every page, so they are grouped into one *Navigation bar* node instead of being drawn from each page.
* **Layout**: pages are arranged in columns by the number of clicks from the start page; pages that cannot be reached sit in a last column. A page that shows one record is opened from a list, so it is not reported as unreachable.
* **Needs attention**: lists pages that cannot be reached from the start page, links that point to a page that does not exist, and links and "go to a page" buttons that lead nowhere yet, such as the buttons of a Hero or Call to Action block as they are dropped. A link without an address whose text is the name of a page opens that page, as in the generated app, and is not listed; neither is a link to a section of the page (``#team``) or a menu entry that only opens the entries below it.
* **Navigation**: clicking a page opens it in the editor; clicking a broken link opens its page with the link selected.

Integration
-----------

The GUI Editor is integrated into the BESSER Web Modeling Editor via the ``GraphicalUIEditor`` component. It wraps the GrapesJS editor instance and handles the persistence of the designed template.
