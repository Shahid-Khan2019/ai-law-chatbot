from pypdf import PdfReader
import re

r = PdfReader("data/THE PAKISTAN PENAL CODE.pdf")
hits = []
for i, p in enumerate(r.pages, start=1):
    t = p.extract_text() or ""
    if re.search(r"qatl", t, re.I):
        hits.append(i)
print("Pages containing 'qatl':", hits[:30])

# show raw text of the first hit, or page 100 if none
page = hits[0] if hits else 100
print(f"\n--- raw text of page {page} (first 1200 chars) ---")
print(repr((r.pages[page-1].extract_text() or "")[:1200]))