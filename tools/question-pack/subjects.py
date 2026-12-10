"""Per-subject settings. Choose with PACK_SUBJECT=biology|chemistry (default biology)."""
import os
SUBJECT = os.environ.get('PACK_SUBJECT', 'biology')
CONFIG = {
    'biology': dict(
        key_prefix='ocr-bio', subject='Biology', alevel='H420', as_='H020', preset='ocr-a-bio-h420', ntopics=31,
        overrides='biology-tag-overrides.txt', out='OCR-Biology-past-papers.qbpack',
        title='OCR A Level Biology A (H420 + AS H020): past papers June 2016 – June 2025'),
    'chemistry': dict(
        key_prefix='ocr-chem', subject='Chemistry', alevel='H432', as_='H032', preset='ocr-a-chem-h432', ntopics=45,
        overrides='chemistry-tag-overrides.txt', out='OCR-Chemistry-past-papers.qbpack',
        title='OCR A Level Chemistry A (H432/01, H432/03 + AS H032): past papers June 2016 – June 2025'),
}
C = CONFIG[SUBJECT]
GENERIC = {'1.1.1 Planning', '1.1.2 Implementing', '1.1.3 Analysis', '1.1.4 Evaluation', '1.2.1 Practical skills',
           '1.2.2 Use of apparatus and techniques'}

def expected_marks(code):
    """AS papers and A-level paper 3 are out of 70, A-level papers 1 and 2 out of 100."""
    return 70 if code.startswith(C['as_']) or code.endswith('/03') else 100

def paper_name(code):
    return ('AS' if code.startswith(C['as_']) else 'A-level') + ' Paper ' + code[-1]
