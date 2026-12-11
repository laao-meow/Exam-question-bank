# Building a question pack from past papers

These scripts turn a folder of OCR past papers + mark schemes (PDFs) into a `.qbpack` file
that the app imports with **Subjects → Import question pack**. Nothing here is copyrighted
content; the PDFs and the built pack are never committed.

```
pip install pymupdf pillow numpy
export PACK_WORK=/some/scratch/dir          # put PDFs in $PACK_WORK/papers/{past_papers,mark_schemes}/ (real dir, not a symlink)
export PACK_SUBJECT=chemistry               # biology (default), chemistry or maths (see below); settings in subjects.py
python3 pair.py              # split every paper + mark scheme, check counts and 70/100 totals -> analysis.json
python3 render.py            # crop questions / mark schemes / inserts to WebP -> out/, rendered.json
python3 tag.py               # keyword first-pass topic tags -> tagged.json
python3 show.py 'H420/01' 120  # review tags compactly
python3 apply_overrides.py   # apply hand-checked tags (<subject>-tag-overrides.txt) -> final.json
python3 build_pack.py        # -> pack/OCR-<Subject>-past-papers.qbpack
```

Session (June/Nov + year) and QP/MS come from the file name (Physics & Maths Tutor style, e.g. "June 2024 QP (1).pdf");
the paper code (e.g. H432/03) is read from the PDF itself. Chemistry tags are limited to the modules each paper can
test (`ALLOWED` in `tag.py`). A new subject needs an entry in `subjects.py`, topic keywords in `tag.py` and an overrides file.

## Edexcel Maths (9MA0 / 8MA0)

Different pipeline (Edexcel layout, some scanned papers need OCR): `apt install tesseract-ocr` as well.

```
export PACK_WORK=/some/scratch/dir PACK_SUBJECT=maths
python3 maths_prep.py <unzipped folder>   # copy + rename to "<Session> <QP|MS> <code>.pdf" in $PACK_WORK/papers/
python3 maths_render.py                   # split (edexcel.py), OCR where needed (cached), crop -> out/, rendered.json
python3 maths_tags.py                     # hand tags in maths-tag-overrides.txt -> final.json (lists any untagged)
python3 build_pack.py                     # -> pack/Edexcel-Maths-past-papers.qbpack
```

Tags use short codes (`maths_tags.py`): each code adds Pure/Statistics/Mechanics, its big topic and its small topic, e.g. `P7.impl` -> "Pure" +
"P7 Differentiation" + "P7 Implicit differentiation". The names match the `edexcel-maths-9ma0-detailed` preset.
