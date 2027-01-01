User Diagrams
=============

A User diagram describes groups of users, such as *visitors aged 65 or more with
low vision*, and how an agent or a web UI should adapt to them. The classes you
fill in come from the BESSER User Modeling Language; see the `BESSER
documentation <https://besser.readthedocs.io/en/latest/buml_language/model_types/user_diagram.html>`_
for the metamodel.

Open it with **User Profile** in the left sidebar. The type is part of the
*Agent Developer* perspective (see :doc:`index`).

Palette
-------

*   **User**: the root of a profile. One diagram can hold several profiles, each
    with its own User.
*   **age**, **nationality** and **gender**: personal information, one element
    per attribute.
*   **Culture**, **Language**, **Skill**, **Education**, **Disability** and
    **Goal**.
*   **Comment**

In the metamodel, *Disability* belongs to ``Accessibility``, and *Skill*,
*Language* and *Education* belong to ``Competence``. Those two grouping classes
are not drawn: link their parts to the User directly. The model sent to the
generators still contains them.

Getting Started
---------------

You can build a profile on the canvas, in a form, or both: they show the same
model.

In the form
~~~~~~~~~~~

Click **Edit as form** on the right of the diagram tab bar.

.. image:: ../../images/wme/user/profile-form.png
  :width: 800
  :alt: The User Profile Form next to the canvas, with a profile named Older visitor
  :align: center

1.  Enter a **Profile name**. **Add profile** starts another profile.
2.  Tick **Include**, or click **Add** for parts that can occur several times,
    such as *Disability* or *Language*.
3.  Fill in values. A value turns the attribute into a criterion the user must
    match. Numeric attributes also have a comparison, for example ``age >= 65``.

On the canvas
~~~~~~~~~~~~~

1.  Drag a **User** and the parts you need from the palette.
2.  Connect each part to its User by dragging from a connection point.
3.  Double-click an element to set its attribute values. **Show on canvas as**
    switches between its icon and its attributes.

Personalization
---------------

The profile, its parts and their attributes have a **Personalization** section
with an *Agent* and a *GUI* side: language, tone, text complexity, font size,
contrast, speech and more. Leave a setting on *Original* to keep the agent or
page as it is.

**Personalization overview** in the top bar lists your profiles and the agents
and web UIs of the project, and shows which ones are already personalized. From
there, **Recommend Personalization** proposes settings for a profile, from
predefined rules or from an LLM.

To apply a profile, open the agent diagram and click **Personalize** under
**Agent** in the left sidebar, or open the GUI diagram and click **Personalize**
in the top bar. See `Agent Personalization
<https://besser.readthedocs.io/en/latest/generators/agent_personalization.html>`_
for what the generated agent does with it.

Quality Check
-------------

**Quality Check** validates the profiles, including that every User has a name,
and reports personalization settings that contradict each other. The dot on the
diagram tab shows the result, and the editor asks before you leave a diagram
that changed since its last check.

Export
------

**Generate ▸ Data ▸ User Profile JSON** downloads the profile as a JSON
document. **File ▸ Export Project** exports the diagram as an image, JSON or
B-UML, like the other diagrams.
