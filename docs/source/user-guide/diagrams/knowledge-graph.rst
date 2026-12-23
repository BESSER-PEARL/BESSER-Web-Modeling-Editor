Knowledge Graphs
================

A Knowledge Graph diagram models an ontology: classes, properties, individuals
and literals, with OWL and SHACL constraints. You can draw one or import it,
check it, and convert it to a class diagram. The metamodel is described in the
`BESSER documentation <https://besser.readthedocs.io/en/latest/buml_language/model_types/knowledge_graph.html>`_,
which also covers this editor in more detail on its `web editor page
<https://besser.readthedocs.io/en/latest/web_editor.html>`_.

Open it with **KG** in the left sidebar. The type is part of the *Knowledge
Engineer* perspective (see :doc:`index`).

.. image:: ../../images/wme/kg/kg-editor.png
  :width: 800
  :alt: The Knowledge Graph editor with the class Author selected and its inspector open
  :align: center

Palette
-------

*   **Class**, **Individual**, **Property**, **Literal** and **Blank** (an
    anonymous resource).
*   **Node Constraint**: constraints on a class.
*   **Property Constraint**: constraints on a property.

Getting Started
---------------

1.  Drag node types from the palette onto the canvas.
2.  Click **Add relation**, then drag from the source node to the target node.
    Press **Esc** to leave this mode. Relations that OWL 2 DL does not allow,
    such as one starting at a literal, are refused with an explanation.
3.  Click a node or relation to open the inspector. Edit its label, IRI,
    constraints and connections, then click **Apply**.

Drag on the empty canvas to select several nodes, and hold **Space** to pan.

**Hide** in the inspector takes a node off the canvas and keeps it in the model.
The **Nodes** list below the palette filters all nodes and shows or hides them.

Import
------

**File ▸ Import KG** loads an ontology from an ``.owl``, ``.ttl``, ``.rdf``,
``.xml``, ``.nt`` or ``.n3`` file. If the current graph is not empty, choose
between merging into it and opening a new tab.

This keeps the graph as a graph. **File ▸ Import ▸ Class Diagram from ▸ Knowledge
Graph…** is a different feature: it uses AI to produce a class diagram.

Check and refine
----------------

**Quality Check** opens the *Refine Knowledge Graph* dialog:

*   **Automatic**: elements that have no direct B-UML counterpart, each with a
    recommended fix.
*   **Consistency**: checks the graph against its own OWL and SHACL constraints.
*   **AI**: suggestions from an LLM. It needs your own API key (see
    :doc:`../ai-keys`).

**Fix in KG** shows the affected nodes on the canvas so you can edit them
yourself.

Convert to a class diagram
--------------------------

**Generate ▸ Convert to B-UML ▸ Class Diagram** adds a new class diagram with OCL
constraints to the project. If the graph has open issues, the refine dialog opens
first. `From OWL 2 / SHACL to B-UML + OCL
<https://besser.readthedocs.io/en/latest/buml_language/model_building/kg_to_buml.html>`_
lists what the conversion covers.

Export
------

**File ▸ Export Project** exports the current graph as Turtle or OWL/RDF-XML, with
its constraints written as OWL, SHACL or both. The project half of the dialog
exports it as JSON or B-UML. **Export HTML** in the canvas controls downloads the
nodes currently shown as an interactive page.

KG Settings
-----------

**KG Settings**, under **KG** in the left sidebar, holds the settings of the
current graph:

*   **Soft limit**: how many nodes an imported ontology shows at first (50 by
    default), classes first.
*   **Hard limit**: how many nodes can be visible at once (100 by default).
*   **Layout**: concentric, force-directed or grid.
*   **RDF/OWL vocabulary nodes**: whether terms such as ``owl:Class`` are listed.

The limits and the vocabulary setting change only what is shown. The RDF, JSON and
B-UML exports and the conversion use the whole graph.
