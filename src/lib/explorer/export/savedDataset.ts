import { QueryVersion, type DataSet } from '#lib/api/picsure/datasets.ts';
import { runCount } from '#lib/api/picsure/query.ts';
import { config } from '#lib/config/config.svelte.ts';
import { conceptLookup } from '#lib/explorer/Dictionary.ts';
import {
  mapSearchResultAsExport,
  type SavedDatasetExport,
} from '#lib/explorer/export/export.svelte.ts';
import type { ExportRowInterface } from '#lib/explorer/export/ExportRow.ts';
import { toQueryJson, type Query } from '#lib/query/query.ts';
import { getExports } from '#lib/query/restore.ts';

/**
 * Whether a saved dataset can be exported again. Only a V3 query resubmits unchanged; a converted
 * V2 query would differ from the stored one, so its export would not join the dataset. A deleted
 * dataset must be restored first, so no new export is filed under it.
 */
export function canExportAgain(dataset: DataSet): dataset is DataSet & { query: Query } {
  return !dataset.archived && dataset.sourceVersion === QueryVersion.V3 && dataset.query !== null;
}

/**
 * Prepares a saved dataset for exporting again: counts its cohort, and makes a review row for
 * each stored column but the system fields, which the export page lists itself.
 */
export async function loadSavedExport(
  dataset: DataSet & { query: Query },
): Promise<{ saved: SavedDatasetExport; rows: ExportRowInterface[] }> {
  const { query } = dataset;
  const systemFields = config.settings.exportSystemFields;
  const select = [...new Set(query.select)].filter((path) => !systemFields.includes(path));
  const [participants, variables] = await Promise.all([
    runCount({
      query: toQueryJson({ ...query, expectedResultType: 'COUNT', sample: false }),
    }).catch(() => undefined),
    getExports(conceptLookup, { select }),
  ]);
  return {
    saved: {
      uuid: dataset.uuid,
      name: dataset.name,
      query,
      participants,
    },
    rows: variables.map((result) => ({
      ref: mapSearchResultAsExport(result),
      selected: true,
      variableId: result.conceptPath,
      name: result.display || result.name,
      description: result.description,
      type: result.type,
    })),
  };
}
