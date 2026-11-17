Use the desktop app
===================

**Goal:** run the editor as a desktop application, with the BESSER backend on
your own machine.

The BESSER desktop app (Windows, macOS, Linux) is the same editor as
https://editor.besser-pearl.org in its own window. It adds native menus,
``.besser`` project files you can double-click, and a backend that runs
locally when BESSER is installed.

Install
-------

Download the installer for your system from the
`releases page <https://github.com/BESSER-PEARL/BESSER-Web-Modeling-Editor/releases>`_:
``.dmg`` (macOS), ``.exe`` (Windows), ``.AppImage`` or ``.deb`` (Linux).
Unsigned builds show a warning the first time you open them.

Run BESSER locally
------------------

At start-up the app looks for a Python that has BESSER and the editor
backend's dependencies installed, starts the backend on a free local port, and
shows a short "Starting the local backend" screen. Without one it uses the
hosted backend and shows **Using the hosted BESSER backend** with the reason.

To work locally:

.. code-block:: console

   git clone https://github.com/BESSER-PEARL/BESSER.git
   cd BESSER
   python -m venv .venv
   .venv/bin/pip install -e . -r besser/utilities/web_modeling_editor/backend/requirements.txt

On Windows the interpreter is ``.venv\Scripts\python.exe``.

Then open **File > Settings** (**BESSER > Settings** on macOS) and set
**BESSER checkout** to that folder (the app uses its ``.venv``), or set
**Python interpreter** to any Python with BESSER and those requirements
installed. Click **Save**; the app restarts the
backend and reloads the editor. The ``BESSER_PYTHON`` environment variable
works too.

Settings
--------

**Backend**
   *Automatic* (local when possible), *Local only*, or *Hosted*. With
   *Hosted*, your models are sent to editor.besser-pearl.org for generation and
   validation, as in the web editor.

**Agent WebSocket URL**
   The modeling assistant's service. Empty means the hosted agent; use
   ``ws://localhost:8765`` for one you run yourself.

**Check for updates on start**
   Installed apps update themselves from GitHub releases.

Projects
--------

Projects are kept by the app as in a browser, and **File > Save Project**
writes a ``.besser`` file: the same JSON as **Export Project** in the web
editor, so files move freely between the two. **File > Open Project**,
**Open Recent**, or double-clicking a ``.besser`` file imports it as a
project.

Logs and troubleshooting
------------------------

**Help > Open Logs Folder** holds ``main.log`` and ``backend.log`` (the
backend's output, rotated at 5 MB). **Help > Restart Local Backend** starts it
again. If the backend crashes five times in a row, the app switches to the
hosted backend until the next restart.

GitHub sign-in is not available in the desktop app yet.
