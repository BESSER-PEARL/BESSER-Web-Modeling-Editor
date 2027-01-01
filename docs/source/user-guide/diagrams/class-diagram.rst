Class Diagrams
==============

Class diagrams provide a visual representation of the
`structural model <https://besser.readthedocs.io/en/latest/buml_language/model_types/structural.html>`_
in BESSER. This diagram shows the static structure of a system by displaying classes, their attributes, methods, and
the relationships between them.

Palette
-------

The palette on the left side of the editor contains various shapes and elements you can use to create your class diagram. These include **Classes** (with or without methods), **Enumerations**, and **OCL Constraints**. Other elements like **Associations**, **Generalizations**, and **Association Classes** can be added directly from the canvas.

Getting Started
---------------

Classes
~~~~~~~

To add a class to your diagram, drag and drop a class element from the left panel onto the canvas. You can open and edit the class properties by double-clicking on the class shape:

.. image:: ../../images/wme/class_diagram/class_prop.png
  :width: 310
  :alt: Class properties
  :align: center

*   **Name**: The name of the class (without spaces).
*   **Abstract**: Mark the class as abstract if it cannot be instantiated.
*   **Enumeration**: Change the type to define an Enumeration.
*   **Attributes**: Define the properties of the class.
*   **Methods**: Define the behaviors of the class.

Attribute Format
~~~~~~~~~~~~~~~~

Attributes can be defined using the following format:

``<<visibility modifier>> <<attribute_name>> : <<data_type>>``

**Visibility Modifiers:**

*   ``+`` Public (default)
*   ``-`` Private
*   ``#`` Protected

**Supported Data Types:**

``int``, ``float``, ``str`` (default), ``bool``, ``time``, ``date``, ``datetime``, ``timedelta``, ``any``. You can also use the name of an Enumeration defined in the diagram.

**Examples:**

*   ``+ age: int``
*   ``address`` (defaults to public string)
*   ``state: StateList``

**Adding attributes from the keyboard:**

The field under the last attribute adds one attribute each time you press Enter
and stays ready for the next. While you type a name, it lists the types the
attribute can have: the data types above, then the enumerations and the classes
of the diagram.

*   Type a colon and the first letters of a type, then Enter, to take the first
    type that fits: ``price: fl`` adds ``price: float``, and ``state: sta`` adds
    ``state: StateList``. Types that start with what you typed come first, the
    data types before your own; ``st`` alone is therefore ``str``.
*   Or type only the name and pick a type from the list with the arrow keys, the
    mouse or a finger.
*   A name alone and Enter adds a ``str`` attribute.
*   To use a type that is not in the diagram yet, close the list with Escape
    before you press Enter. Until that class or enumeration exists, the
    attribute is shown as a problem (see below).

Each attribute added this way is one step for undo.

Press Enter in the name of a class to go on to its attributes without the
mouse. In a class that still has the ``attribute`` it started with, the caret
goes to that row with its text selected, so that what you type replaces it; in
any other class it goes to the field that adds an attribute. An enumeration
works the same way with ``Enum_1``, ``Enum_2`` and ``Enum_3``.

**Moving an attribute to another class:**

Open the attribute's options (the sliders button on its row) and choose the
class under **Move to class…**. The attribute itself moves, with its type,
flags, default value and limits, and it is one step for undo. An attribute that
gets the name of one the other class already has is shown as a problem there.

**Value range (int and float only):**

An ``int`` or ``float`` attribute can have an optional value range, such as an
``age`` between 0 and 130. Open the attribute's options (the sliders button on
its row) and fill in **Min**, **Max** or both. Both fields are optional and an
empty field means no bound. The fields only appear for ``int`` and ``float``
attributes. On an ``int`` attribute the bounds must be whole numbers; ``1.5``
is refused. The minimum cannot be greater than the maximum. Changing the
attribute's type to a non-numeric one clears the range, and changing it to
``int`` clears a bound that is not a whole number.

The range is shown on the attribute row, next to the ``{id}`` markers:

*   ``+ age: int {0..130}`` (both bounds)
*   ``+ age: int {>= 0}`` or ``+ age: int {<= 130}`` (one bound)
*   ``+ code: int {id, 1..999}`` (an identifier with a range)

The generators enforce the range, as they do a simple OCL invariant.

**Maximum length (str only):**

A ``str`` attribute can have an optional maximum length, such as a ``name`` of at
most 50 characters. Open the attribute's options and fill in **Maximum length
(optional)**, the field directly under **default value (optional)**. The field
only appears for ``str`` attributes. An empty field means no limit (a plain
``str``); only a whole number of at least 1 is accepted, and anything else is
refused with a message. Changing the attribute's type to anything but ``str``
clears the length.

The length is shown in the type on the attribute row: ``+ name: str(50)``. The
SQL, SQLAlchemy, Django, Pydantic, FastAPI backend, Spring, Supabase and JSON
Schema generators enforce it (for example ``VARCHAR(50)`` in SQL).

**Precision and scale (float only):**

A ``float`` attribute can have an optional precision and scale, for numbers with a
fixed count of digits such as an amount of money. Open the attribute's options and
fill in **Precision** (all digits, a whole number of at least 1) and **Scale** (the
digits after the point, from 0 up to the precision). A ``price`` with precision 10
and scale 2 holds up to ``99999999.99``. Precision alone means a scale of 0; a scale
without a precision is refused, and so is any other wrong entry, with a message at
the field. Changing the attribute's type to anything but ``float`` clears both. An
attribute without them stays a plain ``float``.

They are shown in the type on the attribute row: ``+ price: float(10, 2)``, or
``+ price: float(10)`` for a precision alone.

Problems shown while you draw
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

Some diagrams cannot be turned into code. The editor shows these cases at once,
without a quality check:

*   an attribute whose type is not a data type, an enumeration or a class of the
    diagram, such as ``flaot`` or the name of a class that was deleted;
*   two attributes of a class, or two literals of an enumeration, with the same
    name;
*   two classes or enumerations with the same name.

Such a class has an amber sign above its top left corner; with several problems
the sign shows how many. Point at the sign to read them, or click it to open the
class, where each problem is written under the field it is about. When only one
type can have been meant (``float`` for ``flaot``, the enumeration ``Status``
for ``status``, ``int`` for ``Integer``), a button such as **Use float** corrects
the attribute in one click. When no type or more than one is that close, the
editor does not guess. The sign is not part of an exported image.

Method Format
~~~~~~~~~~~~~

Methods can be defined with parameters and return types:

``<<visibility modifier>> <<method_name>>(<<parameter_name>>: <<data_type>>): <<return_type>>``

**Examples:**

*   ``+ notify(sms: str = 'message')``
*   ``- findBook(title: str): Book``
*   ``validate()``

Associations and Generalizations
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

To create relationships between classes:

1.  Drag from the edge of the source class to the target class.
2.  Double-click the relationship line to edit its properties.

With a mouse, a class you point at or select also shows a **+** on its sides,
except where another class or a relationship is in the way. Drag from a **+** to
connect. To add a class that is connected from the start, click a **+**, or drop
the line on an empty spot of the canvas, and type the name of the new class.

With a finger, tap a class, then **Link** in its toolbar, then the other class.
A tap on the canvas or on **Cancel** ends it without a relationship.

A new relationship is selected, and so is one you click or tap. Its toolbar then
says in words what it means, for example *Each Customer has any number of Order*
and *Each Order has exactly 1 Customer*. **Other way round** turns it round, as
if you had drawn it from the other class: the multiplicities change places, and
in a composition the other class becomes the whole. Names of roles and
**Navigable** stay with their class. The button is only there when the words
change with it: not when both classes have the same multiplicity, nor for a class
that is connected to itself without role names. Such a class reads *Each Person
has any number of Person* and *Each Person belongs to 0 or 1 Person*.

.. image:: ../../images/wme/class_diagram/relationship_prop.png
  :width: 650
  :alt: Association properties panel with a Navigable checkbox for each end
  :align: center

*   **Name**: Assign a name to the association. The generated code uses it and
    the role names, so words are kept as one name: *plays in* is saved as
    ``plays_in``.
*   **Type**: Association, Composition, or Generalization.
*   **Multiplicity**: Define cardinality (e.g., ``1``, ``0..1``, ``*``, ``1..*``).
    Type it, or click the field and pick one of the usual ones, which are listed
    in words with the UML form beside them: *exactly 1* (``1``), *0 or 1*
    (``0..1``), *any number* (``0..*``) and *1 or more* (``1..*``). Under the
    field, the editor says in words what it holds, for example *2 to 5* for
    ``2..5``. See below for the multiplicities a new relationship starts with.
*   **Navigable**: Each end of an association or composition has its own
    **Navigable** checkbox. A navigable end can be reached from the class at the
    other end. When both ends are navigable the line has no arrowhead; when only
    one end is navigable, the arrowhead points at that end.
    The forms of a generated web app, from the Web Application generator or a
    Spec-Driven run, ask for a required link whatever way the arrow points,
    except for a link that has an association class or is part of a circle of
    classes that need each other: there they follow the arrow. Your diagram
    keeps its arrows, also when you save a run that changed the model to
    GitHub (see *Saving the result to GitHub* in :doc:`../spec-driven-agent`).

A new relationship starts as one to many: the class you draw it from gets ``1``
and the other one ``0..*``. Drawn from ``Customer`` to ``Order``, it says that a
customer has any number of orders and that an order belongs to one customer. In
a composition the ``1`` is at the diamond, because a part has one whole. A
generalization has no multiplicities; changed into an association, in its
properties or by the AI assistant, it starts like a new relationship. An end the
assistant sets a multiplicity for has that one.

The ``1`` is ``0..1`` instead:

*   When one of the two classes takes part in a generalization, as parent or as
    child.
*   When relationships form a circle in which each class needs an object of the
    next one, such as one from ``Customer`` to ``Order`` and one back, or a class
    related to itself. No class of the circle could get a first object.

This depends on the diagram as it is, not on the order in which you drew it. Add
or delete a generalization and the relationships change with it, until you edit
their multiplicities. A locked relationship does not change; once unlocked, it
follows the diagram again.

Multiplicities you typed, those the AI assistant set, and those of an older
project never change by themselves. An exported project remembers which
relationships nobody edited, so these still change with the generalizations after
you import it.

Navigability rules:

*   At least one end of an association must stay navigable, so the checkbox of
    the last navigable end is locked.
*   In a composition, the part end (the end opposite the diamond) is always
    navigable, because the composite can always reach its parts. Its checkbox
    is locked.

Diagrams created before per-end navigability keep their meaning when opened:
a former unidirectional association becomes an association whose source end is
not navigable, and every other association keeps both ends navigable.

OCL Constraints
~~~~~~~~~~~~~~~

You can add Object Constraint Language (OCL) constraints to your model:

1.  Drag the OCL shape onto the canvas.
2.  Write constraints in the format ``Context "class_name" ...``.
3.  Link them to classes with dotted lines.
4.  Use **Quality Check > Syntactic check** to validate the syntax.
5.  Use **Quality Check > Semantic check** to verify the satisfiability of the constraints.
    Note that the semantic check performs a bounded analysis. See the `docs
    <https://besser.readthedocs.io/en/latest/examples/semantic_check_example.html>`_
    for details.

**Example:**

.. code-block:: text

    Context "Person"
    inv: self.age >= 0 and self.age <= 120

A constraint belongs to the class named in its text. When you rename that class,
its name changes in the text of the constraints as well, in the first line and
wherever the constraint names the class, as part of the same undo step. When
you copy a class together with its constraint, the pasted constraint names the
copy and its invariant gets a free name (``pagesPositive2``), because two
constraints with the same name count as one when code is generated. Renaming an
attribute does not change the constraints that use it.

Association Classes
~~~~~~~~~~~~~~~~~~~

To create an association class:

1.  Click the association (or composition) to select it.
2.  Click **Add association class** in its toolbar. A class appears beside the
    middle of the association, joined to it by a dotted line.
3.  Name it and define its attributes like a regular class.

An association has at most one association class; the button is not shown for
one that already has it, nor for a generalization.

.. image:: ../../images/wme/class_diagram/asso_class.png
  :width: 400
  :alt: Association Class
  :align: center

Code Generation
~~~~~~~~~~~~~~~

Class diagrams support generation for:

*   Django
*   FastAPI Backend
*   Full Web App (combined with a GUI diagram)
*   SQL DDL
*   SQLAlchemy
*   Python Classes
*   Java Classes
*   Pydantic Models
*   JSON Schema
*   Smart Data Models
*   Alloy Specification
