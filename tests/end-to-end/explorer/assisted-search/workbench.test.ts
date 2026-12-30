import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { test, mockApiSuccess, mockApiConfig } from '../../custom-context';
import {
  searchResults,
  facetsResponse,
  searchResultPath,
  facetResultPath,
} from '../../../support/mock-data';
import { userIsLoggedIn } from '../../utils';

const plainPath = '**/picsure/ai/chat';
const workbenchPath = '**/picsure/ai/workbench/chat';
const viewPath = '**/picsure/ai/workbench/view/*';
const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const on = (name: string) => ({ name, value: 'true' });

async function ask(page: Page, message: string) {
  await page.getByTestId('explorer-assistant-input').fill(message);
  await page.getByTestId('explorer-assistant-send').click();
}

async function openChat(page: Page) {
  await page.goto('/explorer');
  await userIsLoggedIn(page);
  await page.getByTestId('explorer-assistant-toggle').click();
}

async function openWorkspace(page: Page) {
  await page.getByTestId('explorer-assistant-open-workspace').click();
}

async function download(page: Page, format: 'ipynb' | 'py') {
  await page.getByTestId('workbench-download-trigger').click();
  await page.getByTestId(`workbench-download-${format}`).last().click();
}

test.beforeEach(async ({ page }) => {
  await mockApiSuccess(page, facetResultPath, facetsResponse);
  await mockApiSuccess(page, searchResultPath, searchResults);
});

test.describe('Analysis workbench, flag off', () => {
  test.use({ storageState: 'tests/end-to-end/.auth/assistantUser.json' });

  test('no workbench element, and the plain chat endpoint is used', async ({ page }) => {
    await mockApiConfig(page, { features: [on('ENABLE_ASSISTED_SEARCH')] });
    let workbenchCalls = 0;
    await page.route(workbenchPath, (route) => {
      workbenchCalls++;
      return route.fulfill({ json: { response: 'wrong endpoint' } });
    });
    await page.route(plainPath, (route) => route.fulfill({ json: { response: 'A plain reply.' } }));
    await openChat(page);
    await ask(page, 'analyse my cohort');

    await expect(page.getByTestId('explorer-assistant-message-text')).toContainText(
      'A plain reply.',
    );
    await expect(page.locator('[data-testid^="workbench-"]')).toHaveCount(0);
    expect(workbenchCalls).toBe(0);
  });
});

test.describe('Analysis workbench, flag on, without the privilege', () => {
  test.use({ storageState: 'tests/end-to-end/.auth/generalUser.json' });

  test('no assistant and no workbench element', async ({ page }) => {
    await mockApiConfig(page, {
      features: [on('ENABLE_ASSISTED_SEARCH'), on('ENABLE_ANALYSIS_WORKBENCH')],
    });
    await page.goto('/explorer');
    await userIsLoggedIn(page);
    await expect(page.getByTestId('explorer-assistant-toggle')).toHaveCount(0);
    await expect(page.locator('[data-testid^="workbench-"]')).toHaveCount(0);
  });
});

test.describe('Analysis workbench, flag on, with the privilege', () => {
  test.use({ storageState: 'tests/end-to-end/.auth/assistantUser.json' });

  test.beforeEach(async ({ page }) => {
    await mockApiConfig(page, {
      features: [on('ENABLE_ASSISTED_SEARCH'), on('ENABLE_ANALYSIS_WORKBENCH')],
    });
    const cell = (cellId: string, code: string, rest: object = {}) => ({
      cellId,
      language: 'python',
      code,
      outcome: 'SUCCEEDED',
      ...rest,
    });
    await page.route(workbenchPath, (route) =>
      route.fulfill({
        json: {
          response: 'Ran the analysis.',
          cohortLoads: [{ rows: 1204, columns: 7 }],
          cells: [
            cell('c1', 'df.head()', { viewRef: 'table' }),
            cell('c2', 'df.age.plot.hist()', { viewRef: 'figure' }),
            cell('c3', 'print(1)', { viewRef: 'text' }),
            cell('c4', 'boom()', { viewRef: 'error', outcome: 'ERRORED' }),
            cell('c5', 'while True: pass', { outcome: 'TIMED_OUT' }),
            cell('c6', 'gone()', { viewRef: 'missing', change: { kind: 'dropped' } }),
          ],
        },
      }),
    );
    const views: Record<string, unknown[]> = {
      table: [
        {
          kind: 'table',
          columns: [{ name: 'age' }],
          rows: Array.from({ length: 120 }, (_, i) => [i]),
          totalRows: 120,
          truncated: false,
        },
      ],
      figure: [{ kind: 'figure', png: PNG_1X1 }],
      text: [{ kind: 'text', text: 'hello <b>there</b>' }],
      error: [{ kind: 'error', ename: 'NameError', evalue: 'boom', traceback: ['line 1'] }],
    };
    await page.route(viewPath, (route) => {
      const ref = route.request().url().split('/').pop()!;
      return views[ref]
        ? route.fulfill({ json: { items: views[ref] } })
        : route.fulfill({ status: 404, json: { error: 'gone' } });
    });
  });

  test('cells, table, figure, text, error, timeout, marks and cohort load render in run order', async ({
    page,
  }) => {
    await openChat(page);
    await ask(page, 'analyse my cohort');

    await expect(page.getByTestId('workbench-summary')).toContainText(
      'Ran 6 cells: 1 table, 1 figure, text',
    );
    await expect(page.getByTestId('workbench-cell')).toHaveCount(0);
    await expect(page.getByTestId('workbench-actions')).toHaveCount(0);
    await expect(page.getByTestId('explorer-assistant-open-workspace')).toContainText(
      'Needs a look',
    );
    await page.getByTestId('workbench-summary').click();

    await expect(page.getByTestId('workbench-cell')).toHaveCount(6);
    await expect(page.getByTestId('workbench-cell-code')).toHaveText([
      /df\.head\(\)/,
      /df\.age\.plot\.hist\(\)/,
      /print\(1\)/,
      /boom\(\)/,
      /while True: pass/,
      /gone\(\)/,
    ]);
    const code = page.getByTestId('workbench-cell-code').first();
    await expect(code).toBeHidden();
    await page.getByText('Code (1 line)').first().click();
    await expect(code).toBeVisible();
    await expect(code.locator('.shiki')).toHaveText('df.head()');
    await expect(page.getByTestId('workbench-cohort-load')).toContainText(
      '1,204 rows and 7 columns',
    );
    await expect(page.getByTestId('workbench-table-row')).toHaveCount(10);
    await expect(page.getByTestId('workbench-cells').locator('img')).toBeVisible();
    await expect(page.getByTestId('workbench-text')).toHaveText('hello <b>there</b>');
    await expect(page.getByTestId('workbench-error')).toContainText('NameError');
    await expect(page.getByTestId('workbench-timeout')).toBeVisible();
    await expect(page.getByTestId('workbench-change')).toBeHidden();
    await page.getByTestId('workbench-earlier').getByText('1 earlier attempt').click();
    await expect(page.getByTestId('workbench-unavailable')).toContainText(
      'This result is no longer available',
    );
    await expect(page.getByTestId('workbench-change')).toContainText('Dropped');

    await expect(page.getByTestId('workbench-cells').getByText(/download|export/i)).toHaveCount(0);
    await page.getByTestId('workbench-table-next').click();
    await expect(page.getByTestId('workbench-table-row').first()).toContainText('10');
  });
  test('a table and a figure from one cell share a row', async ({ page }) => {
    await page.route(viewPath, (route) =>
      route.fulfill({
        json: {
          items: [
            {
              kind: 'table',
              columns: [{ name: 'age' }],
              rows: [[40]],
              totalRows: 1,
              truncated: false,
            },
            { kind: 'figure', png: PNG_1X1 },
          ],
        },
      }),
    );
    await openChat(page);
    await ask(page, 'analyse my cohort');
    await openWorkspace(page);
    const output = page.getByTestId('workbench-output').first();
    const table = (await output.getByTestId('workbench-table').boundingBox())!;
    const figure = (await output.locator('img').boundingBox())!;
    expect(figure.x).toBeGreaterThan(table.x + table.width);
    expect(figure.y).toBeLessThan(table.y + table.height);
  });

  test('shows the assistant’s update and the running cell until the reply arrives', async ({
    page,
  }) => {
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route(workbenchPath, async (route) => {
      await released;
      await route.fulfill({
        json: {
          response: 'It took a while.',
          cells: [
            { cellId: 'c1', language: 'python', code: 'time.sleep(20)', outcome: 'SUCCEEDED' },
          ],
        },
      });
    });
    await page.route(`${workbenchPath}/*`, (route) =>
      route.fulfill({
        status: 202,
        json: {
          cells: [{ language: 'python', code: 'time.sleep(20)', status: 'running' }],
          updates: [{ text: 'Loading the cohort' }],
        },
      }),
    );
    await openChat(page);
    await ask(page, 'analyse my cohort');

    await expect(page.getByTestId('workbench-update')).toHaveText('Loading the cohort');
    await expect(page.getByTestId('explorer-assistant-thinking')).toHaveText('Running cell 1…');
    await openWorkspace(page);
    await expect(page.getByTestId('workbench-progress')).toBeVisible();
    await expect(page.getByTestId('workbench-cell-code')).toContainText('time.sleep(20)');
    await expect(page.getByTestId('explorer-assistant-message-assistant')).toHaveCount(0);

    release();
    await expect(page.getByTestId('explorer-assistant-message-text')).toContainText(
      'It took a while.',
    );
    await expect(page.getByTestId('workbench-turn-progress')).toHaveCount(0);
    await expect(page.getByTestId('workbench-update')).toHaveCount(0);
    await expect(page.getByTestId('workbench-progress')).toHaveCount(0);
    await expect(page.getByTestId('workbench-cell')).toHaveCount(1);
  });

  test('attaches a paper, sends it with the message, and keeps the update above the reply', async ({
    page,
  }) => {
    const update = { text: 'Loading adults with **asthma**. Age: matched.' };
    const uploads: { url: string; type?: string }[] = [];
    let locked = true;
    await page.route('**/picsure/ai/workbench/paper*', (route) => {
      const request = route.request();
      uploads.push({ url: request.url(), type: request.headers()['content-type'] });
      return locked
        ? route.fulfill({
            status: 422,
            json: {
              errorType: 'paper_locked',
              message: 'This PDF is password-protected or locked.',
            },
          })
        : route.fulfill({ json: { paperId: 'paper-1', pages: 25 } });
    });
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    const sent: { paperId?: string; conversationId?: string }[] = [];
    await page.route(workbenchPath, async (route) => {
      sent.push(route.request().postDataJSON());
      await released;
      await route.fulfill({ json: { response: 'It differs in one way.', updates: [update] } });
    });
    await page.route(`${workbenchPath}/*`, (route) =>
      route.fulfill({ status: 202, json: { cells: [], updates: [update] } }),
    );
    await openChat(page);

    const pdf = { name: 'paper.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') };
    const attach = async () => {
      const chooser = page.waitForEvent('filechooser');
      await page.getByTestId('workbench-paper-attach').press('Enter');
      await (await chooser).setFiles(pdf);
    };
    await attach();
    await expect(page.getByTestId('workbench-paper-error')).toHaveText(
      'This PDF is password-protected or locked.',
    );
    locked = false;
    await attach();
    await expect(page.getByTestId('workbench-paper')).toContainText('paper.pdf · 25 pages');
    await expect(page.getByTestId('workbench-paper')).toContainText('Only the text was read');
    await expect(page.getByTestId('workbench-paper-error')).toHaveCount(0);

    await ask(page, 'reproduce this paper');
    await expect(page.getByTestId('workbench-update')).toContainText('Loading adults with asthma');
    await expect(page.getByTestId('explorer-assistant-message-assistant')).toHaveCount(0);
    release();
    await expect(page.getByTestId('explorer-assistant-message-text')).toContainText(
      'It differs in one way.',
    );
    await expect(page.getByTestId('workbench-update')).toHaveCount(1);

    expect(sent[0].paperId).toBe('paper-1');
    const last = uploads.at(-1)!;
    expect(new URL(last.url).searchParams.get('conversationId')).toBe(sent[0].conversationId);
    expect(last.type).toBe('application/pdf');
    expect(last.url).not.toContain('paper.pdf');
  });

  test('downloads the code as a notebook and as a .py file, and says outputs are not included', async ({
    page,
  }) => {
    const requests: string[] = [];
    await page.route('**/picsure/ai/workbench/download*', (route) => {
      requests.push(new URL(route.request().url()).search);
      const py = route.request().url().includes('format=py');
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
        body: py ? 'print(1)\n' : '{"cells":[]}',
      });
    });
    await openChat(page);
    await ask(page, 'analyse my cohort');
    await openWorkspace(page);
    await expect(page.getByTestId('workbench-actions')).toBeVisible();

    const notebook = page.waitForEvent('download');
    await download(page, 'ipynb');
    const nb = await notebook;
    expect(nb.suggestedFilename()).toBe('analysis.ipynb');
    expect(await readFile((await nb.path())!, 'utf8')).toBe('{"cells":[]}');
    await expect(page.getByTestId('workbench-download-note')).toContainText('not included');

    const script = page.waitForEvent('download');
    await download(page, 'py');
    const py = await script;
    expect(py.suggestedFilename()).toBe('analysis.py');
    expect(await readFile((await py.path())!, 'utf8')).toBe('print(1)\n');

    expect(requests[0]).toMatch(/conversationId=.+&format=ipynb/);
    expect(requests[1]).toMatch(/format=py/);
  });

  test('asks for a draft report, then downloads it and says it contains results', async ({
    page,
  }) => {
    const headings = ['Introduction', 'Methods', 'Results', 'Discussion', 'Conclusion'];
    const chart = { output_type: 'display_data', metadata: {}, data: { 'image/png': PNG_1X1 } };
    const report = {
      cells: [
        ...headings.map((h) => ({ cell_type: 'markdown', source: `## ${h}` })),
        { cell_type: 'code', source: 'df.plot()', outputs: [chart] },
      ],
    };
    const sent: string[] = [];
    await page.route(workbenchPath, (route) => {
      sent.push(route.request().postDataJSON().message);
      return route.fulfill({
        json: /draft report/.test(sent.at(-1)!)
          ? { response: 'It is ready.', report: 'ready' }
          : {
              response: 'Ran it.',
              report: 'available',
              cells: [
                { cellId: 'c1', language: 'python', code: 'df.plot()', outcome: 'SUCCEEDED' },
              ],
            },
      });
    });
    const requests: string[] = [];
    await page.route('**/picsure/ai/workbench/download*', (route) => {
      requests.push(new URL(route.request().url()).search);
      return route.fulfill({
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
        body: JSON.stringify(report),
      });
    });
    await openChat(page);
    await ask(page, 'analyse my cohort');
    await openWorkspace(page);
    await page.getByTestId('workbench-report').click();
    const saved = page.waitForEvent('download');
    await page.getByTestId('workbench-download-report').click();
    const file = await saved;

    expect(sent.at(-1)).toBe('Write a draft report of this analysis.');
    expect(requests).toEqual([expect.stringMatching(/conversationId=.+&format=report/)]);
    expect(file.suggestedFilename()).toBe('draft-report.ipynb');
    expect(JSON.parse(await readFile((await file.path())!, 'utf8'))).toEqual(report);
    await expect(page.getByTestId('workbench-download-note')).toContainText('It contains results');
  });

  test('a failed download shows the service’s message and the chat stays usable', async ({
    page,
  }) => {
    await page.route('**/picsure/ai/workbench/download*', (route) =>
      route.fulfill({ status: 422, json: { message: 'No code to download yet.' } }),
    );
    await openChat(page);
    await ask(page, 'analyse my cohort');
    await openWorkspace(page);
    await download(page, 'py');
    await expect(page.getByTestId('workbench-action-error')).toContainText(
      'No code to download yet.',
    );
    await expect(page.getByTestId('workbench-download-trigger')).toBeEnabled();
    await ask(page, 'analyse again');
    await expect(page.getByTestId('explorer-assistant-message-assistant')).toHaveCount(2);
  });

  test('closing the session asks first, says it is closed, and its results no longer open', async ({
    page,
  }) => {
    let closes = 0;
    await page.route('**/picsure/ai/workbench/session', (route) => {
      closes++;
      return route.fulfill({ status: 204 });
    });
    await openChat(page);
    await ask(page, 'analyse my cohort');
    await openWorkspace(page);
    await expect(page.getByTestId('workbench-text')).toBeVisible();

    await page.getByTestId('workbench-close').click();
    expect(closes).toBe(0);
    await page.getByRole('button', { name: 'Close session', exact: true }).last().click();

    await expect(page.getByTestId('workbench-session-closed')).toContainText('no longer open');
    await expect(page.getByTestId('workbench-closed').first()).toContainText('session is closed');
    await expect(page.getByTestId('workbench-text')).toHaveCount(0);
    await expect(page.getByTestId('workbench-actions')).toHaveCount(0);
    await expect(page.getByTestId('workbench-cell-code').first()).toContainText('df.head()');
    expect(closes).toBe(1);

    await ask(page, 'analyse again');
    await expect(page.getByTestId('workbench-actions')).toBeVisible();
  });
});
