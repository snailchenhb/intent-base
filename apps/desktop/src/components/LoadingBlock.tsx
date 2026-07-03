interface Props {
  label?: string;
}

export function LoadingBlock({ label = "加载中…" }: Props) {
  return (
    <div className="loading-block">
      <span className="loading-block__spinner" aria-hidden />
      <span className="muted">{label}</span>
    </div>
  );
}
