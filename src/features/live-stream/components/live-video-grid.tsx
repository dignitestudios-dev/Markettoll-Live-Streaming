"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, VideoOff, Loader2, Radio } from "lucide-react";
import {
  IoMicOutline,
  IoMicOffOutline,
  IoVideocamOutline,
  IoVideocamOffOutline,
} from "react-icons/io5";
import {
  useHMSActions,
  useHMSStore,
  selectIsConnectedToRoom,
  selectLocalPeer,
  selectPeers,
  selectTracksMap,
  selectVideoTrackByPeerID,
  selectAudioTrackByPeerID,
  selectAuxiliaryTracksByPeerID,
  useVideo,
  HMSPeer,
} from "@100mslive/react-sdk";
import { CohostParticipant } from "./cohost-modal";
import { liveSocketService } from "../services/live-socket.service";

export interface ParticipantProfileInfo {
  name?: string;
  avatar?: string;
}

interface LiveVideoGridProps {
  liveId?: string;
  isHost?: boolean;
  isCohost?: boolean;
  hostUserId?: string;
  currentUserId?: string;
  currentUserName?: string;
  currentUserAvatar?: string;
  participantProfiles?: Record<string, ParticipantProfileInfo>;
  isMicOn: boolean;
  isCameraOn: boolean;
  isMirrored?: boolean;
  cohosts?: CohostParticipant[];
  onToggleMic: () => void;
  onToggleCamera?: () => void;
  onCameraError?: (error: unknown) => void;
  isLiveEnded?: boolean;
  posterImage?: string;
  thumbnailUrl?: string;
}

interface MappedCohostTile {
  participantKey: string;
  peerId: string;
  customerUserId?: string;
  username: string;
  avatar?: string;
  fallbackTrackId?: string;
  isLocal: boolean;
  isMutedFromSocket?: boolean;
}

const GENERIC_PEER_NAMES = new Set([
  "viewer",
  "co-host",
  "cohost",
  "co_host",
  "host",
  "broadcaster",
  "user",
  "guest",
]);

function isCohostRoleName(role?: string): boolean {
  const r = (role || "").trim().toLowerCase();
  return r === "cohost" || r === "co-host" || r === "co_host";
}

function isViewerRoleName(role?: string): boolean {
  const r = (role || "").trim().toLowerCase();
  return r === "viewer" || r === "audience" || r === "listener";
}

function isHostRoleName(role?: string): boolean {
  const r = (role || "").trim().toLowerCase();
  if (!r || isCohostRoleName(r) || isViewerRoleName(r)) return false;
  return (
    r === "host" ||
    r === "broadcaster" ||
    r.includes("host") ||
    r.includes("broadcaster")
  );
}

function isMeaningfulDisplayName(name?: string): name is string {
  if (!name) return false;
  const trimmed = name.trim();
  if (!trimmed) return false;
  return !GENERIC_PEER_NAMES.has(trimmed.toLowerCase());
}

/**
 * Isolated 100ms Video Element — binds strictly one trackId to its own <video> DOM ref
 */
function HMSVideoElement({
  trackId,
  className,
}: {
  trackId: string;
  className?: string;
}) {
  const { videoRef } = useVideo({ trackId });
  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted
      className={className}
    />
  );
}

/**
 * Isolated Co-Host Tile — subscribes to its own peerId's video & audio tracks in 100ms store
 */
function CohostVideoTile({
  tile,
  liveId,
  isCohost,
  localPeerId,
  isMicOn,
  isCameraOn,
  onToggleMic,
  onToggleCamera,
}: {
  tile: MappedCohostTile;
  liveId?: string;
  isCohost: boolean;
  localPeerId?: string;
  isMicOn: boolean;
  isCameraOn: boolean;
  onToggleMic: () => void;
  onToggleCamera?: () => void;
}) {
  const [avatarFailed, setAvatarFailed] = useState(false);

  // Subscribe strictly to THIS peer's video & audio tracks by peerId
  const peerVideoTrack = useHMSStore(selectVideoTrackByPeerID(tile.peerId));
  const peerAuxiliaryTracks = useHMSStore(selectAuxiliaryTracksByPeerID(tile.peerId));
  const peerAudioTrack = useHMSStore(selectAudioTrackByPeerID(tile.peerId));

  const fallbackAuxVideoTrack = useMemo(
    () =>
      (peerAuxiliaryTracks || []).find(
        (t) => t && t.type === "video" && t.source === "regular"
      ),
    [peerAuxiliaryTracks]
  );
  const effectiveVideoTrack = peerVideoTrack || fallbackAuxVideoTrack;

  useEffect(() => {
    setAvatarFailed(false);
  }, [tile.avatar]);

  const isLocalCard = Boolean(
    isCohost && (tile.isLocal || (localPeerId && tile.peerId === localPeerId))
  );

  const resolvedTrackId = effectiveVideoTrack?.id || tile.fallbackTrackId;
  const showVideo = Boolean(
    resolvedTrackId &&
      (isLocalCard
        ? isCameraOn && effectiveVideoTrack?.enabled !== false
        : Boolean(effectiveVideoTrack && effectiveVideoTrack.enabled !== false))
  );

  const isRemoteMuted =
    typeof tile.isMutedFromSocket === "boolean"
      ? tile.isMutedFromSocket
      : peerAudioTrack
      ? !peerAudioTrack.enabled
      : false;

  const initialLetter = (tile.username || "G").trim().charAt(0).toUpperCase() || "G";

  return (
    <div className="relative w-20 h-28 sm:w-28 sm:h-36 rounded-2xl overflow-hidden border border-cyan-400/50 shadow-2xl group/card bg-black/70 backdrop-blur-md flex flex-col justify-between">
      {/* Background Video or Participant Avatar */}
      <div className="absolute inset-0 w-full h-full">
        {showVideo && resolvedTrackId ? (
          <HMSVideoElement
            key={`${tile.peerId}-${resolvedTrackId}`}
            trackId={resolvedTrackId}
            className={`w-full h-full object-cover ${isLocalCard ? "-scale-x-100" : ""}`}
          />
        ) : (
          <div className="w-full h-full relative bg-gradient-to-b from-[#1A2438] to-[#0E1422] flex items-center justify-center">
            {tile.avatar && !avatarFailed ? (
              <img
                src={tile.avatar}
                alt={tile.username}
                onError={() => setAvatarFailed(true)}
                className="w-full h-full object-cover group-hover/card:scale-105 transition-transform"
              />
            ) : (
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center text-white font-bold text-sm sm:text-base shadow-inner">
                {initialLetter}
              </div>
            )}
            {!showVideo && (
              <div className="absolute inset-0 bg-black/55 backdrop-blur-xs flex items-center justify-center">
                <IoVideocamOffOutline className="w-5 h-5 text-white/80" />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Top Controls: Interactive Mic/Camera for Local Co-Host, Muted badge for Remote */}
      <div className="relative z-10 p-1.5 flex items-center justify-between w-full">
        {isLocalCard ? (
          <div className="flex items-center gap-1 w-full justify-end">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onToggleCamera) onToggleCamera();
              }}
              className={`p-1 sm:p-1.5 rounded-full backdrop-blur-md transition-colors cursor-pointer text-white shadow-md ${
                isCameraOn ? "bg-black/60 hover:bg-black/80" : "bg-red-500 hover:bg-red-600"
              }`}
              title={isCameraOn ? "Turn Off Camera" : "Turn On Camera"}
            >
              {isCameraOn ? (
                <IoVideocamOutline className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              ) : (
                <IoVideocamOffOutline className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-white" />
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleMic();
              }}
              className={`p-1 sm:p-1.5 rounded-full backdrop-blur-md transition-colors cursor-pointer text-white shadow-md ${
                isMicOn ? "bg-black/60 hover:bg-black/80" : "bg-red-500 hover:bg-red-600"
              }`}
              title={isMicOn ? "Mute Microphone" : "Unmute Microphone"}
            >
              {isMicOn ? (
                <IoMicOutline className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              ) : (
                <IoMicOffOutline className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-white" />
              )}
            </button>
          </div>
        ) : (
          isRemoteMuted && (
            <div className="ml-auto p-1 rounded-full bg-red-500/90 text-white shadow">
              <IoMicOffOutline className="w-3 h-3" />
            </div>
          )
        )}
      </div>

      {/* Bottom User Label */}
      <div className="relative z-10 bg-black/75 backdrop-blur-xs py-0.5 px-1 text-center mt-auto">
        <span className="text-[10px] font-semibold text-white truncate block">
          {tile.username}
        </span>
      </div>
    </div>
  );
}

export default function LiveVideoGrid({
  liveId,
  isHost = true,
  isCohost = false,
  hostUserId,
  currentUserId,
  currentUserName,
  currentUserAvatar,
  participantProfiles = {},
  isMicOn,
  isCameraOn,
  isMirrored = true,
  cohosts = [],
  onToggleMic,
  onToggleCamera,
  onCameraError,
  isLiveEnded = false,
  posterImage,
  thumbnailUrl,
}: LiveVideoGridProps) {
  const hostVideoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const [streamActive, setStreamActive] = useState(false);
  const [posterLoadFailed, setPosterLoadFailed] = useState(false);

  const resolvedPosterImage = (posterImage || thumbnailUrl || "").trim();

  useEffect(() => {
    setPosterLoadFailed(false);
  }, [resolvedPosterImage]);

  // 100ms SDK Hooks
  const hmsActions = useHMSActions();
  const isConnected = useHMSStore(selectIsConnectedToRoom);
  const localPeer = useHMSStore(selectLocalPeer);
  const hmsPeers = useHMSStore(selectPeers) || [];
  const tracksMap = useHMSStore(selectTracksMap) || {};

  // Choose the most recent, actively-publishing peer among duplicate/reconnecting peer sessions for the same user
  const pickBestActivePeer = (candidates: HMSPeer[]): HMSPeer | undefined => {
    if (candidates.length === 0) return undefined;
    if (candidates.length === 1) return candidates[0];

    const localMatch = candidates.find((p) => p.isLocal);
    if (localMatch) return localMatch;

    // Iterate from latest joined peer backwards to prefer fresh reconnected peer over stale ghost peers
    for (let i = candidates.length - 1; i >= 0; i--) {
      const peer = candidates[i];
      const track = peer.videoTrack ? (tracksMap as any)[peer.videoTrack] : undefined;
      if (track && track.enabled !== false) {
        return peer;
      }
    }

    for (let i = candidates.length - 1; i >= 0; i--) {
      if (candidates[i].videoTrack) {
        return candidates[i];
      }
    }

    return candidates[candidates.length - 1];
  };

  // Identify Host Peer strictly (never matching co-host roles because "co-host".includes("host") was previously true)
  const hostPeer = useMemo(() => {
    if (isHost) return localPeer;

    const remotePeers = hmsPeers.filter((p: HMSPeer) => !p.isLocal);
    if (remotePeers.length === 0) return undefined;

    if (hostUserId) {
      const byHostUserId = remotePeers.filter(
        (p) =>
          (p.customerUserId && String(p.customerUserId) === String(hostUserId)) ||
          String(p.id) === String(hostUserId)
      );
      if (byHostUserId.length > 0) {
        return pickBestActivePeer(byHostUserId);
      }
    }

    const byHostRole = remotePeers.filter((p) => isHostRoleName(p.roleName));
    if (byHostRole.length > 0) {
      return pickBestActivePeer(byHostRole);
    }

    const byNonCohostPublisher = remotePeers.filter(
      (p) => !isCohostRoleName(p.roleName) && !isViewerRoleName(p.roleName) && Boolean(p.videoTrack)
    );
    if (byNonCohostPublisher.length > 0) {
      return pickBestActivePeer(byNonCohostPublisher);
    }

    const byNonCohostNonViewer = remotePeers.filter(
      (p) => !isCohostRoleName(p.roleName) && !isViewerRoleName(p.roleName)
    );
    return pickBestActivePeer(byNonCohostNonViewer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, localPeer, hmsPeers, hostUserId, tracksMap]);

  // Retrieve local peer's HMS video track (for host/cohost)
  const localPeerVideoTrack = useHMSStore(selectVideoTrackByPeerID(localPeer?.id));
  // Retrieve host's HMS video track (for viewers/cohosts watching the host)
  const hostVideoTrack = useHMSStore(selectVideoTrackByPeerID(hostPeer?.id));

  // Determine if host video is actively streaming (camera ON and video track enabled)
  const isHostCameraStreaming = isHost
    ? Boolean(
        isCameraOn &&
          localPeerVideoTrack &&
          localPeerVideoTrack.enabled !== false
      )
    : Boolean(
        (hostVideoTrack && hostVideoTrack.enabled !== false) ||
        (hostPeer && hostPeer.videoTrack && hostVideoTrack?.enabled !== false)
      );

  // Active main track ID: Host sees local track; Viewer & Co-Host see Host track
  const mainVideoTrackId = isHost
    ? (isHostCameraStreaming ? localPeerVideoTrack?.id || localPeer?.videoTrack : undefined)
    : (isHostCameraStreaming ? hostVideoTrack?.id || hostPeer?.videoTrack : undefined);

  // Build deduplicated, strictly 1:1 mapped Co-Host tiles
  const activeCohostTiles: MappedCohostTile[] = useMemo(() => {
    const candidatePeers = hmsPeers.filter((peer: HMSPeer) => {
      // Never include the main host peer in co-host tiles
      if (hostPeer && peer.id === hostPeer.id) return false;
      if (isHost && peer.isLocal) return false;
      if (
        hostUserId &&
        peer.customerUserId &&
        String(peer.customerUserId) === String(hostUserId)
      ) {
        return false;
      }

      if (isCohostRoleName(peer.roleName)) return true;
      if (peer.isLocal && isCohost) return true;

      // Support 2-role HMS templates where promoted guests publish video under a non-viewer role
      if (!isViewerRoleName(peer.roleName) && Boolean(peer.videoTrack)) {
        return true;
      }

      return false;
    });

    // Group peers by canonical participant ID so reconnected ghost peers for the same user never duplicate
    const peersByParticipant = new Map<string, HMSPeer[]>();
    candidatePeers.forEach((peer) => {
      const canonicalId = peer.isLocal
        ? String(currentUserId || peer.customerUserId || peer.id)
        : String(peer.customerUserId || peer.id);

      const group = peersByParticipant.get(canonicalId);
      if (group) {
        group.push(peer);
      } else {
        peersByParticipant.set(canonicalId, [peer]);
      }
    });

    const deduplicatedPeers: Array<{ participantKey: string; peer: HMSPeer }> = [];
    peersByParticipant.forEach((group, participantKey) => {
      const best = pickBestActivePeer(group);
      if (best) {
        deduplicatedPeers.push({ participantKey, peer: best });
      }
    });

    // Ensure local co-host preview appears immediately if role transition is still propagating
    const hasLocal = deduplicatedPeers.some(({ peer }) => peer.isLocal);
    if (isCohost && !isHost && localPeer && !hasLocal) {
      const localKey = String(currentUserId || localPeer.customerUserId || localPeer.id);
      if (!peersByParticipant.has(localKey)) {
        deduplicatedPeers.unshift({ participantKey: localKey, peer: localPeer });
      }
    }

    // Track claimed socket cohost records & trackIds so no user object or video track is ever reused across tiles
    const claimedCohostUserIds = new Set<string>();
    const assignedTrackIds = new Set<string>();
    if (mainVideoTrackId) {
      assignedTrackIds.add(mainVideoTrackId);
    }

    const tiles: MappedCohostTile[] = [];

    deduplicatedPeers.forEach(({ participantKey, peer }) => {
      const peerCustomerId = peer.customerUserId ? String(peer.customerUserId).trim() : "";

      // 1. Strict ID match first
      let matchedCohost = cohosts.find((c) => {
        const cId = String(c.userId);
        if (claimedCohostUserIds.has(cId)) return false;
        return (peerCustomerId && cId === peerCustomerId) || cId === String(peer.id);
      });

      // 2. Fallback to unclaimed name match ONLY if peer has no customerUserId and has a real non-generic name
      if (!matchedCohost && !peerCustomerId && isMeaningfulDisplayName(peer.name)) {
        const lowerPeerName = peer.name.trim().toLowerCase();
        matchedCohost = cohosts.find((c) => {
          const cId = String(c.userId);
          if (claimedCohostUserIds.has(cId)) return false;
          return (
            isMeaningfulDisplayName(c.username) &&
            c.username.trim().toLowerCase() === lowerPeerName
          );
        });
      }

      if (matchedCohost) {
        claimedCohostUserIds.add(String(matchedCohost.userId));
      }

      // Look up participant profile strictly by this peer's own userId / peerId
      const profileFromApi =
        (peerCustomerId ? participantProfiles[peerCustomerId] : undefined) ||
        participantProfiles[peer.id];

      const validApiName = isMeaningfulDisplayName(profileFromApi?.name)
        ? profileFromApi!.name!.trim()
        : undefined;
      const validSocketName = isMeaningfulDisplayName(matchedCohost?.username)
        ? matchedCohost!.username.trim()
        : undefined;
      const validPeerName = isMeaningfulDisplayName(peer.name)
        ? peer.name.trim()
        : undefined;
      const validLocalName =
        peer.isLocal && isMeaningfulDisplayName(currentUserName)
          ? currentUserName!.trim()
          : undefined;

      const resolvedName =
        validApiName ||
        validSocketName ||
        validLocalName ||
        validPeerName ||
        (peer.isLocal ? "You (Co-Host)" : "Guest");

      const resolvedAvatar =
        profileFromApi?.avatar ||
        matchedCohost?.avatar ||
        (peer.isLocal ? currentUserAvatar : undefined) ||
        undefined;

      let distinctTrackId = peer.videoTrack;
      if (distinctTrackId && assignedTrackIds.has(distinctTrackId)) {
        distinctTrackId = undefined;
      } else if (distinctTrackId) {
        assignedTrackIds.add(distinctTrackId);
      }

      tiles.push({
        participantKey,
        peerId: peer.id,
        customerUserId: peerCustomerId || undefined,
        username: resolvedName,
        avatar: resolvedAvatar,
        fallbackTrackId: distinctTrackId,
        isLocal: Boolean(peer.isLocal),
        isMutedFromSocket: peer.isLocal ? !isMicOn : matchedCohost?.isMuted,
      });
    });

    return tiles;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    hmsPeers,
    tracksMap,
    hostPeer,
    isHost,
    isCohost,
    hostUserId,
    localPeer,
    currentUserId,
    currentUserName,
    currentUserAvatar,
    participantProfiles,
    cohosts,
    mainVideoTrackId,
    isMicOn,
  ]);

  // isPublisher: host OR cohost — these roles can publish media
  const isPublisher = isHost || isCohost;

  // Ensure non-publisher viewers never publish audio/video on connection
  useEffect(() => {
    if (isConnected && !isPublisher) {
      hmsActions.setLocalAudioEnabled(false).catch(() => {});
      hmsActions.setLocalVideoEnabled(false).catch(() => {});
    }
  }, [isConnected, isPublisher, hmsActions]);

  // Fallback WebRTC mediaStream setup when 100ms room is disconnected or offline (Host only)
  useEffect(() => {
    let isMounted = true;

    async function setupCamera() {
      if (!isHost || isConnected) return;

      if (!isCameraOn) {
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((track) => track.stop());
          mediaStreamRef.current = null;
        }
        if (hostVideoRef.current) {
          hostVideoRef.current.srcObject = null;
        }
        if (isMounted) setStreamActive(false);
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          });
        } catch (firstError: any) {
          if (
            firstError?.name === "OverconstrainedError" ||
            firstError?.name === "ConstraintNotSatisfiedError"
          ) {
            stream = await navigator.mediaDevices.getUserMedia({ video: true });
          } else {
            throw firstError;
          }
        }

        if (isMounted) {
          mediaStreamRef.current = stream;
          if (hostVideoRef.current) {
            hostVideoRef.current.srcObject = stream;
          }
          setStreamActive(true);
        } else {
          stream.getTracks().forEach((t) => t.stop());
        }
      } catch (error) {
        console.warn("Camera stream fallback to presenter thumbnail:", error);
        if (isMounted) {
          setStreamActive(false);
          onCameraError?.(error);
        }
      }
    }

    setupCamera();

    return () => {
      isMounted = false;
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCameraOn, isConnected, isHost]);

  useEffect(() => {
    if (isHost && !isConnected && hostVideoRef.current && mediaStreamRef.current && isCameraOn) {
      hostVideoRef.current.srcObject = mediaStreamRef.current;
      hostVideoRef.current.play().catch(() => {});
    }
  }, [streamActive, isCameraOn, isConnected, isHost]);

  useEffect(() => {
    if (isHost && !isConnected && mediaStreamRef.current) {
      mediaStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = isMicOn;
      });
    }
  }, [isMicOn, isConnected, isHost]);

  const handleFullscreen = () => {
    if (containerRef.current) {
      if (document.fullscreenElement) {
        document.exitFullscreen();
      } else {
        containerRef.current.requestFullscreen();
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full aspect-video sm:h-[460px] lg:h-[500px] bg-black overflow-hidden select-none group"
    >
      {/* Top Left Floating Joined Participants / Co-Hosts Cards */}
      {activeCohostTiles.length > 0 && (
        <div className="absolute top-4 left-4 z-20 flex items-center gap-3 flex-wrap">
          {activeCohostTiles.map((tile) => (
            <CohostVideoTile
              key={tile.participantKey}
              tile={tile}
              liveId={liveId}
              isCohost={isCohost}
              localPeerId={localPeer?.id}
              isMicOn={isMicOn}
              isCameraOn={isCameraOn}
              onToggleMic={onToggleMic}
              onToggleCamera={onToggleCamera}
            />
          ))}
        </div>
      )}

      {/* Top Right Mini Controls: Host Camera Toggle, Host Mic Toggle & Fullscreen Button */}
      <div className="absolute top-4 right-4 z-20 flex items-center gap-2">
        {isHost && !isLiveEnded && (
          <button
            type="button"
            onClick={() => {
              if (onToggleCamera) {
                onToggleCamera();
              }
            }}
            className={`p-2 rounded-xl backdrop-blur-md transition-colors cursor-pointer text-white shadow-lg ${
              isCameraOn
                ? "bg-black/50 hover:bg-black/70"
                : "bg-red-500/80 hover:bg-red-600"
            }`}
            title={isCameraOn ? "Turn Off Camera" : "Turn On Camera"}
          >
            {isCameraOn ? (
              <IoVideocamOutline className="w-4 h-4" />
            ) : (
              <IoVideocamOffOutline className="w-4 h-4 text-white" />
            )}
          </button>
        )}

        {isHost && !isLiveEnded && (
          <button
            type="button"
            onClick={() => {
              onToggleMic();
            }}
            className={`p-2 rounded-xl backdrop-blur-md transition-colors cursor-pointer text-white shadow-lg ${
              isMicOn
                ? "bg-black/50 hover:bg-black/70"
                : "bg-red-500/80 hover:bg-red-600"
            }`}
            title={isMicOn ? "Mute Microphone" : "Unmute Microphone"}
          >
            {isMicOn ? (
              <IoMicOutline className="w-4 h-4" />
            ) : (
              <IoMicOffOutline className="w-4 h-4 text-white" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={handleFullscreen}
          className="p-2 rounded-xl bg-black/50 hover:bg-black/70 text-white backdrop-blur-md transition-colors cursor-pointer shadow-lg"
          title="Toggle Fullscreen"
        >
          <Maximize2 className="w-4 h-4" />
        </button>
      </div>

      {/* Stream Ended Overlay Banner */}
      {isLiveEnded ? (
        <div className="absolute inset-0 bg-black/85 backdrop-blur-md z-30 flex flex-col items-center justify-center text-center p-6 gap-3">
          <span className="text-4xl">🔴</span>
          <h3 className="text-xl sm:text-2xl font-bold text-white">Stream Has Ended</h3>
          <p className="text-gray-400 text-xs sm:text-sm max-w-md">
            The host has concluded this live broadcast. Thank you for watching!
          </p>
        </div>
      ) : (
        <>
          {/* Main Host Live Video Stream (100ms HMS Video or WebRTC direct video) */}
          {mainVideoTrackId && isHostCameraStreaming ? (
            <HMSVideoElement
              key={`host-${hostPeer?.id || "local"}-${mainVideoTrackId}`}
              trackId={mainVideoTrackId}
              className={`w-full h-full object-contain bg-black transition-opacity duration-300 ${
                isHost && isMirrored ? "-scale-x-100" : "scale-x-100"
              }`}
            />
          ) : isHost && !isConnected && isCameraOn && streamActive ? (
            <video
              ref={hostVideoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-contain bg-black transition-opacity duration-300 ${
                isMirrored ? "-scale-x-100" : "scale-x-100"
              }`}
            />
          ) : (
            /* Uploaded Stream Poster / Placeholder when Camera is OFF or Stream is connecting */
            <div className="relative w-full h-full bg-gradient-to-br from-[#0B1324] via-[#112240] to-[#0D1829] flex items-center justify-center overflow-hidden">
              {resolvedPosterImage && !posterLoadFailed ? (
                <img
                  src={resolvedPosterImage}
                  alt="Stream Poster"
                  onError={() => setPosterLoadFailed(true)}
                  className="max-w-full max-h-full w-full h-full object-contain object-center select-none"
                />
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 pointer-events-none opacity-40 mb-14">
                  <div className="w-16 h-16 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center shadow-lg">
                    <Radio className="w-8 h-8 text-cyan-300" />
                  </div>
                </div>
              )}
              <div
                className={`absolute inset-0 flex items-center justify-center pointer-events-none ${
                  resolvedPosterImage && !posterLoadFailed ? "bg-black/35" : ""
                }`}
              >
                <span className="text-white/90 text-xs font-semibold px-4 py-2 rounded-full bg-black/70 backdrop-blur-md border border-white/15 shadow-lg flex items-center gap-2">
                  {(isHost ? !isCameraOn : !!hostPeer) ? (
                    <VideoOff className="w-3.5 h-3.5" />
                  ) : (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>
                    {isHost
                      ? isCameraOn
                        ? "Connecting Camera..."
                        : "Camera Off"
                      : hostPeer
                      ? "Host Camera Off"
                      : "Connecting to Host Live Video..."}
                  </span>
                </span>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
