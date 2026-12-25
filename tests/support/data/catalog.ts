/**
 * The studies and variables the mock server and the tests know about. Search, facets, concept
 * details and trees, the dashboard, counts and plots are all derived from this one list, so they
 * agree with each other. Study names are real, for believable screens; every number and
 * description is made up. To review a page with other data, edit `studies` below.
 */
import type {
  DictionaryConceptResult,
  Facet,
  SearchResult,
} from '#lib/api/picsure/dictionary.types.ts';

type Topic =
  | 'demographics'
  | 'vitals'
  | 'labs'
  | 'lifestyle'
  | 'cardiovascular'
  | 'respiratory'
  | 'metabolic'
  | 'mental_health'
  | 'samples';

export interface Variable {
  name: string;
  display: string;
  description: string;
  topic: Topic;
  values?: string[];
  min?: number;
  max?: number;
  unit?: string;
  /** Discover doesn't allow filtering on these. */
  stigmatized?: boolean;
}

interface Table {
  name: string;
  display: string;
  description: string;
  variables: Variable[];
}

export interface Study {
  ref: string;
  /** Consent group code, for studies that have one. */
  consent?: string;
  /** False for a study the mock user may only see in Discover. */
  authorized: boolean;
  abbreviation: string;
  fullName: string;
  summary: string;
  focus: string[];
  design: string;
  sponsor: string;
  program: string;
  participants: number;
  genomic: boolean;
  link: string | null;
  tables: Table[];
}

const YES_NO = ['Yes', 'No'];

const cat = (
  name: string,
  topic: Topic,
  display: string,
  description: string,
  values: string[] = YES_NO,
  extra: Partial<Variable> = {},
): Variable => ({ name, topic, display, description, values, ...extra });

const num = (
  name: string,
  topic: Topic,
  display: string,
  description: string,
  min: number,
  max: number,
  unit: string,
): Variable => ({ name, topic, display, description, min, max, unit });

export const studies: Study[] = [
  {
    ref: 'phs000007',
    consent: 'c1',
    authorized: true,
    abbreviation: 'FHS',
    fullName: 'Framingham Heart Study',
    summary:
      'A long-running community cohort that follows cardiovascular disease across three generations of participants.',
    focus: ['Cardiovascular Disease'],
    design: 'Prospective Longitudinal Cohort',
    sponsor: 'National Heart, Lung, and Blood Institute',
    program: 'BioData Catalyst',
    participants: 15144,
    genomic: true,
    link: 'https://example.org/studies/fhs',
    tables: [
      {
        name: 'pht000009',
        display: 'Clinic Exam 1',
        description: 'Measurements and interview answers from the first clinic visit.',
        variables: [
          cat('phv00000501', 'demographics', 'Sex', 'Sex of the participant', ['Female', 'Male']),
          num('phv00000502', 'demographics', 'Age at exam 1', 'Age at the visit', 5, 72, 'years'),
          num(
            'phv00000503',
            'vitals',
            'Body mass index',
            'Weight over height squared',
            13,
            58,
            'kg/m²',
          ),
          num(
            'phv00000504',
            'vitals',
            'Systolic blood pressure',
            'Mean of two seated readings',
            78,
            232,
            'mmHg',
          ),
          num(
            'phv00000505',
            'vitals',
            'Diastolic blood pressure',
            'Mean of two seated readings',
            40,
            134,
            'mmHg',
          ),
          cat(
            'phv00000506',
            'lifestyle',
            'Smoking status',
            'Cigarette smoking at the time of the exam',
            ['Never', 'Former', 'Current'],
          ),
        ],
      },
      {
        name: 'pht000309',
        display: 'Adjudicated Events',
        description: 'Cardiovascular events confirmed by the review committee.',
        variables: [
          cat(
            'phv00000601',
            'cardiovascular',
            'Myocardial infarction',
            'Heart attack confirmed at any follow-up',
          ),
          cat(
            'phv00000602',
            'cardiovascular',
            'Heart failure',
            'Congestive heart failure confirmed at any follow-up',
          ),
          cat('phv00000603', 'cardiovascular', 'Stroke type', 'Type of the first stroke, if any', [
            'None',
            'Ischemic',
            'Hemorrhagic',
            'Undetermined',
          ]),
        ],
      },
      {
        name: 'pht000999',
        display: 'Sample Attributes',
        description: 'Links participants to their sequenced samples.',
        variables: [
          cat('phv00000701', 'samples', 'FHS sample ID', 'Identifier of the sequenced sample', [
            'NWD100001',
            'NWD100002',
            'NWD100003',
          ]),
        ],
      },
    ],
  },
  {
    ref: 'phs000209',
    consent: 'c1',
    authorized: true,
    abbreviation: 'MESA',
    fullName: 'Multi-Ethnic Study of Atherosclerosis',
    summary: 'Studies early signs of cardiovascular disease before symptoms appear.',
    focus: ['Atherosclerosis', 'Cardiovascular Disease'],
    design: 'Prospective Longitudinal Cohort',
    sponsor: 'National Heart, Lung, and Blood Institute',
    program: 'BioData Catalyst',
    participants: 8296,
    genomic: true,
    link: 'https://example.org/studies/mesa',
    tables: [
      {
        name: 'pht001116',
        display: 'Exam 1 Main',
        description: 'Baseline exam, questionnaires and laboratory results.',
        variables: [
          num(
            'phv00082639',
            'demographics',
            'Age at baseline',
            'Age at the baseline exam',
            44,
            84,
            'years',
          ),
          cat(
            'phv00082640',
            'demographics',
            'Race and ethnicity',
            'Self-reported race and ethnicity',
            ['Black or African American', 'Chinese American', 'Hispanic or Latino', 'White'],
          ),
          num(
            'phv00082641',
            'labs',
            'Total cholesterol',
            'Fasting serum total cholesterol',
            54,
            406,
            'mg/dL',
          ),
          num('phv00082642', 'labs', 'Fasting glucose', 'Fasting serum glucose', 38, 507, 'mg/dL'),
          num(
            'phv00082643',
            'cardiovascular',
            'Coronary artery calcium score',
            'Mean Agatston score over two scans',
            0,
            6316,
            'Agatston units',
          ),
          cat(
            'phv00082644',
            'metabolic',
            'Type 2 diabetes',
            'Diabetes status by fasting glucose criteria',
            ['Normal', 'Impaired fasting glucose', 'Untreated diabetes', 'Treated diabetes'],
          ),
          cat(
            'phv00082645',
            'lifestyle',
            'Pack-years of smoking',
            'Lifetime cigarette smoking, grouped',
            ['0', '1-10', '11-20', '21-40', 'More than 40'],
          ),
        ],
      },
      {
        name: 'pht001999',
        display: 'Sample Attributes',
        description: 'Links participants to their sequenced samples.',
        variables: [
          cat('phv00082901', 'samples', 'MESA sample ID', 'Identifier of the sequenced sample', [
            'NWD200001',
            'NWD200002',
          ]),
        ],
      },
    ],
  },
  {
    ref: 'phs000284',
    consent: 'c1',
    authorized: true,
    abbreviation: 'CFS',
    fullName: 'Cleveland Family Study',
    summary: 'A family-based study of sleep apnea and its genetic and other risk factors.',
    focus: ['Sleep Apnea'],
    design: 'Family Cohort',
    sponsor: 'National Heart, Lung, and Blood Institute',
    program: 'BioData Catalyst',
    participants: 1530,
    genomic: false,
    link: null,
    tables: [
      {
        name: 'pht001902',
        display: 'Sleep Study',
        description: 'Overnight polysomnography results.',
        variables: [
          num(
            'phv00122011',
            'respiratory',
            'Apnea-hypopnea index',
            'Breathing events for each hour of sleep',
            0,
            162,
            'events/hour',
          ),
          num(
            'phv00122012',
            'respiratory',
            'Total sleep time',
            'Minutes asleep during the study',
            32,
            598,
            'minutes',
          ),
          num(
            'phv00122013',
            'respiratory',
            'Minimum oxygen saturation',
            'Lowest oxygen saturation during sleep',
            41,
            98,
            '%',
          ),
          cat(
            'phv00122014',
            'respiratory',
            'Asthma diagnosis',
            'Has a doctor ever said you have asthma?',
            ['Yes', 'No', "Don't know"],
          ),
          cat('phv00122015', 'respiratory', 'Snoring frequency', 'How often do you snore?', [
            'Never',
            'Rarely',
            'Sometimes',
            'Often',
            'Always',
          ]),
        ],
      },
    ],
  },
  {
    ref: 'phs000280',
    consent: 'c1',
    authorized: false,
    abbreviation: 'ARIC',
    fullName: 'Atherosclerosis Risk in Communities',
    summary:
      'Follows adults from four US communities to study the causes of atherosclerosis. The mock user has no access to this study.',
    focus: ['Atherosclerosis', 'Stroke'],
    design: 'Prospective Longitudinal Cohort',
    sponsor: 'National Heart, Lung, and Blood Institute',
    program: 'BioData Catalyst',
    participants: 15792,
    genomic: true,
    link: 'https://example.org/studies/aric',
    tables: [
      {
        name: 'pht004063',
        display: 'Visit 1',
        description: 'Baseline clinic visit.',
        variables: [
          num(
            'phv00204623',
            'demographics',
            'Age at visit 1',
            'Age at the baseline visit',
            44,
            66,
            'years',
          ),
          cat(
            'phv00204624',
            'cardiovascular',
            'Hypertension',
            'Hypertension by blood pressure or medication',
          ),
          num(
            'phv00204625',
            'labs',
            'HDL cholesterol',
            'Serum high-density lipoprotein cholesterol',
            10,
            163,
            'mg/dL',
          ),
          cat('phv00204626', 'lifestyle', 'Alcohol use', 'Drinking status at visit 1', [
            'Never',
            'Former',
            'Current',
          ]),
        ],
      },
    ],
  },
  {
    ref: 'NHANES',
    authorized: true,
    abbreviation: 'NHANES',
    fullName: 'National Health and Nutrition Examination Survey',
    summary: 'A survey of the health and nutrition of adults and children in the United States.',
    focus: ['Nutrition', 'Population Health'],
    design: 'Cross-Sectional Survey',
    sponsor: 'Centers for Disease Control and Prevention',
    program: 'Open Access',
    participants: 41474,
    genomic: false,
    link: 'https://example.org/studies/nhanes',
    tables: [
      {
        name: 'DEMO',
        display: 'Demographics',
        description: 'Household interview: who the participant is.',
        variables: [
          cat('RIAGENDR', 'demographics', 'Gender', 'Gender of the participant', [
            'Female',
            'Male',
          ]),
          num('RIDAGEYR', 'demographics', 'Age in years', 'Age at screening', 0, 85, 'years'),
          cat(
            'DMDEDUC2',
            'demographics',
            'Education level',
            'Highest level of education, adults 20 and over',
            [
              'Less than 9th grade',
              '9th to 11th grade',
              'High school graduate or equivalent',
              'Some college or associate degree',
              'College graduate or above',
              'Refused',
            ],
          ),
          cat('DMDMARTL', 'demographics', 'Marital status', 'Marital status of adults', [
            'Married',
            'Widowed',
            'Divorced',
            'Separated',
            'Never married',
            'Living with partner',
          ]),
        ],
      },
      {
        name: 'QUESTIONNAIRE',
        display: 'Questionnaires',
        description: 'Answers to the medical, diet and mental health questionnaires.',
        variables: [
          cat(
            'MCQ010',
            'respiratory',
            'Ever told you have asthma',
            'Has a doctor ever told you that you have asthma?',
            ['Yes', 'No', "Don't know"],
          ),
          cat(
            'MCQ160E',
            'cardiovascular',
            'Ever told you had a heart attack',
            'Has a doctor ever told you that you had a heart attack, also called a myocardial infarction?',
            ['Yes', 'No', "Don't know"],
          ),
          cat(
            'SMQ020',
            'lifestyle',
            'Smoked at least 100 cigarettes in life',
            'Have you smoked at least 100 cigarettes in your entire life?',
            ['Yes', 'No', 'Refused'],
          ),
          cat(
            'DPQ020',
            'mental_health',
            'Feeling down, depressed, or hopeless',
            'Over the last two weeks, how often have you been bothered by feeling down, depressed, or hopeless?',
            ['Not at all', 'Several days', 'More than half the days', 'Nearly every day'],
            { stigmatized: true },
          ),
          cat(
            'DUQ200',
            'lifestyle',
            'Ever used marijuana or hashish',
            'Have you ever, even once, used marijuana or hashish?',
            ['Yes', 'No', 'Refused'],
            { stigmatized: true },
          ),
        ],
      },
      {
        name: 'LABORATORY',
        display: 'Laboratory',
        description: 'Blood and urine test results from the mobile exam center.',
        variables: [
          num('LBXGH', 'labs', 'Glycohemoglobin', 'Hemoglobin A1c', 2, 19, '%'),
          num(
            'LBXVIDMS',
            'labs',
            'Vitamin D',
            'Serum 25-hydroxyvitamin D2 and D3',
            5,
            440,
            'nmol/L',
          ),
          num(
            'LBXTC',
            'labs',
            'Total cholesterol, NHANES',
            'Serum total cholesterol',
            59,
            813,
            'mg/dL',
          ),
        ],
      },
    ],
  },
  {
    ref: 'open_access-1000Genomes',
    authorized: true,
    abbreviation: '1000 Genomes',
    fullName: '1000 Genomes Project',
    summary: 'A public catalog of human genetic variation from populations around the world.',
    focus: ['Genetic Variation'],
    design: 'Population Reference Panel',
    sponsor: 'International Genome Sample Resource',
    program: 'Open Access',
    participants: 3202,
    genomic: true,
    link: 'https://example.org/studies/1000-genomes',
    tables: [
      {
        name: 'POPULATION',
        display: 'Population',
        description: 'Where each sample was collected.',
        variables: [
          cat('SEX_1KG', 'demographics', 'Sex, 1000 Genomes', 'Sex inferred from sequencing', [
            'Female',
            'Male',
          ]),
          cat(
            'SUPER_POPULATION',
            'demographics',
            'Super population',
            'Continental ancestry group',
            ['African', 'Admixed American', 'East Asian', 'European', 'South Asian'],
          ),
          cat(
            'SAMPLE_ID_1KG',
            'samples',
            '1000 Genomes sample ID',
            'Identifier of the sequenced sample',
            ['HG00096', 'HG00097', 'NA12878'],
          ),
        ],
      },
    ],
  },
];

/** The consent list PSAMA would give the mock user, e.g. `phs000007.c1`. */
export const consentOf = ({ ref, consent }: Study) => (consent ? `${ref}.${consent}` : ref);
export const userConsents = studies.filter((s) => s.authorized).map(consentOf);

/* --- Concepts ------------------------------------------------------------------------- */

export interface CatalogConcept {
  conceptPath: string;
  study: Study;
  table: Table;
  variable: Variable;
}

const studyPath = (study: Study) => `\\${study.ref}\\`;
const tablePath = (study: Study, table: Table) => `${studyPath(study)}${table.name}\\`;

export const concepts: CatalogConcept[] = studies.flatMap((study) =>
  study.tables.flatMap((table) =>
    table.variables.map((variable) => ({
      conceptPath: `${tablePath(study, table)}${variable.name}\\`,
      study,
      table,
      variable,
    })),
  ),
);
const byPath = new Map(concepts.map((concept) => [concept.conceptPath, concept]));
export const findConcept = (conceptPath: string) => byPath.get(conceptPath);

/** A variable by name, for data that refers to the catalog. */
export function conceptOf(name: string): CatalogConcept {
  const concept = concepts.find(({ variable }) => variable.name === name);
  if (!concept) throw new Error(`No variable ${name} in the mock catalog`);
  return concept;
}
export const pathOf = (name: string) => conceptOf(name).conceptPath;

/** A variable as concept search lists it. */
function toSearchResult({ conceptPath, study, variable }: CatalogConcept): SearchResult {
  const { name, display, description, values, min, max } = variable;
  return {
    conceptPath,
    name,
    display,
    description,
    dataset: study.ref,
    studyAcronym: study.abbreviation,
    allowFiltering: !variable.stigmatized,
    ...(values
      ? { type: 'Categorical' as const, values }
      : { type: 'Continuous' as const, min, max }),
    children: null,
    meta: null,
  };
}

function toFolder(study: Study, table?: Table): SearchResult {
  return {
    type: 'Categorical',
    conceptPath: table ? tablePath(study, table) : studyPath(study),
    name: table?.name ?? study.ref,
    display: table?.display ?? study.fullName,
    description: table?.description ?? study.summary,
    dataset: study.ref,
    studyAcronym: study.abbreviation,
    allowFiltering: true,
    values: [],
    children: null,
    meta: null,
  };
}

/** The concepts from the study's root down to `conceptPath`, or undefined if there is no such path. */
export function hierarchy(ref: string, conceptPath: string): SearchResult[] | undefined {
  const study = studies.find((s) => s.ref === ref);
  if (!study) return undefined;
  const root = toFolder(study);
  if (conceptPath === root.conceptPath) return [root];
  const table = study.tables.find((t) => conceptPath.startsWith(tablePath(study, t)));
  if (!table) return undefined;
  const folder = toFolder(study, table);
  if (conceptPath === folder.conceptPath) return [root, folder];
  const concept = findConcept(conceptPath);
  return concept && [root, folder, toSearchResult(concept)];
}

export function detail(ref: string, conceptPath: string): SearchResult | undefined {
  const chain = hierarchy(ref, conceptPath);
  const result = chain?.at(-1);
  const study = studies.find((s) => s.ref === ref);
  if (!chain || !result || !study) return undefined;
  const variable = findConcept(conceptPath)?.variable;
  return {
    ...result,
    meta: variable && {
      ...(variable.unit && { unit: variable.unit }),
      topic: topics[variable.topic].display,
      stigmatized: String(!!variable.stigmatized),
    },
    table: chain.length > 1 ? { ...chain[1], meta: { version: 'v1' } } : null,
    study: {
      ...toFolder(study),
      ref: study.ref,
      fullName: study.fullName,
      abbreviation: study.abbreviation,
      meta: {
        study_design: study.design,
        study_focus: study.focus.join(', '),
        sponsor: study.sponsor,
        ...(study.link && { study_link: study.link }),
      },
    },
  };
}

// `children` is null for a variable, and empty for a folder whose children weren't asked for.
function withChildren(study: Study, levels: number, table?: Table): SearchResult {
  const folder = toFolder(study, table);
  if (levels <= 0) return { ...folder, children: [] };
  if (!table) {
    return { ...folder, children: study.tables.map((t) => withChildren(study, levels - 1, t)) };
  }
  const variables = concepts.filter((c) => c.study === study && c.table === table);
  return { ...folder, children: variables.map(toSearchResult) };
}

/**
 * The dictionary's subtree answer: the concept at `conceptPath` with `depth` levels of children,
 * as the only child of its immediate parent. A study has no parent, so it is the root itself.
 */
export function tree(ref: string, conceptPath: string, depth: number): SearchResult | undefined {
  const study = studies.find((s) => s.ref === ref);
  const chain = hierarchy(ref, conceptPath);
  if (!study || !chain) return undefined;
  if (chain.length === 1) return withChildren(study, depth);
  const [root, folder, variable] = chain;
  const table = study.tables.find((t) => t.name === folder.name);
  if (variable) return { ...folder, children: [variable] };
  return { ...root, children: [withChildren(study, depth, table)] };
}

export const allTrees = (depth: number) => studies.map((study) => withChildren(study, depth));

/* --- Search and facets ---------------------------------------------------------------- */

const topics: Record<Topic, { display: string; parent?: string }> = {
  demographics: { display: 'Demographics' },
  vitals: { display: 'Vital Signs' },
  labs: { display: 'Laboratory Tests' },
  lifestyle: { display: 'Lifestyle' },
  cardiovascular: { display: 'Cardiovascular', parent: 'conditions' },
  respiratory: { display: 'Respiratory and Sleep', parent: 'conditions' },
  metabolic: { display: 'Metabolic', parent: 'conditions' },
  mental_health: { display: 'Mental Health', parent: 'conditions' },
  samples: { display: 'Samples' },
};

interface FacetDefinition {
  name: string;
  display: string;
  description: string;
  matches: (concept: CatalogConcept) => boolean;
  children?: FacetDefinition[];
}

const topicFacet = (topic: Topic): FacetDefinition => ({
  name: topic,
  display: topics[topic].display,
  description: `Variables about ${topics[topic].display.toLowerCase()}`,
  matches: ({ variable }) => variable.topic === topic,
});
const topicNames = Object.keys(topics) as Topic[];

// `dataset_id` feeds the landing page's Data Sources count, and `data_source_genomic` is the facet
// the export page's sample ID checkbox searches with.
const facetCategories: {
  name: string;
  display: string;
  description: string;
  facets: FacetDefinition[];
}[] = [
  {
    name: 'dataset_id',
    display: 'Study Name',
    description: 'The study a variable comes from',
    facets: studies.map((study) => ({
      name: study.ref,
      display: study.abbreviation,
      description: study.fullName,
      matches: (concept) => concept.study === study,
    })),
  },
  {
    name: 'topic',
    display: 'Topic',
    description: 'What a variable measures',
    facets: [
      ...topicNames.filter((topic) => !topics[topic].parent).map(topicFacet),
      {
        name: 'conditions',
        display: 'Conditions',
        description: 'Diagnoses, events and symptoms',
        matches: ({ variable }) => topics[variable.topic].parent === 'conditions',
        children: topicNames.filter((topic) => topics[topic].parent).map(topicFacet),
      },
    ],
  },
  {
    name: 'data_type',
    display: 'Type of Variable',
    description: 'Whether a variable holds categories or numbers',
    facets: [
      {
        name: 'categorical',
        display: 'Categorical',
        description: 'Variables with a list of values',
        matches: ({ variable }) => !!variable.values,
      },
      {
        name: 'continuous',
        display: 'Continuous',
        description: 'Variables with a numeric range',
        matches: ({ variable }) => !variable.values,
      },
    ],
  },
  {
    name: 'data_source',
    display: 'Data Source',
    description: 'Where a value comes from',
    facets: [
      {
        name: 'data_source_genomic',
        display: 'Genomic',
        description: 'Associated with genomic data',
        matches: ({ variable }) => variable.topic === 'samples',
      },
      {
        name: 'data_source_phenotypic',
        display: 'Phenotypic',
        description: 'Clinical, survey and exam data',
        matches: ({ variable }) => variable.topic !== 'samples',
      },
    ],
  },
];

export interface CatalogSearch {
  search?: string;
  facets?: Pick<Facet, 'name' | 'category'>[];
  consents?: string[];
}

const searchText = ({ conceptPath, study, table, variable }: CatalogConcept) =>
  [
    conceptPath,
    variable.display,
    variable.description,
    ...(variable.values ?? []),
    table.display,
    study.abbreviation,
    study.fullName,
  ]
    .join(' ')
    .toLowerCase();

function facetMatches(concept: CatalogConcept, category: string, names: string[]): boolean {
  const definitions = facetCategories.find((c) => c.name === category)?.facets ?? [];
  return definitions
    .flatMap((facet) => [facet, ...(facet.children ?? [])])
    .some((facet) => names.includes(facet.name) && facet.matches(concept));
}

/**
 * Concepts that hold every search word and match the facets: any facet within a category, and
 * every category. As in the dictionary, an empty consent list means no consent filter.
 */
export function searchCatalog(
  { search = '', facets = [], consents = [] }: CatalogSearch,
  ignoredCategory?: string,
): CatalogConcept[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const selected = Object.groupBy(
    facets.filter((facet) => facet.category !== ignoredCategory),
    (facet) => facet.category,
  );
  return concepts.filter((concept) => {
    if (consents.length > 0 && !consents.includes(consentOf(concept.study))) return false;
    const text = searchText(concept);
    if (!words.every((word) => text.includes(word))) return false;
    return Object.entries(selected).every(([category, picked = []]) =>
      facetMatches(
        concept,
        category,
        picked.map((facet) => facet.name),
      ),
    );
  });
}

/** One page of concepts, as the dictionary answers a search. */
export function searchPage(
  matching: CatalogConcept[],
  number = 0,
  size = 10,
): DictionaryConceptResult {
  const content = matching.slice(number * size, (number + 1) * size).map(toSearchResult);
  const totalPages = Math.ceil(matching.length / size);
  const sort = { sorted: false, unsorted: true, empty: true };
  return {
    content,
    number,
    size,
    sort,
    totalPages,
    totalElements: matching.length,
    numberOfElements: content.length,
    first: number === 0,
    last: number >= totalPages - 1,
    empty: content.length === 0,
    pageable: {
      pageNumber: number,
      pageSize: size,
      offset: number * size,
      paged: true,
      unpaged: false,
      sort,
    },
  };
}

/** Every facet with its count. A category's own selections don't change its counts. */
/** Like the dictionary, facets come most matches first; a nested facet's children don't. */
export function countFacets(request: CatalogSearch) {
  return facetCategories.map(({ facets, ...category }) => {
    const matching = searchCatalog(request, category.name);
    const toFacet = ({ matches, children, ...facet }: FacetDefinition): Facet => ({
      ...facet,
      category: category.name,
      count: matching.filter(matches).length,
      children: children?.map(toFacet),
      meta: null,
    });
    return { ...category, facets: facets.map(toFacet).sort((a, b) => b.count - a.count) };
  });
}
