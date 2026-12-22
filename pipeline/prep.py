# Usage: python -I prep.py <section folder> <donor metadata xlsx>  -> gene_list.txt, window-1mm-centre.csv, README.md
import sys, os, csv, collections, openpyxl
d, meta = sys.argv[1], sys.argv[2]
name = os.path.basename(d.rstrip("/\\")); donor, section = name.split("-")[3], name.split("-")[4]
src = os.path.join(d, "cellpose-detected_transcripts.csv"); size = os.path.getsize(src)
rows = list(openpyxl.load_workbook(meta, read_only=True, data_only=True).worksheets[0].iter_rows(values_only=True))
m = dict(zip(rows[0], next(r for r in rows[1:] if r[0] == donor)))
c = collections.Counter(); xs = []; ys = []; n = 0; inc = 0
with open(src, newline="") as f:
    r = csv.reader(f); h = next(r); gi, xi, yi, ci = h.index("gene"), h.index("global_x"), h.index("global_y"), h.index("cell_id")
    for row in r:
        n += 1; c[row[gi]] += 1; inc += row[ci] != "-1"
        if n % 20 == 0: xs.append(float(row[xi])); ys.append(float(row[yi]))
real = sorted(g for g in c if not g.startswith("Blank"))
open(os.path.join(d, "gene_list.txt"), "w").write("gene\tcount\n" + "\n".join(f"{g}\t{c[g]}" for g in real) + "\n")
sx, sy = sorted(xs), sorted(ys); cx, cy = sx[len(sx)//2], sy[len(sy)//2]; w = 0
with open(src, newline="") as f, open(os.path.join(d, "window-1mm-centre.csv"), "w", newline="") as o:
    r = csv.reader(f); wr = csv.writer(o); wr.writerow(next(r))
    for row in r:
        x, y = float(row[xi]), float(row[yi])
        if cx-500 <= x < cx+500 and cy-500 <= y < cy+500: wr.writerow(row); w += 1
caa = m["Overall CAA Score"]; role = "CONTROL (no CAA)" if caa == "Not identified" else f"CAA CASE ({caa} CAA)"
readme = f"""# SEA-AD MERFISH section: middle temporal gyrus, donor {donor}, section {section}: {role}

Downloaded 2026-12-21 from the Allen Institute SEA-AD open data on AWS
(`sea-ad-spatial-transcriptomics/middle-temporal-gyrus/{donor}/{section}/cellpose-detected_transcripts.csv`).
Free under the Allen Institute terms of use; cite SEA-AD (Gabitto et al., Nature Neuroscience 2024). Size checked against the server: {size:,} bytes.

## The donor (from `Data\\sea-ad-reference\\sea-ad_cohort_donor_metadata_072524.xlsx`)
{donor}: {m['Sex']}, {m['Age at Death']}, APOE {m['APOE Genotype']}, {m['Cognitive Status']}.
**Overall CAA Score: {caa}.** Alzheimer's change: {m['Overall AD neuropathological Change']} ({m['Thal']}, {m['Braak']}, CERAD {m['CERAD score']}).
Arteriolosclerosis {m['Arteriolosclerosis']}, atherosclerosis {m['Atherosclerosis']}, LATE {m['LATE']}.
The CAA score rates the whole brain, not this exact slice.

## The data
- {n:,} RNA molecules, about {(sx[-1]-sx[0])/1000:.1f} x {(sy[-1]-sy[0])/1000:.1f} mm; {inc/n:.0%} assigned to a cell.
- Columns: `global_x`, `global_y` (micrometres), `gene`, `cell_id` (-1 = not in a cell). Ignore `x`, `y`, `fov`.
- {len(real)} genes + {len(c)-len(real)} "Blank-" control codes. Same 140-gene panel as every SEA-AD middle temporal gyrus section. Weak on vessel markers: only EBF1, ITGA8, NOSTRIN, ID3, LAMA4, DCN, PRRX1 hint at vessels.

## Files
| File | What |
|---|---|
| `cellpose-detected_transcripts.csv` | the full section |
| `window-1mm-centre.csv` | 1 x 1 mm square from the centre, {w:,} molecules. Use this first. (The centre may be grey or white matter.) |
| `gene_list.txt` | genes and molecule counts |

## Running Laminar
Example, from the project root (LAMINAR_LAUNCHER = your command that runs the Laminar CLI; see the repository README):
```
%LAMINAR_LAUNCHER% "data\\{name}\\window-1mm-centre.csv" --out "results\\1mm-tests\\{name}-window-1mm" --offsets 8
```
Whole sections do not fit in 32 GB of RAM on the processor; the study cut 500 um tiles instead (pipeline\\tiles2.py).
"""
open(os.path.join(d, "README.md"), "w", encoding="utf-8").write(readme)
print(f"{name}: {role}, {n:,} molecules, window {w:,}")
