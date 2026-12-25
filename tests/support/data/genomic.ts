/** Genes and variants, for the genomic filters and the variant explorer. */
import type { GeneSearchPage } from '#lib/api/picsure/dictionary.types.ts';

export const genes = [
  '5_8S_rRNA',
  '5S_rRNA',
  '7SK',
  'A1BG',
  'A1CF',
  'A2M',
  'A2ML1',
  'A2ML1-AS1',
  'A2MP1',
  'A3GALT2',
  'A4GALT',
  'A4GNT',
  'A549',
  'A630',
  'A631',
  'A632',
  'A633',
  'A634',
  'A635',
  'A636',
  'A637',
  'A638',
  'A639',
  'A640',
  'A641',
  'A642',
  'CHD2',
  'CHD7',
  'CHD8',
  'CHD9',
  'CHD10',
  'CHD11',
  'CHD12',
  'CHD13',
  'BRCA1',
  'BRCA2',
  'BRCA3',
  'BRCA4',
  'BRCA5',
  'BRCA6',
  'BRCA7',
  'BRCA8',
  'BRCA9',
  'BRCA10',
  'BRCA11',
  'BRCA12',
  'BRCA13',
  'BRCA14',
  'BRCA15',
  'BRCA16',
  'BRCA17',
  'CHD18',
  'CHD19',
  'CHD20',
  'CHD21',
  'CHD22',
  'CHD23',
  'CHD24',
  'CHD25',
  'CHD26',
  'CHD27',
  'CHD28',
  'CHD29',
  'CHD30',
  'CHD31',
  'CHD32',
  'CHD33',
  'CHD34',
  'CHD35',
  'D10S1248',
  'D10S1249',
  'D10S1250',
  'D10S1251',
  'D10S1252',
  'D10S1253',
  'D10S1254',
  'D10S1255',
  'D10S1256',
];

/** A page of the genes that contain `search`. The first page is 1. */
export function genePage(page = 1, size = 20, search = ''): GeneSearchPage {
  const matching = genes.filter((gene) => gene.toLowerCase().includes(search.toLowerCase()));
  return {
    results: matching.slice((page - 1) * size, page * size),
    page,
    total: matching.length,
  };
}
export const geneValues = genePage();

const tsvHeader =
  'CHROM	POSITION	REF	ALT	Variant_consequence_calculated	Variant_class	AC	Gene_with_variant	Variant_severity	Variant_frequency_in_gnomAD	Variant_frequency_as_text	AN	Patients with this variant in subset	Patients with this variant NOT in subset';

export const variantDataAggregate =
  tsvHeader +
  '\n' +
  'somechrom	52478	Z	N	upstream_gene_variant	SNV	2	5_8S_rRNA	null	-10	Novel	2	1/1261	0/8192\n' +
  'somechrom	52485	C	R	upstream_gene_variant	SNV	2	5_8S_rRNA	null	-10	Rare	2	1/1261	0/1024\n' +
  'somechrom	52531	Z	X	upstream_gene_variant	SNV	2	5_8S_rRNA	null	-10	Novel	2	1/1261	0/1024\n' +
  'somechrom	52565	N	K	upstream_gene_variant	SNV	2	5_8S_rRNA	null	-10	Novel	2	1/1261	0/512\n' +
  'somechrom	52691	V	T	upstream_gene_variant	SNV	2	5_8S_rRNA	null	-10	Novel	2	1/1261	0/512\n' +
  'somechrom	52693	V	T	upstream_gene_variant	SNV	2	5_8S_rRNA	null	-10	Common	2	1/1261	0/512\n\n';

export const variantDataFull =
  tsvHeader +
  '  1 2 3 4 5\n' +
  'somechrom	52478	Z	N	upstream_gene_variant	SNV	2	5_8S_rRNA	null	-10	Novel	2	1/1261	0/8192  0/0 0/0 0/0 0/0 0/0\n' +
  'somechrom	52485	C	R	upstream_gene_variant	SNV	2	5_8S_rRNA	null	-10	Rare	2	1/1261	0/1024  0/0 1/1 0/0 0/0 0/0\n' +
  'somechrom	52531	Z	X	upstream_gene_variant	SNV	2	5_8S_rRNA	null	-10	Novel	2	1/1261	0/1024  0/0 0/0 0/0 0/0 0/0\n' +
  'somechrom	52565	N	K	upstream_gene_variant	SNV	2	5_8S_rRNA	null	-10	Novel	2	1/1261	0/512  0/0 0/0 0/0 0/0 1/0\n' +
  'somechrom	52691	V	T	upstream_gene_variant	SNV	2	5_8S_rRNA	null	-10	Novel	2	1/1261	0/512  0/0 0/0 0/0 0/1 0/0\n' +
  'somechrom	52693	V	T	upstream_gene_variant	SNV	2	5_8S_rRNA	null	-10	Common	2	1/1261	0/512  0/1 0/0 0/0 0/0 0/0\n\n';

/** How many rows both variant excerpts have. */
export const VARIANT_ROWS = variantDataAggregate.trim().split('\n').length - 1;
