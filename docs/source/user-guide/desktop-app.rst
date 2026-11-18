Use the desktop app
===================

**Goal:** run the editor as a desktop application, with the BESSER backend and
the modeling assistant on your own machine.

The BESSER desktop app (Windows, macOS, Linux) is the same editor as
https://editor.besser-pearl.org in its own window. It adds native menus,
``.besser`` project files you can double-click, and the BESSER backend and
modeling assistant running locally, bundled with the app.

Install
-------

Download the installer for your system from the
`releases page <https://github.com/BESSER-PEARL/BESSER-Web-Modeling-Editor/releases>`_:
``.dmg`` (macOS), ``.exe`` (Windows), ``.AppImage`` or ``.deb`` (Linux).
Unsigned builds show a warning the first time you open them.

Everything runs on your computer
--------------------------------

The installers include their own Python with the BESSER backend and the
modeling assistant: nothing else needs to be installed, and your models stay
on your machine. At start-up the app shows both services starting (a few
seconds), then opens the editor.

The assistant calls a large language model with **your own API key**. Open
**File > Settings** (**BESSER > Settings** on macOS), pick the provider
(OpenAI, Anthropic, Mistral or Nebius), paste the key and click **Save key**.
The key is stored encrypted by your operating system's keychain and is only
given to the local assistant. On Linux without a keyring (GNOME Keyring,
KWallet) it is kept for the current session only, and Settings says so.
Until a key is set, the editor shows "The assistant runs on this computer and
needs an API key" with two choices: add a key, or use the hosted assistant of
editor.besser-pearl.org (which sends your messages and models to that server).

With an OpenAI key every assistant feature works; with another provider,
voice input and answers grounded in the UML specification are unavailable.

Use your own BESSER installation
--------------------------------

To run the backend from a Python where you installed BESSER (for example a
development checkout), choose **Your Python** under **Backend**:

.. code-block:: console

   git clone https://github.com/BESSER-PEARL/BESSER.git
   cd BESSER
   python -m venv .venv
   .venv/bin/pip install -e . -r besser/utilities/web_modeling_editor/backend/requirements.txt

On Windows the interpreter is ``.venv\Scripts\python.exe``. Set **BESSER
checkout** to that folder (the app uses its ``.venv``), or **Python
interpreter** to any Python with BESSER and those requirements. The
``BESSER_PYTHON`` environment variable works too.

Settings
--------

**Backend**
   *Automatic* (the bundled runtime, else your Python, else hosted),
   *Bundled*, *Your Python*, or *Hosted*. With *Hosted*, your models are sent
   to editor.besser-pearl.org for generation and validation, as in the web
   editor.

**Modeling assistant**
   *On this computer* (the bundled assistant with your key) or *Hosted*. A
   **Custom agent WebSocket URL** (e.g. ``ws://localhost:8765``) overrides
   both.

**Assistant API key**
   See above. **Remove key** deletes it.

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

**Help > Open Logs Folder** holds ``main.log``, ``backend.log`` and
``agent.log`` (the services' output, rotated at 5 MB). **Help > Restart Local
Services** (or **Restart services** in Settings) starts them again. If the
backend crashes five times in a row, the app switches to the hosted backend
until the next restart; if the assistant does, the editor offers the hosted
assistant.

GitHub sign-in is not available in the desktop app yet.
