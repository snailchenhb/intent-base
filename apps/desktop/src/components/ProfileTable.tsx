import type { ReactNode } from "react";
import type {
  ProfileStatusResponse,
  ProfileSummary,
} from "../api/types";
import type { Navigate } from "../navigation";
import { EmptyState } from "./EmptyState";
import { LoadingBlock } from "./LoadingBlock";
import { ProfileTableRow } from "./ProfileTableRow";

interface Props {
  loading: boolean;
  profiles: ProfileSummary[];
  runtime: Record<string, ProfileStatusResponse>;
  onChanged: () => void | Promise<void>;
  navigate: Navigate;
  emptyAction?: ReactNode;
}

export function ProfileTable({
  loading,
  profiles,
  runtime,
  onChanged,
  navigate,
  emptyAction,
}: Props) {
  if (loading) {
    return <LoadingBlock label="加载 Profiles…" />;
  }
  if (profiles.length === 0) {
    return (
      <EmptyState
        title="暂无 Profile"
        hint="点击「新建 Profile」创建第一个浏览器环境。"
        action={emptyAction}
      />
    );
  }
  return (
    <div className="ptable-wrap">
      <table className="ptable">
        <thead>
          <tr>
            <th>名称</th>
            <th>状态</th>
            <th>代理</th>
            <th>标签</th>
            <th>最近启动</th>
            <th className="ptable__cell--actions">操作</th>
          </tr>
        </thead>
        <tbody>
          {profiles.map((p) => (
            <ProfileTableRow
              key={p.id}
              profile={p}
              runtime={runtime[p.id]}
              onChanged={onChanged}
              navigate={navigate}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
