import type { ReportDiff } from "../api/types";

interface Props {
  diff: ReportDiff | null;
}

function render(value: unknown): string {
  if (value === undefined || value === null) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function ReportDiffSummary({ diff }: Props) {
  if (!diff) {
    return <p className="muted">本次运行未与基线对比。</p>;
  }
  if (!diff.changed) {
    return (
      <p className="diff-summary__none">与基线一致，无字段变化。</p>
    );
  }
  return (
    <div className="diff-summary">
      <p className="diff-summary__count">
        {diff.changes.length} 个字段发生变化
      </p>
      <table className="ptable">
        <thead>
          <tr>
            <th>字段</th>
            <th>基线</th>
            <th>当前</th>
          </tr>
        </thead>
        <tbody>
          {diff.changes.map((c) => (
            <tr key={c.path}>
              <td className="kv__mono">{c.path}</td>
              <td className="kv__mono">{render(c.before)}</td>
              <td className="kv__mono diff-summary__after">
                {render(c.after)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
