# Building a question pack from past papers

These scripts turn a folder of OCR past papers + mark schemes (PDFs) into a `.qbpack` file
that the app imports with **Subjects → Import question pack**. Nothing here is copyrighted
content; the PDFs and the built pack are never committed.

```
pip install pymupdf pillow numpy
export PACK_WORK=/some/scratch/dir          # put PDFs in $PACK_WORK/papers/{past_papers,mark_schemes}/
python3 pair.py              # split every paper + mark scheme, check counts and 70/100 totals -> analysis.json
python3 render.py            # crop questions / mark schemes / inserts to WebP -> out/, rendered.json
python3 tag.py               # keyword first-pass topic tags -> tagged.json
python3 show.py 'H420/01' 120  # review tags compactly
python3 apply_overrides.py   # apply hand-checked tags (biology-tag-overrides.txt) -> final.json
python3 build_pack.py        # -> pack/OCR-Biology-past-papers.qbpack
```

File names follow the Physics & Maths Tutor convention ("June 2024 QP (1).pdf" = H420/02, "(2)" = H420/03,
"... Paper 1 OCR (A) Biology AS-level.pdf" = H020/01). Other subjects need their own topic keywords in `tag.py`.
