import type {
  ProfileStatusResponse,
  ProfileSummary,
} from "../api/types";
import type { Navigate } from "../navigation";
import { ProfileActions } from "./ProfileActions";
import { ProfileRuntimeBadge } from "./ProfileRuntimeBadge";

interface Props {
  profile: ProfileSummary;
  runtime?: ProfileStatusResponse;
  onChanged: () => void | Promise<void>;
  navigate: Navigate;
}

export function ProfileTableRow({
  profile,
  runtime,
  onChanged,
  navigate,
}: Props) {
  const status = runtime?.status ?? profile.status;
  return (
    <tr className="ptable__row">
      <td className="ptable__cell ptable__cell--name">
        <button
          className="link"
          onClick={() =>
            navigate({ name: "profile", profileId: profile.id })
          }
        >
          {profile.name}
        </button>
        {profile.remark && (
          <span className="ptable__remark">{profile.remark}</span>
        )}
      </td>
      <td className="ptable__cell">
        <ProfileRuntimeBadge
          status={status}
          pid={runtime?.pid}
          lastError={runtime?.lastError}
        />
      </td>
      <td className="ptable__cell ptable__cell--proxy">
        {profile.proxyLabel ? (
          <span className="proxy-tag kv__mono">{profile.proxyLabel}</span>
        ) : (
          <span className="muted">—</span>
        )}
      </td>
      <td className="ptable__cell">
        {profile.tags.length > 0 ? (
          <span className="profile-list__tags">
            {profile.tags.map((tag) => (
              <span key={tag} className="tag">
                {tag}
              </span>
            ))}
          </span>
        ) : (
          <span className="muted">—</span>
        )}
      </td>
      <td className="ptable__cell muted">
        {formatTime(profile.lastLaunchedAt)}
      </td>
      <td className="ptable__cell ptable__cell--actions">
        <ProfileActions
          profile={profile}
          status={status}
          onChanged={onChanged}
          navigate={navigate}
        />
      </td>
    </tr>
  );
}

function formatTime(iso: string | null): string {
  if (!iso) return "从未";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}
