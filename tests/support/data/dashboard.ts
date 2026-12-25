/** The dashboard's table and drawer, as the dictionary service describes each study. */
import type { DashboardResponse } from '#lib/api/picsure/dictionary.types.ts';
import { concepts, consentOf, studies, type Study } from './catalog';

// The dashboard reads a version out of a phs accession before comparing it with the consents.
const accessionOf = (study: Study) =>
  study.consent ? `${study.ref}.v1.p1.${study.consent}` : consentOf(study);

export const dashboard: DashboardResponse = {
  columns: [
    { label: 'Abbreviation', dataElement: 'abbreviation' },
    { label: 'Name', dataElement: 'name' },
    { label: 'Study Focus', dataElement: 'study_focus' },
    { label: 'Program', dataElement: 'program_name' },
    { label: 'Accession', dataElement: 'accession' },
    { label: 'Participants', dataElement: 'participants' },
    { label: 'Variables', dataElement: 'variables' },
    { label: 'Additional Information', dataElement: 'additional_info_link' },
  ],
  rows: studies.map((study, i) => ({
    dataset_id: String(i + 1),
    abbreviation: study.abbreviation,
    name: study.fullName,
    study_focus: study.focus.join(', '),
    program_name: study.program,
    accession: accessionOf(study),
    participants: study.participants.toLocaleString('en-US'),
    variables: concepts.filter((concept) => concept.study === study).length,
    additional_info_link: study.link,
  })),
};

/** What the drawer shows about the dashboard row with this `dataset_id`. */
export function dashboardDrawer(datasetId: string) {
  const study = studies[Number(datasetId) - 1];
  return (
    study && {
      datasetId: Number(datasetId),
      studyFullname: study.fullName,
      studyAbbreviation: study.abbreviation,
      consentGroups: study.consent ? ['General Research Use (GRU)'] : [],
      studySummary: study.summary,
      studyFocus: study.focus,
      studyDesign: study.design,
      sponsor: study.sponsor,
    }
  );
}
