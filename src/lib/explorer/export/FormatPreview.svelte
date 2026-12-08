<script lang="ts">
  import { cardClass } from '#lib/ui/surface.ts';
  import type { ExpectedResultType } from '#lib/query/query.ts';

  type PreviewResultType = Extract<
    ExpectedResultType,
    'DATAFRAME' | 'DATAFRAME_TIMESERIES' | 'DATAFRAME_PFB'
  >;

  interface Props {
    resultType: PreviewResultType;
    /** Display names of the selected variables, in export order. */
    variables: string[];
    participants: number;
    sample: boolean;
  }

  interface Table {
    title?: string;
    head: string[];
    rows: string[][];
  }

  let { resultType, variables, participants, sample }: Props = $props();

  const who = $derived(
    `${participants.toLocaleString('en-US')} participants (${sample ? 'sample' : 'full dataset'})`,
  );

  // Column orders follow HPDS: TimeseriesProcessor for time series, PfbWriter's
  // DATA_DICTIONARY_FIELDS for the PFB data dictionary.
  const preview = $derived.by((): { sentence: string; tables: Table[] } => {
    if (resultType === 'DATAFRAME_TIMESERIES') {
      const names = variables.length > 0 ? variables : ['Variable'];
      const pathOf = (i: number) => `\\…\\${names[i % names.length]}\\`;
      return {
        sentence: `One row per recorded value, with its date. A participant measured three times has three rows for that variable. ${who}.`,
        tables: [
          {
            head: ['PATIENT_NUM', 'CONCEPT_PATH', 'NVAL_NUM', 'TVAL_CHAR', 'TIMESTAMP'],
            rows: [
              ['1', pathOf(0), 'value', '', '2019-04-02'],
              ['1', pathOf(1), 'value', '', '2019-04-02'],
              ['1', pathOf(1), 'value', '', '2021-05-11'],
            ],
          },
        ],
      };
    }
    if (resultType === 'DATAFRAME_PFB') {
      const cols = variables.slice(0, 2);
      return {
        sentence: `One file with two tables. Terra and Seven Bridges import it directly. ${who}.`,
        tables: [
          {
            title: 'Patients',
            head: ['patient_id', ...cols, '…'],
            rows: ['1', '2'].map((id) => [id, ...cols.map(() => 'value'), '']),
          },
          {
            title: 'Data dictionary',
            head: ['concept_path', 'display', 'dataset', 'drs_uri'],
            rows: [['\\phs000001\\…\\', variables[0] ?? 'Variable', 'phs000001', 'drs://…']],
          },
        ],
      };
    }
    const cols = variables.slice(0, 3);
    return {
      sentence: `One row per participant, one column per variable you selected. Values are placeholders. ${who}.`,
      tables: [
        {
          head: ['Patient ID', ...cols, '…'],
          rows: ['1', '2', '3'].map((id) => [id, ...cols.map(() => 'value'), '']),
        },
      ],
    };
  });
</script>

<section class="{cardClass} bg-surface-50-950 overflow-hidden min-w-0" data-testid="format-preview">
  <header class="px-4 py-2 font-semibold border-b border-surface-200 bg-surface-100-900">
    What you will receive
  </header>
  <div class="px-4 py-3">
    <p class="text-sm mb-2" data-testid="format-preview-sentence">{preview.sentence}</p>
    {#each preview.tables as table, i (i)}
      {#if table.title}
        <h5 class="text-sm font-semibold mt-3 mb-1">{table.title}</h5>
      {/if}
      <div class="overflow-x-auto" data-testid="format-preview-table-wrap">
        <table class="table text-sm">
          <thead>
            <tr>
              {#each table.head as h, j (j)}
                <th class="whitespace-nowrap">{h}</th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each table.rows as row, r (r)}
              <tr>
                {#each row as cell, c (c)}
                  <td class="font-mono whitespace-nowrap">{cell}</td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/each}
  </div>
</section>
