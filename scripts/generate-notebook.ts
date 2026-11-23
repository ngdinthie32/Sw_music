import {spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {notebookPath, numbersPath, snapshotDigest} from './report-numbers';

const cells = [
  {type: 'markdown', source: `# Báo cáo phân tích SW Music

Kết quả được tính từ [snapshot SQL](../reports/numbers.json). Mỗi hàng ghi nguồn, cỡ mẫu, bộ lọc, thời điểm chạy và mã truy vấn. Chạy \`npm run reports:notebook\` từ thư mục gốc để cập nhật output.
`},
  {type: 'code', source: `import json
from pathlib import Path

paths = (Path("reports/numbers.json"), Path("../reports/numbers.json"))
snapshot = json.loads(next(path for path in paths if path.is_file()).read_text(encoding="utf-8"))
numbers = snapshot["numbers"]

def summary(key):
    entry = numbers[key]
    value = entry["value"]
    result = format(value, ".2f") if isinstance(value, float) else value
    print(f"{key} | {result if result is not None else entry['status']} | {entry['unit']}")
    print(f"  Source={entry['data_origin']} | N={entry['n']} | {entry['query_id']} | {entry['generated_at']}")
    print(f"  Filter={json.dumps(entry['filter'], ensure_ascii=False)}")

for key in ("catalog_coverage", "public_listens", "public_accounts", "beta_product_metrics"):
    summary(key)
`},
  {type: 'markdown', source: `## Kiểm chứng phương pháp trên dữ liệu mô phỏng

Biểu đồ dùng toàn bộ cohort có đủ cửa sổ quan sát. Bảng bên trên biểu đồ giữ cả các cohort bị cắt cửa sổ. W1 dùng lần nghe đầu quan sát được làm mốc và chờ đủ cửa sổ để đánh giá khả năng quay lại. Ước lượng này kiểm tra phép tính SQL.
`},
  {type: 'code', source: `import base64
import io
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import rcParams

rcParams["font.family"] = "sans-serif"
rcParams["font.sans-serif"] = ["DejaVu Sans"]

cohort_keys = sorted(key for key in numbers if key.startswith("synthetic_w1_") and key != "synthetic_w1_all")
for key in [*cohort_keys, "synthetic_w1_all"]:
    summary(key)

rows = [numbers[key] for key in cohort_keys if numbers[key]["value"] is not None]
if rows:
    labels = [r["filter"]["cohort_week"] for r in rows]
    values = [r["value"] for r in rows]
    ns = [r["n"] for r in rows]

    fig, ax = plt.subplots(figsize=(7, max(2.5, 0.45 * len(rows))), dpi=150)
    fig.patch.set_facecolor("#172339")
    ax.set_facecolor("#172339")

    bars = ax.barh(labels, values, color="#1fd7f2", edgecolor="#2e425b", height=0.55)
    ax.invert_yaxis()
    ax.set_xlim(0, max(values) * 1.35 if values else 100)
    ax.tick_params(colors="#e9f5f9", labelsize=10)
    for spine in ax.spines.values():
        spine.set_color("#2e425b")

    for bar, val, n in zip(bars, values, ns):
        ax.text(val + 1.2, bar.get_y() + bar.get_height() / 2, f"{val:.2f}% · N={n}",
                va="center", color="#e9f5f9", fontsize=9, fontweight="bold")

    ax.set_title("W1 theo cohort mô phỏng (Synthetic W1 Retention)", color="#e9f5f9", fontsize=12, pad=12)
    plt.tight_layout()

    buf = io.BytesIO()
    plt.savefig(buf, format="png", dpi=150, facecolor=fig.get_facecolor(), bbox_inches="tight", metadata={"CreationDate": None})
    plt.close(fig)
    buf.seek(0)
    png_base64 = base64.b64encode(buf.read()).decode("ascii")

    if "display_png" in globals():
        display_png(png_base64)
    else:
        from IPython.display import Image, display
        display(Image(data=base64.b64decode(png_base64), format="png"))
else:
    print("Chưa đủ dữ liệu để vẽ W1.")
`},
  {type: 'code', source: `for key in ("synthetic_playback_facts", "synthetic_ttfa_p50", "synthetic_ttfa_p95"):
    summary(key)
`},
  {type: 'code', source: `effect_keys = sorted(key for key in numbers if key.startswith(("synthetic_effect_", "synthetic_simulation_")))
if effect_keys:
    for key in effect_keys:
        summary(key)
else:
    print("Chưa có kiểm chứng hiệu ứng phù hợp với manifest trong snapshot.")
`},
  {type: 'markdown', source: `## Điều kiện công bố kết quả

Xem [báo cáo](../docs/EXECUTIVE_INSIGHTS_REPORT.md) để biết câu hỏi đang chờ dữ liệu beta, mẫu công khai đủ lớn và kiểm chứng ngoài thời gian.
`}
] as const;

// Execute the same Python shown in each notebook cell. The runner records streams
// and SVG output without requiring a notebook server or a database connection.
const pythonRunner = String.raw`
import contextlib
import io
import json
import sys

namespace = {}
result = []
for index, source in enumerate(json.load(sys.stdin), 1):
    outputs = []
    stdout = io.StringIO()
    def display_svg(svg):
        outputs.append({"output_type": "display_data", "data": {"image/svg+xml": svg}, "metadata": {}})
    def display_png(png_base64):
        outputs.append({"output_type": "display_data", "data": {"image/png": png_base64}, "metadata": {}})
    namespace["display_svg"] = display_svg
    namespace["display_png"] = display_png
    with contextlib.redirect_stdout(stdout):
        exec(compile(source, f"<cell {index}>", "exec"), namespace)
    if stdout.getvalue():
        outputs.insert(0, {"output_type": "stream", "name": "stdout", "text": stdout.getvalue()})
    result.append(outputs)
print(json.dumps(result))
`;

export function createNotebook(snapshotBytes: string): string {
  const result = spawnSync(process.env.REPORT_PYTHON ?? 'python', ['-c', pythonRunner], {
    input: JSON.stringify(cells.filter((cell) => cell.type === 'code').map((cell) => cell.source)),
    encoding: 'utf8',
    env: {...process.env, PYTHONIOENCODING: 'utf-8'}
  });
  if (result.error || result.status !== 0) {
    throw new Error(`Notebook execution failed: ${result.error?.message ?? result.stderr.trim()}`);
  }
  const outputs: unknown[][] = JSON.parse(result.stdout);
  let executionCount = 0;
  const notebook = {
    cells: cells.map((cell, index) => {
      const common = {cell_type: cell.type, id: `swmusic-${index + 1}`, metadata: {}, source: cell.source};
      if (cell.type === 'markdown') return common;
      const output = outputs[executionCount];
      if (!output?.length) throw new Error(`Notebook code cell ${index + 1} has no output`);
      return {...common, execution_count: ++executionCount, outputs: output};
    }),
    metadata: {
      kernelspec: {display_name: 'Python 3', language: 'python', name: 'python3'},
      language_info: {name: 'python'},
      swmusic: {snapshot_sha256: snapshotDigest(snapshotBytes)}
    },
    nbformat: 4,
    nbformat_minor: 5
  };
  return `${JSON.stringify(notebook, null, 2)}\n`;
}

if (import.meta.main) {
  writeFileSync(notebookPath, createNotebook(readFileSync(numbersPath, 'utf8')));
  console.log(`Executed Python cells and saved ${notebookPath}.`);
}
