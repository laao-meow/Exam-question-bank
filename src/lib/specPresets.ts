/** Built-in exam specifications: each topic becomes a subcategory. */
export interface SpecPreset {
  id: string
  name: string
  subject: string
  topics: string[]
}

export const SPEC_PRESETS: SpecPreset[] = [
  {
    id: 'ocr-a-chem-h432',
    name: 'OCR A Level Chemistry A (H432)',
    subject: 'Chemistry',
    topics: [
      '1.1.1 Planning',
      '1.1.2 Implementing',
      '1.1.3 Analysis',
      '1.1.4 Evaluation',
      '1.2.1 Practical skills',
      '1.2.2 Use of apparatus and techniques',
      '2.1.1 Atomic structure and isotopes',
      '2.1.2 Compounds, formulae and equations',
      '2.1.3 Amount of substance',
      '2.1.4 Acids',
      '2.1.5 Redox',
      '2.2.1 Electron structure',
      '2.2.2 Bonding and structure',
      '3.1.1 Periodicity',
      '3.1.2 Group 2',
      '3.1.3 The halogens',
      '3.1.4 Qualitative analysis',
      '3.2.1 Enthalpy changes',
      '3.2.2 Reaction rates',
      '3.2.3 Chemical equilibrium',
      '4.1.1 Basic concepts of organic chemistry',
      '4.1.2 Alkanes',
      '4.1.3 Alkenes',
      '4.2.1 Alcohols',
      '4.2.2 Haloalkanes',
      '4.2.3 Organic synthesis',
      '4.2.4 Analytical techniques',
      '5.1.1 How fast?',
      '5.1.2 How far?',
      '5.1.3 Acids, bases and buffers',
      '5.2.1 Lattice enthalpy',
      '5.2.2 Enthalpy and entropy',
      '5.2.3 Redox and electrode potentials',
      '5.3.1 Transition elements',
      '5.3.2 Qualitative analysis',
      '6.1.1 Aromatic compounds',
      '6.1.2 Carbonyl compounds',
      '6.1.3 Carboxylic acids and esters',
      '6.2.1 Amines',
      '6.2.2 Amino acids, amides and chirality',
      '6.2.3 Polyesters and polyamides',
      '6.2.4 Carbon–carbon bond formation',
      '6.2.5 Organic synthesis',
      '6.3.1 Chromatography and qualitative analysis',
      '6.3.2 Spectroscopy',
    ],
  },
  {
    id: 'ocr-a-bio-h420',
    name: 'OCR A Level Biology A (H420)',
    subject: 'Biology',
    topics: [
      '1.1.1 Planning',
      '1.1.2 Implementing',
      '1.1.3 Analysis',
      '1.1.4 Evaluation',
      '1.2.1 Practical skills',
      '1.2.2 Use of apparatus and techniques',
      '2.1.1 Cell structure',
      '2.1.2 Biological molecules',
      '2.1.3 Nucleotides and nucleic acids',
      '2.1.4 Enzymes',
      '2.1.5 Biological membranes',
      '2.1.6 Cell division, cell diversity and cellular organisation',
      '3.1.1 Exchange surfaces',
      '3.1.2 Transport in animals',
      '3.1.3 Transport in plants',
      '4.1.1 Communicable diseases, disease prevention and the immune system',
      '4.2.1 Biodiversity',
      '4.2.2 Classification and evolution',
      '5.1.1 Communication and homeostasis',
      '5.1.2 Excretion as an example of homeostatic control',
      '5.1.3 Neuronal communication',
      '5.1.4 Hormonal communication',
      '5.1.5 Plant and animal responses',
      '5.2.1 Photosynthesis',
      '5.2.2 Respiration',
      '6.1.1 Cellular control',
      '6.1.2 Patterns of inheritance',
      '6.1.3 Manipulating genomes',
      '6.2.1 Cloning and biotechnology',
      '6.3.1 Ecosystems',
      '6.3.2 Populations and sustainability',
    ],
  },
  {
    id: 'edexcel-maths-9ma0',
    name: 'Pearson Edexcel A Level Mathematics (9MA0)',
    subject: 'Maths',
    topics: [
      'P1 Proof',
      'P2 Algebra and functions',
      'P3 Coordinate geometry in the (x, y) plane',
      'P4 Sequences and series',
      'P5 Trigonometry',
      'P6 Exponentials and logarithms',
      'P7 Differentiation',
      'P8 Integration',
      'P9 Numerical methods',
      'P10 Vectors',
      'S1 Statistical sampling',
      'S2 Data presentation and interpretation',
      'S3 Probability',
      'S4 Statistical distributions',
      'S5 Statistical hypothesis testing',
      'M6 Quantities and units in mechanics',
      'M7 Kinematics',
      'M8 Forces and Newton’s laws',
      'M9 Moments',
    ],
  },
]

/** Position of each built-in spec topic within its spec, by name (case-insensitive). */
const SPEC_POSITION = new Map<string, number>()
for (const p of SPEC_PRESETS) p.topics.forEach((t, i) => SPEC_POSITION.set(t.toLowerCase(), i))

/**
 * Sort subcategories in spec order: topics from a built-in spec keep the spec's order,
 * anything else follows, sorted by name (numbers compared as numbers).
 */
export function bySpecOrder(a: { name: string }, b: { name: string }) {
  const pa = SPEC_POSITION.get(a.name.trim().toLowerCase()) ?? Infinity
  const pb = SPEC_POSITION.get(b.name.trim().toLowerCase()) ?? Infinity
  if (pa !== pb) return pa - pb
  return a.name.localeCompare(b.name, undefined, { numeric: true })
}
