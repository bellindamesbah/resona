# STATUS

## Passing

```sh
cd backend && .venv/bin/python -m pytest tests/test_library.py -q
```

Synthetic first import: 3 works, 2 full texts, 1 metadata-only catalog record, 1 duplicate file. Phrase search opens page 2 for `cobalt lantern` and `amber compass`. Reimport does not add a work.

The home screen is the Resona workspace: Ask, Research runs, Paper library, Evidence, Manuscript, Experiments, Updates. No account. Local search creates a project without a model call or an external fetch. A first-visit tour explains those screens and can be reopened from Tour.

## Not implemented

- Version supersede, historical search, stale reviews, removal tombstones
- OCR, RIS, and DOI import
- OpenAlex, Crossref, and live discovery
- Multi-agent research roles, cited briefs, manuscript audit, and exports
- Experimental designer, research engineer, and statistician

## Next

Link a corrected PDF as a new version of the same work, then keep current versus historical search.
