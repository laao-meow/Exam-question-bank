import re, json, sys, os
B = os.environ.get('PACK_WORK', '.')
T = {
'1.1.1 Planning': r'independent variable|dependent variable|control(led)? variables?|plan an? (investigation|experiment)|design an? (investigation|experiment)|hypothes[ie]s|null hypothesis|risk assessment|how (the|a) student could (improve|modify)',
'1.1.2 Implementing': r'serial dilution|method the student|describe how (the|a|you) (student|scientist)? ?(could|would|should)? ?(carry out|set up|prepare|measure)|procedure|aseptic',
'1.1.3 Analysis': r'standard deviation|chi[- ]?squared?|χ2|t[- ]test|spearman|correlation coefficient|statistical test|degrees of freedom|critical value|percentage (change|increase|decrease)|calculate the (mean|rate|percentage|magnification)|significant figures|rate of reaction|plot a graph|line of best fit',
'1.1.4 Evaluation': r'\bevaluate|reliab|validity|valid\b|accura|precis|uncertaint|percentage error|anomal|limitation|repeatab|reproducib|systematic error|random error',
'1.2.1 Practical skills': r'practical|apparatus|data ?logger',
'1.2.2 Use of apparatus and techniques': r'microscope|eyepiece graticule|stage micrometer|colorimeter|chromatograph|\bR ?f\b|potometer|respirometer|dissect|haemocytometer|quadrat|transect|electrophoresis|biuret|benedict|iodine (solution|test)|emulsion test|stain',
'2.1.1 Cell structure': r'organelle|nucleolus|nuclear envelope|ribosome|rough endoplasmic|smooth endoplasmic|golgi|lysosome|mitochondri(on|a) (structure)|centriole|cytoskeleton|flagell|cilia\b|cilium|prokaryot|eukaryot|magnification|resolution|electron micro|light micro|vesicle|cell wall|chloroplast structure|microtubule|photomicrograph|electron micrograph',
'2.1.2 Biological molecules': r'carbohydrate|glucose|starch|glycogen|cellulose|monosaccharide|disaccharide|polysaccharide|glycosidic|triglyceride|phospholipid|fatty acid|lipid|cholesterol|amino acid|peptide bond|protein structure|primary structure|secondary structure|tertiary structure|quaternary|haemoglobin|collagen|hydrogen bond|water molecule|polar|inorganic ion|condensation reaction|hydrolysis|fibrous|globular|reducing sugar|ester bond|disulfide|disulphide|keratin|elastin|amylose|amylopectin|ribose',
'2.1.3 Nucleotides and nucleic acids': r'nucleotide|\bDNA\b|genetic code|degenerate|DNA replication|semi-?conservative|transcription|translation|mRNA|tRNA|codon|anticodon|genetic code|base pair|purine|pyrimidine|DNA polymerase|helicase|phosphodiester|\bADP\b|\bATP\b structure|polynucleotide|RNA',
'2.1.4 Enzymes': r'enzyme|active site|substrate|inhibit|cofactor|coenzyme|prosthetic group|activation energy|denatur|induced fit|lock and key|V ?max|catalas|amylase|protease|lipase|trypsin',
'2.1.5 Biological membranes': r'membrane|fluid mosaic|diffusion|osmosis|active transport|facilitated|channel protein|carrier protein|endocytosis|exocytosis|water potential|permeab|glycoprotein|glycolipid|cell signalling|receptor',
'2.1.6 Cell division, cell diversity and cellular organisation': r'mitosis|meiosis|cell cycle|interphase|prophase|metaphase|anaphase|telophase|cytokinesis|chromatid|homologous|crossing over|independent assortment|stem cell|differentiat|totipotent|pluripotent|multipotent|specialised cell|tissue|meristem|checkpoint|erythrocyte|neutrophil|squamous|ciliated epithelium|xylem vessel|palisade|guard cell|root hair',
'3.1.1 Exchange surfaces': r'gas exchange|alveol|trachea|bronch|ventilation|spirometer|tidal volume|vital capacity|breathing rate|oxygen uptake|gill|lamellae|counter-?current|spiracle|tracheole|surface area to volume|SA ?: ?V|surface area:volume|intercostal|diaphragm|lung|inspiration|expiration|cartilage|goblet',
'3.1.2 Transport in animals': r'heart|cardiac|atri(um|a|al)\b|ventric|valve|artery|arteries|vein|capillar|blood pressure|tissue fluid|lymph|haemoglobin|oxygen dissociation|bohr|carbonic anhydrase|chloride shift|fetal haemoglobin|myogenic|sino-?atrial|SAN|AVN|purkyne|bundle of his|electrocardiogram|ECG|circulatory system|double circulation|plasma|erythrocyte|oxyhaemoglobin|blood vessel',
'3.1.3 Transport in plants': r'xylem|phloem|transpiration|translocation|sieve tube|companion cell|potometer|stomata|stoma\b|root pressure|cohesion|adhesion|apoplast|symplast|casparian|endodermis|xerophyte|hydrophyte|mass flow|assimilates|sucrose loading|marram',
'4.1.1 Communicable diseases, disease prevention and the immune system': r'pathogen|bacteri|virus|viral|fung|protoctist|tuberculosis|malaria|HIV|AIDS|influenza|ring rot|tobacco mosaic|blight|athlete|disease transmission|vector|immune|antibod|antigen|lymphocyte|phagocyt|neutrophil|macrophage|T (helper|killer)|B cell|plasma cell|memory cell|vaccin|immunity|antibiotic|MRSA|clostridium|opsonin|agglutinin|antitoxin|clonal|inflammation|autoimmune|callose|lignin|herd',
'4.2.1 Biodiversity': r'biodiversity|species richness|species evenness|simpson|index of diversity|sampling|random sampl|quadrat|transect|capture|genetic diversity|polymorphi|proportion of polymorphic|conservation|in situ|ex situ|seed bank|habitat|endangered|captive breeding|CITES|rio convention|Countryside Stewardship|keystone',
'4.2.2 Classification and evolution': r'classif|taxonom|kingdom|domain|phylum|genus|binomial|phylogen|evolution|natural selection|adaptation|anatomical|physiological adaptation|behavioural adaptation|variation (within|between) species|continuous variation|discontinuous|darwin|fossil|convergent|archaea|resistance to',
'5.1.1 Communication and homeostasis': r'homeosta|negative feedback|positive feedback|thermoregulat|ectotherm|endotherm|body temperature|core temperature|vasoconstrict|vasodilat|sweat|shivering',
'5.1.2 Excretion as an example of homeostatic control': r'liver|hepatocyte|ornithine cycle|urea|deamination|kidney|nephron|glomerul|bowman|ultrafiltration|selective reabsorption|loop of henle|collecting duct|proximal convoluted|distal convoluted|ADH|osmoregulat|dialysis|kidney transplant|urine|creatinine|detoxif|kupffer',
'5.1.3 Neuronal communication': r'neurone|neuron\b|action potential|resting potential|depolari|repolari|hyperpolari|refractory|myelin|schwann|node of ranvier|saltatory|synap|neurotransmitter|acetylcholine|cholinergic|receptor cell|pacinian|sensory receptor|summation|nerve impulse|sodium ion channel|transducer',
'5.1.4 Hormonal communication': r'hormone|endocrine|adrenal|adrenaline|pancreas|islets of langerhans|insulin|glucagon|blood glucose|diabetes|second messenger|cyclic AMP|cAMP|alpha cells|beta cells|glycogenesis|glycogenolysis|gluconeogenesis|cortisol',
'5.1.5 Plant and animal responses': r'auxin|gibberellin|abscisic|ethene|cytokinin|tropism|phototrop|geotrop|gravitrop|apical dominance|abscission|herbivory|plant hormone|brain|cerebrum|cerebellum|medulla|hypothalamus|pituitary|reflex|fight or flight|heart rate|cardiovascular centre|muscle|sarcomere|actin|myosin|neuromuscular|skeletal muscle|smooth muscle|autonomic|sympathetic|parasympathetic|chemoreceptor|baroreceptor',
'5.2.1 Photosynthesis': r'photosynthe|chloroplast|thylakoid|granum|grana|stroma|chlorophyll|photosystem|light-?dependent|light-?independent|calvin cycle|RuBP|rubisco|GP\b|TP\b|triose phosphate|photolysis|photophosphorylation|compensation point|limiting factor|light intensity|carbon dioxide concentration',
'5.2.2 Respiration': r'respir|glycolysis|link reaction|krebs|electron transport chain|oxidative phosphorylation|chemiosmo|ATP synthase|NAD|FAD|pyruvate|acetyl ?co ?a|lactate|ethanol|anaerobic|aerobic|respiratory quotient|\bRQ\b|mitochondri|cristae|matrix|yeast|respiratory substrate',
'6.1.1 Cellular control': r'mutation|lac operon|operon|transcription factor|gene expression|homeobox|hox|apoptosis|post-?transcriptional|post-?translational|introns?|exons?|splic|regulatory gene|structural gene|repressor|body plan|frameshift|point mutation|substitution|cyclic AMP',
'6.1.2 Patterns of inheritance': r'genotype|phenotype|allele|dominant|recessive|codominan|heterozygous|homozygous|dihybrid|monohybrid|epistasis|sex-?linked|autosomal|linkage|chi-?squared|punnett|genetic cross|\bF1\b|\bF2\b|offspring|phenotypic ratio|genetic drift|bottleneck|founder effect|hardy-?weinberg|allele frequenc|speciation|allopatric|sympatric|artificial selection|selective breeding|gene pool|stabilising|directional|disruptive',
'6.1.3 Manipulating genomes': r'DNA sequencing|sanger|genome|PCR|polymerase chain|electrophoresis|DNA profil|genetic fingerprint|restriction enzyme|ligase|plasmid|recombinant|genetic engineering|genetically modified|GM\b|gene therapy|transgenic|vector|bioinformatics|sticky end|primer|marker gene|golden rice|somatic|germ line|CRISPR',
'6.2.1 Cloning and biotechnology': r'clone|cloning|cuttings|tissue culture|micropropagation|embryo twinning|somatic cell nuclear transfer|biotechnology|fermenter|batch culture|continuous culture|immobilised|industrial|bioreactor|penicillin|downstream|culture of microorganisms|aseptic|growth curve|lag phase|log phase|stationary phase|exponential|bioremediation|microorganisms in food|yoghurt|cheese|mycoprotein|quorn',
'6.3.1 Ecosystems': r'ecosystem|biomass|trophic|food chain|food web|productivity|energy transfer|efficiency of energy|decomposer|nitrogen cycle|nitrogen fixation|nitrif|denitrif|ammonification|carbon cycle|succession|pioneer|climax|abiotic|biotic|primary producer|consumer|detritivore|rhizobium|nitrosomonas|nitrobacter|deflected succession',
'6.3.2 Populations and sustainability': r'population size|carrying capacity|limiting factor|predator|prey|competition|interspecific|intraspecific|sustainab|conservation|preservation|coppic|rotational|fishing|quota|galapagos|masai mara|terai|snowdonia|peat|ecotourism|human activit|environmental impact',
}
CT = {k: re.compile(v, re.I) for k, v in T.items()}
GENERIC = {'1.1.1 Planning','1.1.2 Implementing','1.1.3 Analysis','1.1.4 Evaluation','1.2.1 Practical skills','1.2.2 Use of apparatus and techniques'}

def score(text):
    sc = {}
    for k, rx in CT.items():
        hits = rx.findall(text)
        if hits: sc[k] = len(hits)
    return sc

def parts(text):
    ps = re.split(r'\n(?=\((?:[a-h])\))', text)
    return [p for p in ps if p.strip()]

def tag(q):
    text = q['text']; ms = q.get('ms_text', '')
    tags = {}
    if q['marks'] <= 1 and len(parts(text)) <= 1:
        sc = score(text + '\n' + ms)
        bio = {k: v for k, v in sc.items() if k not in GENERIC}
        if bio:
            top = max(bio.values()); tags = {k: v for k, v in bio.items() if v >= max(1, top * 0.6)}
            tags = dict(sorted(tags.items(), key=lambda x: -x[1])[:2])
        return sorted(tags)
    total = {}
    for p in parts(text):
        sc = score(p)
        bio = {k: v for k, v in sc.items() if k not in GENERIC}
        if bio:
            top = max(bio.values())
            for k, v in bio.items():
                if v >= max(1, top * 0.7): total[k] = total.get(k, 0) + v
    msc = score(ms)
    for k, v in msc.items():
        if k not in GENERIC: total[k] = total.get(k, 0) + 0.3 * v
    if total:
        top = max(total.values())
        keep = [k for k, v in total.items() if v >= max(2, top * 0.3)] or [max(total, key=total.get)]
        keep = sorted(keep, key=lambda k: -total[k])[:4]
    else: keep = []
    g = score(text)
    pr = [k for k in GENERIC if g.get(k, 0) >= 2]
    pr = sorted(pr, key=lambda k: -g[k])[:1]
    return sorted(set(keep + pr))

if __name__ == '__main__':
    r = json.load(open(B + '/rendered.json'))
    from collections import Counter
    c = Counter(); none = 0
    for k, v in r.items():
        for q in v['questions']:
            q['tags'] = tag(q); c.update(q['tags'])
            if not q['tags']: none += 1
    json.dump(r, open(B + '/tagged.json', 'w'))
    for k, n in sorted(c.items()): print(f'{n:4} {k}')
    print('untagged', none)
