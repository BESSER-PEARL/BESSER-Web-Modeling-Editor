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

1.  Click the source class.
2.  Drag from a blue connection point to the target class.
3.  Double-click the relationship line to edit its properties.

.. image:: ../../images/wme/class_diagram/relationship_prop.png
  :width: 650
  :alt: Association properties panel with a Navigable checkbox for each end
  :align: center

*   **Name**: Assign a name to the association.
*   **Type**: Association, Composition, or Generalization.
*   **Multiplicity**: Define cardinality (e.g., ``1``, ``0..1``, ``*``, ``1..*``).
    See below for the multiplicities a new relationship starts with.
*   **Navigable**: Each end of an association or composition has its own
    **Navigable** checkbox. A navigable end can be reached from the class at the
    other end. When both ends are navigable the line has no arrowhead; when only
    one end is navigable, the arrowhead points at that end.

A new relationship starts as one to many, read from the class you draw it from:
that class gets ``1`` and the other one ``0..*``. Drawn from ``Customer`` to
``Order``, it says that a customer has any number of orders and that an order
belongs to one customer.

It starts with ``0..1`` instead of ``1`` where a ``1`` could leave no object to
begin with:

*   A class related to itself.
*   A class related to one it inherits from, in either direction. If a
    ``Manager`` is an ``Employee`` and every employee needs a manager, the first
    manager needs one too.
*   A relationship that closes a circle, such as a second one drawn back from
    ``Order`` to ``Customer``: each class would need an object of the other
    first. What a class needs, the classes that inherit from it need as well.

The order does not matter. If you add the generalization last, the ``1`` of a
relationship it affects becomes ``0..1``, unless you have edited its
multiplicities.

As long as you have not edited the multiplicities or named a role, they follow
the type of the relationship, in whatever order you change its type or flip it:

*   **Association**: the ``1`` is at the class you drew the relationship from. It
    returns there when a composition, flipped or not, becomes an association
    again.
*   **Composition**: the ``1`` is at the diamond, because a part has one whole.
    Flipping the composition moves the diamond and the ``1`` to the other class.
*   **Generalization**: there are none.

Multiplicities you typed, those the AI assistant was asked for, and those of an
imported diagram or one saved by an earlier version stay at their class.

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

Association Classes
~~~~~~~~~~~~~~~~~~~

To create an association class:

1.  Drag a Class shape onto the canvas.
2.  Link it to the center point of an existing association using a dotted line.
3.  Define its attributes like a regular class.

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
