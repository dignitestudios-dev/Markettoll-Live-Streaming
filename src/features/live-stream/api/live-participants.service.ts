import axiosInstance from "@/lib/axios";

export interface ParticipantUser {
  _id: string;
  name?: string;
  profileImage?: string;
}

export interface ParticipantItem {
  _id: string;
  user?: ParticipantUser;
  role: string;
  status: string;
}

export interface LiveParticipantsResponse {
  host?: ParticipantItem;
  coHosts?: ParticipantItem[];
  viewers?: ParticipantItem[];
  participants?: ParticipantItem[];
  totalParticipants?: number;
  activeParticipants?: number;
  coHostCount?: number;
  viewerCount?: number;
}

const isJoinedParticipant = (item?: ParticipantItem): boolean =>
  String(item?.status || "").toUpperCase() === "JOINED";

export async function fetchLiveParticipants(liveId: string): Promise<LiveParticipantsResponse> {
  const response = await axiosInstance.get(`/lives/${liveId}/participants`);
  const data: LiveParticipantsResponse = response.data?.data || {};

  return {
    ...data,
    coHosts: Array.isArray(data.coHosts)
      ? data.coHosts.filter(isJoinedParticipant)
      : data.coHosts,
    viewers: Array.isArray(data.viewers)
      ? data.viewers.filter(isJoinedParticipant)
      : data.viewers,
    participants: Array.isArray(data.participants)
      ? data.participants.filter(isJoinedParticipant)
      : data.participants,
  };
}
