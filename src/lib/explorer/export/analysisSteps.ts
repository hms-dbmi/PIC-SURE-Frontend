import { config } from '#lib/config/config.svelte.ts';

/** A numbered step on Start Analysis for a CSV or time series export. */
export type DataFrameStep = 'workspace' | 'code' | 'token';

/** Whether the deployment has anything to say about creating a workspace. */
export function hasWorkspaceStep(): boolean {
  const { analysisSteps, goTo } = config.branding.explorePage;
  return Boolean(analysisSteps.workspace.trim()) || goTo.links.length > 0;
}

/** The steps a CSV or time series export shows, in order; their position gives their number. */
export function dataFrameSteps(): DataFrameStep[] {
  return [
    ...(hasWorkspaceStep() ? (['workspace'] as const) : []),
    ...(config.features.analyzeApi ? (['code', 'token'] as const) : []),
  ];
}

/** A numbered step on Start Analysis for a PFB export. */
export type PfbStep = 'workspace' | 'send' | 'download';

/**
 * The steps a PFB export shows, in order. The file goes to a platform through its export button,
 * or failing that through the Download button below the steps.
 */
export function pfbSteps(): PfbStep[] {
  const handOff: PfbStep[] = config.branding.explorePage.pfbExportUrls?.length
    ? ['send']
    : config.features.explorer.allowDownload
      ? ['download']
      : [];
  return [...(hasWorkspaceStep() ? (['workspace'] as const) : []), ...handOff];
}

const COUNTS = ['', 'this step', 'these two steps', 'these three steps'];

/** The sentence after "Start Analysis:", e.g. "Follow these three steps to start your analysis." */
export function followStepsText(count: number): string {
  return COUNTS[count] ? `Follow ${COUNTS[count]} to start your analysis.` : '';
}
