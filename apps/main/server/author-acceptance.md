# Author acceptance and signed copies

The author site uses the existing first-party electronic acceptance process. It does not implement Aadhaar eSign or a certificate-based digital signature.

- Keep ASTRALINK_AUTHOR_ACCEPTANCE unset until release approval. Existing signed downloads work independently with ASTRALINK_AUTHOR_INTAKE and ASTRALINK_AUTHOR_FILES enabled and private bucket access.
- After publisher approval, a verified, invitation-linked account may accept the approved revision using its name and explicit consent. For the publisher-first flow this archives a PDF immediately. For author-first agreements, the existing staff service must countersign. The author host does not expose publisher actions.
- To enable acceptance after approval, set ASTRALINK_AUTHOR_ACCEPTANCE=true alongside the intake and file flags. Without configured fonts the built-in renderer supports limited Latin text and rejects unsupported characters.
- For Hindi, configure both ASTRALINK_PDF_LATIN_FONT and ASTRALINK_PDF_DEVANAGARI_FONT as local TTF or OTF paths. Supply fc-query, Playwright and its sandbox-capable Chromium runtime. Validate inside the deployment image before enabling. The local synthetic Hindi check used a separate test Chromium binary. No browser or fonts are bundled in this change.
- In Agreements, Download signed PDF checks the verified execution and retrieves the archived generation. Test rejection of stale revisions, missing consent, wrong accounts and altered bytes before rollout.
