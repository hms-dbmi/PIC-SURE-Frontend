import { createLog, log } from '#lib/telemetry/logger.ts';

import { downloadCode, type DownloadFormat } from './api.ts';

const FILE_NAMES: Record<DownloadFormat, string> = {
  ipynb: 'analysis.ipynb',
  py: 'analysis.py',
  report: 'draft-report.ipynb',
};

const status = (e: unknown) => (e as { status?: number } | undefined)?.status;
const serviceMessage = (e: unknown) => {
  const message = (e as { body?: { message?: unknown } } | undefined)?.body?.message;
  return typeof message === 'string' && message ? message : '';
};

function save(bytes: ArrayBuffer, name: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** Saves the file in the browser. Returns what to tell the researcher when that failed, or ''. */
export async function downloadFile(
  conversationId: string,
  format: DownloadFormat,
): Promise<string> {
  log(createLog('DOWNLOAD', 'chat.workbench.download', { format }));
  try {
    save(await downloadCode(conversationId, format), FILE_NAMES[format]);
    return '';
  } catch (e) {
    const what = format === 'report' ? 'report' : 'code';
    if (status(e) === 404) {
      return `The analysis session has ended, so there is no ${what} to download.`;
    }
    if (status(e) === 422 && serviceMessage(e)) return serviceMessage(e);
    return `The ${what} could not be downloaded. Try again.`;
  }
}
