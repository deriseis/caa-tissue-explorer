# Review record

These are the reviews the study went through, kept as the audit trail. Each review was answered by fixing every
critical, high and medium issue, then reviewed again, before results were trusted.

| Review | Scope |
|---|---|
| 1-3 | Tile picking (`tiles.py`, then `tiles2.py`) and the Laminar runner (`run-tiles.ps1`) |
| 4-7 | The vessel-niche analysis (`vessel_niche.py`, `labels.py`), its statistics and calibration, before any real tile result existed |
| 8-10 | The interactive explorer (website) as it stood then; the published build is in `site/` |
| 11 | The primary result: separate recomputation of the primary and all 210 unadjusted p values (not the four Freedman-Lane p values), power, positive controls, wording of `docs\FINDINGS.md` section 8 |

**Who reviewed.** The study was developed with AI assistance under the author's direction. The reviews were written
by an AI model (Claude Fable 5.2, Anthropic) acting as a separate senior reviewer, working from the files and
its own code; the fixes were made by another Claude model (Opus 5.5, named "Opus" in review 1). The author directed
the work and decided what was run and published.

**Reading notes.**

- Paths in the reviews refer to the original project layout: `notes\` there is `docs\` here (`notes\FINDINGS.md`
  = `docs\FINDINGS.md`, `notes\reviews\` = `docs\reviews\`, `notes\analysis-plan.sha256` =
  `docs\analysis-plan.sha256`). `viewer\` is the explorer's source folder, not included here; its built pages are in `site\`.
- The evidence folders named in reviews 8-10 (`...-review-8-shots\`, `...-review-9-evidence\`,
  `...-review-10-evidence\`; about 75 MB, mostly screenshots of the explorer) are not included. The scripts and
  outputs of review 11 are in `analysis\vessel-niche\review-11\`.
- Wording: early reviews say "pre-register". No entry was made in a public registry, so after review 8 the study
  calls its primary test **pre-specified**: written down, dated and fingerprinted (`docs\analysis-plan.sha256`)
  before any real tile result existed. The reviews keep their original wording, and so do the run's own outputs
  (`analysis\vessel-niche\results\primary.txt` and the run log label the primary "pre-registered"; they are left
  exactly as the run wrote them, except that the machine path in two lines, `run-2026-12-22.log` line 138 and
  `test/test-summary.txt` line 1, was replaced by `<project root>`). The code in this repository prints
  "pre-specified". The plan was written down, dated and reviewed before the Laminar run on the 69 squares began,
  and was not registered with an outside registry (see the dated note in the main README).
- Personal names and machine details (local paths, process numbers, other local programs) were removed for the
  public copy; nothing else in the reviews was changed.
