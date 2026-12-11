Deploying to Render
===================

Beyond running the editor locally, you can publish a project you built in the
Web Modeling Editor straight to the cloud with **one click**, using
`Render <https://render.com>`_ as the host and GitHub as the source of truth.
The editor packages your generated application, pushes it to a GitHub
repository together with a ready-to-use ``render.yaml`` blueprint, and hands you
a Render deploy link -- no manual infrastructure setup required.

Two kinds of project can be deployed this way:

* **Web app** -- a full application generated from a Class diagram + GUI diagram
  (React frontend + FastAPI backend + database).
* **Standalone agent** -- a conversational chatbot generated from an Agent
  diagram (Streamlit frontend + Python backend, single-service blueprint).

Prerequisites
-------------

* A **GitHub account** -- the editor creates the repository in your account, so
  you sign in with GitHub (OAuth) the first time you deploy.
* A **Render account** -- free to create at `render.com <https://render.com>`_.

How it works
------------

The *Deploy* action runs a GitHub-backed pipeline:

1. The active project is generated into deployable code.
2. A GitHub repository is created (or an existing linked one is updated) and the
   generated files -- including a ``render.yaml`` blueprint that declares the
   service(s) -- are pushed to it.
3. Render reads the blueprint and provisions the services.

Because the source lives in your GitHub repo, every redeploy is just another
push, and Render rebuilds automatically.

Deploying step by step
----------------------

1. Build your project in the editor. For a web app you need a **Class diagram**
   and a **GUI diagram**; for a chatbot you need an **Agent diagram**.
2. Choose **Test and deploy > Publish to Render** in the application bar and sign
   in with GitHub if prompted.
3. Choose what to publish:

   * **New repository** -- give it a name and (optionally) a description, and
     pick whether it is public or private.
   * **Existing repository** -- redeploy to a repo you have already linked,
     updating it with your latest changes.

4. Select the **deployment target** (*web app* or *agent*) if both are available
   in your project, then click **Publish to Render**.
5. When the push completes, the result dialog gives you:

   * On the **first deploy** -- a Render **Blueprint** link
     (``render.com/deploy?repo=…``). Click it, connect your Render account, and
     Render provisions the services from ``render.yaml``.
   * On **redeploys** -- the live ``*.onrender.com`` URL(s) of your running
     services.

Environment variables and secrets
---------------------------------

Some services need configuration you should not commit to GitHub. The generated
``render.yaml`` declares these as secrets you fill in on Render's side rather
than hard-coding them. For example, a deployed agent that calls an LLM declares
``OPENAI_API_KEY`` as a secret env var you set in the Render dashboard before the
service can start.

Test link
---------

When the server offers it, **Test and deploy > Get a test link** runs the web app
generated from the project (Class diagram + GUI diagram) on a temporary link,
without GitHub or Render. The app is the generated FastAPI backend with a SQLite
database and the generated React frontend, run on the BESSER test server in a
sandbox with no internet access. Anyone who has the link can open the app; it starts
with no data and is removed after the time the dialog shows. A project has one
test link: **Deploy again** replaces the app with the project's current version,
and **Remove** takes it down. After an update the app keeps its data when only
its look changed, and starts empty when its data model or backend changed. A web
app with an agent goes online without its agent, and the editor says so: an
agent needs to reach its LLM provider, and test apps have no internet access.
The rest of the app works; the agent's chat keeps trying to connect and does not
answer.

The test app can also be the app a Spec-Driven Agent run wrote. A finished
run's card offers **Try the app**, which deploys it and shows it beside the
model. That app keeps the stack the agent wrote; a test link runs it when it has
a FastAPI backend and a Vite frontend. Pages that call the backend at
``http://localhost:8000`` are pointed at the app's own backend on the test link,
and the editor says so; the run's files are not changed. Once the project has a test app, every run that finishes without
blockers updates it by itself, and its card offers **Open the test app**, also
after a reload; a run that reports problems offers **Update the test app anyway**
instead. The current version stays online during an update and
keeps running if the update fails. A run's files stay on the server for about 30
minutes, so its app can be deployed only soon after the run. **Get a test link**
replaces an app the agent wrote only after you confirm.

.. seealso::

   :doc:`deploy_locally`
      Run the same project locally with Docker Compose instead of deploying to
      the cloud.
