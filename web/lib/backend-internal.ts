import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";

export interface TeamDirectoryMember {
  team_id: string;
  user_id: string;
  full_name: string;
  phone: string;
  role: string;
}

export interface VolunteerProfile {
  id: string;
  full_name: string;
  phone: string;
  role: string;
}

export async function fetchTeamDirectory(
  actorUserId: string,
  teamIds: string[],
  includeVolunteers: boolean
): Promise<{
  members: TeamDirectoryMember[];
  volunteers: VolunteerProfile[];
}> {
  const apiUrl = getApiBaseUrl();
  if (!apiUrl) {
    return { members: [], volunteers: [] };
  }

  const token = await signInternalServiceToken(actorUserId);
  const res = await fetch(`${apiUrl}/internal/teams/directory`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Internal-Token": token,
    },
    body: JSON.stringify({
      team_ids: teamIds,
      include_volunteers: includeVolunteers,
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    return { members: [], volunteers: [] };
  }

  return res.json();
}

export async function fetchUserProfileForTeam(
  actorUserId: string,
  targetUserId: string
): Promise<VolunteerProfile | null> {
  const apiUrl = getApiBaseUrl();
  if (!apiUrl) {
    return null;
  }

  const token = await signInternalServiceToken(actorUserId);
  const res = await fetch(
    `${apiUrl}/internal/profiles/${encodeURIComponent(targetUserId)}`,
    {
      headers: { "X-Internal-Token": token },
      cache: "no-store",
    }
  );

  if (!res.ok) {
    return null;
  }
  const data = await res.json();
  return data.profile || null;
}

export async function fetchLatestPredictionRunAt(): Promise<string | null> {
  const apiUrl = getApiBaseUrl();
  if (!apiUrl) {
    return null;
  }

  try {
    const token = await signInternalServiceToken("system");
    const res = await fetch(`${apiUrl}/internal/runs/latest`, {
      headers: { "X-Internal-Token": token },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.latest_at || null;
  } catch {
    return null;
  }
}
