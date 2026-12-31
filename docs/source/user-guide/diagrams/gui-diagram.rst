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

Shows outlines, previews the page, switches to full screen, shows the HTML and CSS, undoes and redoes, and empties the open page (the other pages and all styles stay). Every icon shows its name when you point at it.

**Preview** (:kbd:`Ctrl+P`) hides the panels. Menu links and buttons open the pages they lead to, as in the generated application. Press :kbd:`Esc` or click **Exit preview** to go back.

The pages of the GUI are in the **Pages** tab of the side panel:

.. image:: ../../images/wme/gui/pages_list.png
  :width: 200
  :alt: Manage Pages
  :align: center

The **Map** button next to **Add Page** opens a read-only map of the pages and the links between them, and lists pages that cannot be reached from the start page and links to pages that do not exist (see :doc:`../../editor/gui_editor`).

4. Editing Panels
~~~~~~~~~~~~~~~~~

*   **Style**: Change the colors, font, size and spacing of the selected element. Only that element changes.
*   **Settings**: Bind the selected element to classes and attributes of your Class Diagram, and set its texts and actions. It opens when you select an element, unless **Style** or **Layers** is open.
*   **Layers**: See the tree of elements of the page.
*   **Blocks**: Drag a block onto the page, or click it to add it after the selected element. A block goes into a section, column or card that you select first. **Video or web page** shows another page inside yours, such as a video or a booking calendar: paste its address, which must start with ``https://``. A normal YouTube or Vimeo link works too.
*   **Pages**: Add, open, rename and delete pages.
*   **Theme**: Set the look of all pages at once: five ready-made themes, the main color, the background, the font and the corners. A color you gave one element stays.

5. Pictures
~~~~~~~~~~~

Drop a picture into an **Image** block or choose a file. Large photos are made smaller, because a project is stored in your browser. Pictures are saved with the page they are on.

Forms
-----

A **Form** lets people add or change the records of a class. Drag it from the palette, then choose its **Class** in the settings: the form gets an input for each attribute, and a choice of records for each relationship a new record needs. **Add missing fields** adds what the form does not show yet; nothing you placed is removed.

The settings of a form:

*   **What it does**: add a new record, or change the record the page shows.
*   **Button text**: what the button that saves says.
*   **After saving**: stay on the page, with the **Message** you write, or open another page.

Each input has a **Label** (you can also type it on the page) and **Saved as**, the attribute or relationship it fills in. An input that is *not saved* only shows on the page. Headings, texts, columns and other buttons in the form stay where you put them. The generated application asks for the values the class requires, whether or not **Must be filled in** is on.

Forms designed by the assistant have the same settings and keep their design.

Sign-in
-------

Put a **Sign-in box** on a page when people have to sign in to your application. It is in the first group of the blocks. Its settings:

*   **Sign in with**: Google, Microsoft, and user name and password. At least one of them stays chosen. Without user name and password, a small link **Sign in with a user name** stays in the box: the first account, which is the administrator, signs in that way.
*   **Title**: the heading of the box. Empty, it is "Sign in".

One box is enough to make the whole application ask for a sign-in. In the **Web Application** dialog the option **People sign in** is then on and cannot be switched off. A second box, on the same page or on another one, does no harm.

Google and Microsoft each need two things before anyone can sign in with them:

*   **Keys**, which you get when you register your application there. Set them as environment variables where the application runs: ``GOOGLE_CLIENT_ID`` and ``GOOGLE_CLIENT_SECRET``; ``MICROSOFT_CLIENT_ID``, ``MICROSOFT_CLIENT_SECRET`` and ``MICROSOFT_TENANT``. Without them the button does not show. They are never part of the project, so you can share its file.
*   **The people**: the administrator adds each person in the application, under **Manage accounts**, **Add person by e-mail**. Anyone else is refused.

Once the application is online, also set ``APP_URL`` and ``API_URL`` to its addresses. The ``README.md`` of the downloaded application has all the steps.

When the Class Diagram Changes
------------------------------

Renames in the class diagram reach the pages by themselves. What you delete or add changes no page until you say so: a notice at the bottom left of the page editor lists it, and **Review** offers to use something else, to remove it, or to show what is new. See :doc:`../../editor/gui_editor`.

Generating a Web Application
----------------------------

You can generate a full-stack web application from your GUI and Class diagrams:

1.  Ensure your GUI elements are correctly bound to Class Diagram entities.
2.  Open **Generate**.
3.  Select **Web Application**.

If the GUI diagram has no screens yet, the dialog offers **Create screens and generate**: the editor first creates an overview, and for each class a page with its records and a page for one record, and then generates the application from them. See *Default Screens* in :doc:`../../editor/gui_editor` for what these pages contain and how to extend them when the class diagram grows. Each page is headed with the name of your project, and on a phone its navigation moves above the content. Without classes and screens there is nothing to generate, and the dialog links to the class editor instead.

If a page still names a class, attribute or relation that is gone from the class diagram, or a page that was deleted, the dialog lists it before you generate. It also lists what is new in the class diagram and on no page yet.

If the GUI diagram has screens and a class has none, for example one you added to an example project, the dialog offers **Add a page for** that class. The menu that lists your pages gets a link to it; when no page has a menu or a row of links to pages, each page gets a menu at the top, except an empty page or one laid out in columns. Nothing else changes on your other pages: a page in columns, and a menu of your own that does not list your pages, stay as they are, so link to the new page from there yourself. Untick it to generate the screens you have.

Name the pages
~~~~~~~~~~~~~~

By default a page is called after its class: "Customers" for the table of the
class ``Customer``, and "Customer" and "Customer details" for the page of one
record. The dialog of the wand (**Create screens from your classes**, or **Page
names** once the GUI has pages) lets you call them otherwise, without touching the
class diagram, which keeps its names:

* **Names** chooses *As in the class diagram*, *Put a word before every name* or
  *Put a word after every name*. The **Word** is joined to each name **exactly as
  typed**: ``Shop_`` gives ``Shop_Customers``, ``Shop`` followed by a space gives
  ``Shop Customers``, and ``Shop`` alone gives ``ShopCustomers``. Type the space
  or the underscore you want. A blank word means none.
* The table under it lists each class with its **Page name**. Edit a name to call
  that page something of your own, such as "Your details" for ``Customer``. A name
  you typed is used as it is: the word does not go on it. The page of one record is
  named for you from it ("Your books details" for "Your books", "Your details
  record" for "Your details") and cannot be edited there.
* **Create screens** builds the pages with these names. Two pages never get the
  same name: where a name is taken, the page gets a free one.

In a GUI that has pages, the same dialog shows **Pages in the GUI**: each class
with the name of its page. Change a name and choose **Rename pages**: the page's
menu entries, its title and the links to it follow, and the message lists what was
renamed. The button stays off while two pages would have the same name, and the
row says "Another page has this name". Choosing a word here proposes new names for
the pages you have too, except for those with a name of your own; change any
proposal before you confirm. If a page of one record cannot take its new name because
another page has it, it keeps its name and the message says so. New pages you add
for new classes in the same dialog are named like the ones you have, with the word
they already carry.

**Replace all pages by new screens** starts from the class names again: the names
you gave are not kept. Use **Restore the previous screens** to get them back.

With traceability on, each page keeps the class it was named for and how: the
Lineage link from the class to the page is drawn in **sky blue** with the legend
entry **Renamed** (see :doc:`../traceability`). Select the link to read how the page
was named, for example *the class "Customer" is called "Your details" in the GUI
(custom name)*.

The generator produces:

*   **Backend**: FastAPI application with SQLAlchemy.
*   **Frontend**: React application.
*   **Deployment**: Docker Compose configuration.
