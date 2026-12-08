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
export type PfbStep = 'workspace' | 'send';

/** The steps a PFB export shows, in order. Step "send" needs export URLs or a download to point at. */
export function pfbSteps(): PfbStep[] {
  const { explorePage } = config.branding;
  const canSend =
    (explorePage.pfbExportUrls?.length ?? 0) > 0 || config.features.explorer.allowDownload;
  return [
    ...(hasWorkspaceStep() ? (['workspace'] as const) : []),
    ...(canSend ? (['send'] as const) : []),
  ];
}

const COUNTS = ['', 'this step', 'these two steps', 'these three steps'];

/** The sentence after "Start Analysis:", e.g. "Follow these three steps to start your analysis." */
export function followStepsText(count: number): string {
  return COUNTS[count] ? `Follow ${COUNTS[count]} to start your analysis.` : '';
}
