import { test, expect, type Page } from '@playwright/test';

/**
 * Coming back to a project linked to GitHub, in a real browser: who added what
 * on the canvas, and a request made after the last run has expired.
 *
 * The backend and the assistant are mocked: this checks what the editor does
 * with their answers, and what only a real canvas can show (where a tint lands).
 */

const RUN_ID = 'b'.repeat(32);
const HEAD = 'c'.repeat(40);
const ANA = { addedBy: 'ana', addedAt: '2026-11-01T12:00:00Z' };
const BEN = { addedBy: 'ben', addedAt: '2026-11-04T12:00:00Z' };

/** A v4 (React Flow) class node. */
const classNode = (id: string, name: string, x: number) => ({
  id,
  type: 'class',
  position: { x, y: 0 },
  width: 200,
  height: 100,
  measured: { width: 200, height: 100 },
  data: { name, attributes: [], methods: [] },
});

/** A v4 association between two class nodes. */
const associationEdge = (id: string, source: string, target: string) => ({
  id,
  source,
  target,
  type: 'ClassBidirectional',
  sourceHandle: 'right',
  targetHandle: 'left',
  data: { label: '', sourceMultiplicity: '', targetMultiplicity: '', points: [] },
});

/** The canvas element of a node or edge (React Flow puts its id in `data-id`). */
const canvasNode = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`);

const SSE_STREAM =
  `data: ${JSON.stringify({ event: 'start', runId: RUN_ID, provider: 'anthropic', llmModel: 'm', maxCost: 1, maxRuntime: 60 })}\n\n` +
  `data: ${JSON.stringify({ event: 'done', runId: RUN_ID, downloadUrl: `/besser_api/download/${RUN_ID}`, fileName: 'app.zip', isZip: true, generatorUsed: 'x', recipe: {} })}\n\n`;

async function openLinkedProject(page: Page, link: Record<string, unknown>, edges: Array<{ id: string }> = []) {
  await page.route('**/besser_api/github/auth/status**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ success: true, username: 'e2e-user' }),
    }),
  );
  await page.route('**/besser_api/github/sync-status**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ head_sha: HEAD, commits_since: [], in_sync: true, pending: null }),
    }),
  );
  await page.addInitScript(() => {
    localStorage.setItem(
      'besser_analytics_consent',
      JSON.stringify({ status: 'declined', version: '1.3', timestamp: new Date().toISOString() }),
    );
    // Pinned as applied: the v2 storage migration clears the GitHub username.
    localStorage.setItem('besser_storage_version', '2');
    localStorage.setItem('github_username', 'e2e-user');
    sessionStorage.setItem('github_session', 'e2e-session-token-1234');
    sessionStorage.setItem('github_session_timestamp', String(Date.now()));
    sessionStorage.setItem('besser_llm_api_key', 'sk-ant-e2e');
    sessionStorage.setItem('besser_llm_provider', 'anthropic');
  });
  await page.goto('/');

  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: /Model it/ }).click();
  await dialog.getByLabel(/^name/i).fill('Return_E2E');
  await dialog.getByRole('button', { name: /create project/i }).click();
  await expect(dialog).toBeHidden({ timeout: 10_000 });

  await page.evaluate(
    ({ nodes, edges, attribution, stored }) => {
      const id = localStorage.getItem('besser_latest_project');
      const key = `besser_project_${id}`;
      const project = JSON.parse(localStorage.getItem(key) as string);
      project.diagrams.ClassDiagram[0].model.nodes = nodes;
      project.diagrams.ClassDiagram[0].model.edges = edges;
      project.attribution = attribution;
      localStorage.setItem(key, JSON.stringify(project));
      localStorage.setItem(`besser_github_link_${id}`, JSON.stringify(stored));
    },
    {
      nodes: [classNode('el-1', 'Book', 100), classNode('el-2', 'Loan', 400)],
      edges,
      attribution: {
        'el-1': ANA,
        'el-2': BEN,
        ...Object.fromEntries(edges.map((edge) => [edge.id, BEN])),
      },
      stored: { owner: 'ana', repo: 'library', branch: 'main', baseCommitSha: HEAD, ...link },
    },
  );
  await page.reload();
  await expect(canvasNode(page, 'el-2')).toBeVisible({ timeout: 30_000 });
}

test.describe('a project linked to GitHub', () => {
  test('marks what a pull brought in, on the element, with its author', async ({ page }) => {
    await openLinkedProject(page, { newFromRepo: ['el-2'] });

    const tint = page.getByTestId('new-element-tint');
    await expect(tint).toHaveCount(1);
    await expect(page.getByText('@ben', { exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: /new since your last sync/i })).toContainText('Loan');

    // The tint sits on the element, in every browser.
    const element = canvasNode(page, 'el-2');
    const elementBox = await element.boundingBox();
    const tintBox = await tint.boundingBox();
    expect(Math.abs((tintBox?.x ?? 0) - (elementBox?.x ?? 0))).toBeLessThan(6);
    expect(Math.abs((tintBox?.y ?? 0) - (elementBox?.y ?? 0))).toBeLessThan(6);

    const other = await canvasNode(page, 'el-1').boundingBox();
    await page.mouse.move((other?.x ?? 0) + 20, (other?.y ?? 0) + 20);
    await expect(page.getByRole('tooltip')).toContainText('@ana');

    await page.getByRole('button', { name: /clear marks/i }).click();
    await expect(tint).toHaveCount(0);
  });

  test('marks a relationship a pull brought in, along its line, with its author', async ({ page }) => {
    await openLinkedProject(page, { newFromRepo: ['rel-1'] }, [associationEdge('rel-1', 'el-1', 'el-2')]);

    const mark = page.getByTestId('new-relationship-mark');
    await expect(mark).toHaveCount(1);
    await expect(page.getByTestId('new-element-tint')).toHaveCount(0);
    await expect(page.getByText('@ben', { exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: /new since your last sync/i })).toContainText('Book – Loan');

    // The mark runs along the line, and hovering the line says who added it.
    const line = page
      .locator('.react-flow__edge[data-id="rel-1"] path.react-flow__edge-path, .react-flow__edge[data-id="rel-1"] path')
      .first();
    const [markBox, lineBox] = await Promise.all([mark.boundingBox(), line.boundingBox()]);
    // Centres: the editor's line carries a wide invisible stroke for picking it up.
    const centre = (box: typeof markBox) => ({
      x: (box?.x ?? 0) + (box?.width ?? 0) / 2,
      y: (box?.y ?? 0) + (box?.height ?? 0) / 2,
    });
    expect(Math.abs(centre(markBox).x - centre(lineBox).x)).toBeLessThan(2);
    expect(Math.abs(centre(markBox).y - centre(lineBox).y)).toBeLessThan(2);
    await line.dispatchEvent('mouseover');
    await expect(page.getByRole('tooltip')).toContainText('@ben');

    await page.getByRole('button', { name: /clear marks/i }).click();
    await expect(mark).toHaveCount(0);
  });

  test('a request after the last run expired continues from the code on GitHub', async ({ page }) => {
    let generateBody: Record<string, unknown> | null = null;
    await page.route('**/besser_api/spec-driven/import-github-run', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          run_id: RUN_ID,
          owner: 'ana',
          repo: 'library',
          branch: 'main',
          commit_sha: HEAD,
          has_model: true,
          has_code: true,
          project: null,
          recap: {
            runs: [{ request: 'add a search bar', date: '2026-11-01', mode: 'modify', file_count: 2 }],
            open_items: [],
            open_item_count: 0,
            commits_since_run: [],
            commit_count: 0,
          },
        }),
      }),
    );
    await page.route('**/besser_api/spec-driven/generate', (route) => {
      generateBody = route.request().postDataJSON() as Record<string, unknown>;
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: SSE_STREAM });
    });
    let triggered = false;
    await page.routeWebSocket(/localhost:8765/, (ws) => {
      ws.onMessage((raw) => {
        if (triggered || !String(raw).includes('add a loan page')) return;
        triggered = true;
        ws.send(
          JSON.stringify({
            action: 'agent_reply_str',
            message: JSON.stringify({
              action: 'trigger_smart_generator',
              instructions: 'add a loan page',
              message: 'Starting…',
            }),
          }),
        );
      });
    });

    await openLinkedProject(page, {});
    await page.getByRole('button', { name: 'Open assistant' }).locator('visible=true').first().click();
    const composer = page
      .getByPlaceholder(/describe what you want/i)
      .locator('visible=true')
      .first();
    await expect(composer).toBeVisible({ timeout: 10_000 });
    await composer.fill('add a loan page');
    await composer.press('Enter');

    await expect.poll(() => generateBody, { timeout: 20_000, message: 'the run never started' }).not.toBeNull();
    expect(generateBody).toMatchObject({ mode: 'modify', base_run_id: RUN_ID });
    await expect(page.getByText(/Continuing from/).first()).toBeVisible();
    await expect(page.getByText('add a search bar').first()).toBeVisible();
  });

  test("shows a teammate's change on the canvas without touching the model", async ({ page }) => {
    await openLinkedProject(page, {});
    const storedProject = () =>
      page.evaluate(() => localStorage.getItem(`besser_project_${localStorage.getItem('besser_latest_project')}`));
    const before = JSON.parse((await storedProject()) as string);
    const diagram = before.diagrams.ClassDiagram[0];
    const NEXT = 'd'.repeat(40);

    // Ben adds Spa and a relationship to it, adds an attribute to Book, and removes Loan.
    type Node = { id: string; data: Record<string, unknown> };
    const baseNodes = diagram.model.nodes as Node[];
    const book = baseNodes.find((node) => node.id === 'el-1')!;
    const headNodes = [
      {
        ...book,
        height: 140,
        measured: { width: 200, height: 140 },
        data: {
          ...book.data,
          attributes: [{ id: 'attr-1', name: 'title', attributeType: 'str', visibility: 'public' }],
        },
      },
      classNode('el-3', 'Spa', 700),
    ];
    const headEdges = [...(diagram.model.edges as unknown[]), associationEdge('rel-new', 'el-1', 'el-3')];
    const version = (nodes: unknown, edges: unknown = diagram.model.edges) => ({
      success: true,
      commit_sha: NEXT,
      commit_message: '',
      commit_date: '',
      project: {
        version: '2.0.0',
        project: {
          ...before,
          attribution: { 'el-3': BEN },
          diagrams: { ClassDiagram: [{ ...diagram, model: { ...diagram.model, nodes, edges } }] },
        },
      },
    });
    await page.route('**/besser_api/github/project/load-commit**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          route.request().url().includes(NEXT) ? version(headNodes, headEdges) : version(diagram.model.nodes),
        ),
      }),
    );
    await page.route('**/besser_api/github/sync-status**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          head_sha: NEXT,
          in_sync: false,
          pending: null,
          commits_since: [
            {
              sha: NEXT,
              message: 'Add Spa\n\nBESSER-Origin: editor',
              author: 'Ben Smith',
              author_login: 'ben',
              is_merge: false,
              date: '',
              html_url: '',
              origin: 'editor',
            },
          ],
        }),
      }),
    );
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));

    // The card says who, by their account, and what.
    await expect(page.getByText('ben changed the model')).toBeVisible();
    await expect(page.getByText('Add Spa', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Preview', exact: true }).click();

    const bar = page.getByRole('region', { name: /preview of what's new/i });
    await expect(bar).toContainText('@ben added Book.title, Spa, Book – Spa');
    await expect(bar).toContainText('@ben removed Loan');

    // A new class is ringed where it will land, 600 to the right of Book. On Book, only the new row is.
    const rings = page.getByTestId('incoming-ring');
    await expect(rings).toHaveCount(1);
    await expect(page.getByTestId('incoming-row')).toHaveCount(1);
    await expect(page.getByTestId('incoming-removed')).toHaveCount(1);
    const bookBox = await canvasNode(page, 'el-1').boundingBox();
    const boxes = await Promise.all((await rings.all()).map((ring) => ring.boundingBox()));
    const spa = boxes.find((box) => Math.abs((box?.x ?? 0) - (bookBox?.x ?? 0)) > 300);
    expect(Math.abs((spa?.x ?? 0) - ((bookBox?.x ?? 0) + 600))).toBeLessThan(6);
    expect(Math.abs((spa?.y ?? 0) - (bookBox?.y ?? 0))).toBeLessThan(6);

    // Book's mark is its new row alone, inside the class, and the new relationship is marked too.
    const row = await page.getByTestId('incoming-row').boundingBox();
    expect(row?.height ?? 0).toBeLessThan((spa?.height ?? 0) / 2);
    await expect(page.getByTestId('incoming-relationship')).toHaveCount(1);
    await expect(page.getByText('@ben', { exact: true })).toHaveCount(3);

    // The drawing must not restyle the page, and must not borrow the canvas's clip: a new row would be cut off.
    const drawing = page.getByTestId('incoming-drawing');
    await expect(drawing.locator('style')).toHaveCount(0);
    await expect(drawing.locator('text', { hasText: 'title' })).toHaveCount(1);
    const clipIds = await drawing.locator('clipPath').evaluateAll((clips) => clips.map((clip) => clip.id));
    expect(clipIds.length).toBeGreaterThan(0);
    expect(clipIds.every((id) => id.startsWith('repo-preview-'))).toBe(true);

    // It follows the canvas when it zooms.
    const zoomIn = await rings.first().boundingBox();
    await page.mouse.move(900, 500);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, 300);
    await page.keyboard.up('Control');
    await expect.poll(async () => (await rings.first().boundingBox())?.width).not.toBe(zoomIn?.width);

    // Nothing came in, and Escape leaves it as it was.
    await page.keyboard.press('Escape');
    await expect(bar).toHaveCount(0);
    const after = JSON.parse((await storedProject()) as string).diagrams.ClassDiagram[0].model.nodes as Node[];
    expect(after.map((node) => node.id).sort()).toEqual(['el-1', 'el-2']);
    expect(after.find((node) => node.id === 'el-1')!.data.attributes).toEqual([]);
  });
});
