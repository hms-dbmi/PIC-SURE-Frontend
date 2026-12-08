// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({
  features: { analyzeApi: true },
  explorePage: {
    analysisSteps: { workspace: '' },
    goTo: { links: [] as { title: string; url: string }[] },
    codeBlocks: { PythonExport: 'queryID = "{{queryId}}"', RExport: 'queryID <- "{{queryId}}"' },
  },
}));

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('#lib/auth/session.svelte.ts', () => ({
  session: {
    user: { email: 'researcher@example.org' },
    loadUser: () => Promise.resolve(),
    onQueryDiscard: () => {},
    onEnd: () => {},
  },
}));
vi.mock('#lib/config/config.svelte.ts', () => ({
  config: {
    features: mocks.features,
    branding: { explorePage: mocks.explorePage },
  },
}));
import DataFrameSteps from './DataFrameSteps.svelte';
import { exportState } from './export.svelte.ts';

beforeEach(() => {
  mocks.features.analyzeApi = true;
  mocks.explorePage.analysisSteps.workspace =
    'Create a workspace. Follow the <a href="https://example.org/guide">User Guide</a>.';
  mocks.explorePage.goTo.links = [{ title: 'Terra', url: 'https://terra.example.org' }];
  exportState.setDatasetId('dataset-1');
});

afterEach(() => {
  cleanup();
  exportState.resetStepper();
});

const steps = () => screen.queryAllByTestId('analysis-step');

it('numbers the workspace, code and token steps in that order', () => {
  render(DataFrameSteps);

  expect(steps().map((step) => step.firstElementChild?.textContent?.trim())).toEqual([
    'STEP 1: Create a workspace. Follow the User Guide.',
    'STEP 2: Copy and paste either Python or R code in an analysis workspace.',
    'STEP 3: Copy your personal access token and save as a text file called "token.txt" in the same working directory to execute the code above.',
  ]);
});

it('links from the workspace text and keeps the platform buttons in step 1', () => {
  render(DataFrameSteps);
  const [workspace] = steps();

  expect(within(workspace).getByRole('link', { name: 'User Guide' })).toHaveAttribute(
    'href',
    'https://example.org/guide',
  );
  expect(within(workspace).getByRole('link', { name: 'Terra' })).toHaveAttribute(
    'href',
    'https://terra.example.org',
  );
});

it('strips unsafe markup from the workspace text', () => {
  mocks.explorePage.analysisSteps.workspace =
    'Go <img src="x" onerror="alert(1)"><script>x</script>';
  render(DataFrameSteps);

  const [workspace] = steps();
  expect(workspace.querySelector('script')).toBeNull();
  expect(workspace.querySelector('img')?.getAttribute('onerror')).toBeNull();
});

it('offers Python and R code with the dataset id, and no Download tab', () => {
  render(DataFrameSteps);
  const code = steps()[1];

  const tabs = within(code).getAllByRole('tab');
  expect(tabs.map((tab) => tab.textContent?.trim())).toEqual(['Python', 'R']);
  expect(code.textContent).toContain('queryID = "dataset-1"');
  expect(screen.queryByRole('tab', { name: 'Download' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Download/ })).toBeNull();
});

it('puts the token card in the last step, under the code', async () => {
  render(DataFrameSteps);
  const [, code, token] = steps();

  expect(await within(token).findByText('researcher@example.org')).toBeTruthy();
  expect(code.compareDocumentPosition(token) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('drops step 1 and renumbers when there is no workspace text or platform link', () => {
  mocks.explorePage.analysisSteps.workspace = '  ';
  mocks.explorePage.goTo.links = [];
  render(DataFrameSteps);

  expect(steps().map((step) => step.querySelector('b')?.textContent)).toEqual([
    'STEP 1:',
    'STEP 2:',
  ]);
  expect(steps()[0].textContent).toContain('Python or R code');
});

it('keeps step 1 for platform links alone', () => {
  mocks.explorePage.analysisSteps.workspace = '';
  render(DataFrameSteps);

  expect(steps()).toHaveLength(3);
  expect(steps()[0].firstElementChild?.textContent?.trim()).toBe(
    'STEP 1: Create a workspace in one of these analysis platforms.',
  );
  expect(within(steps()[0]).getByRole('link', { name: 'Terra' })).toBeTruthy();
});

it('shows only the workspace step without the analysis API', () => {
  mocks.features.analyzeApi = false;
  render(DataFrameSteps);

  expect(steps()).toHaveLength(1);
  expect(screen.queryByRole('tab')).toBeNull();
  expect(document.querySelector('#user-token-container')).toBeNull();
});
