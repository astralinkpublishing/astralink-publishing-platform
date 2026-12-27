# Restored homepage portfolio

Source: Archived main src/App.tsx (Recent Releases) and src/data/publishingData.ts (PUBLISHED_AUTHORS). The original nine homepage entries and seven testimonial records are retained in the editorial manifest. Six covers and seven author photos are also present in the public Astralink-Bookstore source at the pinned revision. The other three covers were recovered from the original Archived asset directory; their optimized copies are now included.

Run:
```sh
python -m pip install Pillow
python scripts/optimize-home-portfolio.py --source-dir /path/to/Archived/public/assets/aistudio
```
Omit --source-dir to retrieve the six publicly available covers and seven photos from the pinned public source. The script emits 320/640px WebP cover variants and small author photos; originals are not changed or added to this repository. Generated assets and availability manifest should be committed together. Public UI uses only local optimized assets; no raw source downloads from visitors. All three archived-only covers have now been generated from Archived in an isolated processing branch, transferred by verified blob hashes, and committed as WebP derivatives. All nine books and seven author photos are present. Existing public catalogue remains the source of live records; editorial fallback is not stock or sales data. The legacy testimonials are reproduced as stored, not newly verified or fabricated; confirm attribution/permission before public release.
