"use client";

import React, { useEffect, useState, useMemo, useRef } from "react";
import { useRouter, useParams } from "next/navigation";
import { toast } from "react-toastify";
import { Eye, Share2, UserPlus, LogOut, Mic, MicOff, Video, VideoOff, PackagePlus } from "lucide-react";
import { HiSignal } from "react-icons/hi2";
import { useHMSActions, useHMSStore, selectIsConnectedToRoom, selectLocalPeer, selectVideoTrackByPeerID, selectAudioTrackByPeerID, selectPeers, selectAvailableRoleNames, selectTracksMap } from "@100mslive/react-sdk";
import LiveVideoGrid, { ParticipantProfileInfo } from "./live-video-grid";
import LiveProductsCarousel, { LiveProductItem } from "./live-products-carousel";
import LiveChatPanel from "./live-chat-panel";
import CohostModal, { CohostParticipant } from "./cohost-modal";
import CohostInviteModal from "./cohost-invite-modal";
import CohostProductSelectModal from "./cohost-product-select-modal";
import EndStreamModal from "./end-stream-modal";
import LeaveRoomModal from "./leave-room-modal";
import ShareModal from "./share-modal";
import ChooseDeliveryModal from "./choose-delivery-modal";
import { useAuth } from "@/hooks/use-auth";
import { liveSocketService } from "../services/live-socket.service";
import {
  acquireCameraVideoTrack,
  checkAndRequestCameraPermission,
  checkAndRequestMicrophonePermission,
  getCameraPermissionState,
  getMicrophonePermissionState,
  isCameraHardwareBusyError,
  resolveCameraErrorMessage,
  resolveMicrophoneErrorMessage,
  subscribeToCameraPermissionChanges,
} from "../utils/camera-permission";
import {
  parseReconnectSessionArgs,
  persistReconnectedSessionState,
} from "./global-live-reconnect-listener";
import { useLiveParticipantsQuery, liveParticipantsKeys } from "../api/live-participants.queries";
import { useLivesQuery } from "@/features/home/api/lives.queries";
import { extractProductImageUrl, isValidLiveProduct } from "@/features/home/api/lives.service";
import axiosInstance from "@/lib/axios";
import queryClient from "@/lib/query-client";

export function resolveProductId(p: any): string {
  if (!p) return "";
  if (typeof p === "string") return p;
  return (
    p?.product?._id ||
    p?.product?.id ||
    (typeof p?.product === "string" ? p.product : "") ||
    p?._id ||
    p?.id ||
    ""
  );
}

export function extractLivePosterUrl(liveObj: any): string {
  if (!liveObj || typeof liveObj !== "object") return "";
  const candidates = [
    liveObj.posterImage,
    liveObj.thumbnail,
    liveObj.thumbnailUrl,
    liveObj.coverImage,
    liveObj.image,
    liveObj.poster,
    liveObj.banner,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim() !== "") {
      return candidate.trim();
    }
    if (
      candidate &&
      typeof candidate === "object" &&
      typeof candidate.url === "string" &&
      candidate.url.trim() !== ""
    ) {
      return candidate.url.trim();
    }
  }
  return "";
}

export default function LiveStreamPageView() {
  const router = useRouter();
  const params = useParams();
  const liveId = (params?.id as string) || "live-session-101";

  const { user } = useAuth();
  const [showDeliveryModal, setShowDeliveryModal] = useState<boolean>(false);
  const [selectedProduct, setSelectedProduct] = useState<LiveProductItem | null>(null);
  const [addedToCartIds, setAddedToCartIds] = useState<string[]>([]);

  const markProductAsAdded = (productId: string) => {
    const normalizedId = String(productId).trim();
    setAddedToCartIds((ids) =>
      ids.some((id) => String(id).trim() === normalizedId) ? ids : [...ids, normalizedId],
    );
  };

  // Fetch lives API data
  const {
    data: rawLives,
    isLoading: isLivesLoading,
    isFetching: isLivesFetching,
    refetch,
  } = useLivesQuery();

  // Determine if current user is Host vs Viewer
  const [isHost, setIsHost] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      const currentHostLiveId =
        sessionStorage.getItem("current_host_live_id") ||
        localStorage.getItem("current_host_live_id");
      if (currentHostLiveId) {
        if (currentHostLiveId === liveId) return true;
        const mappedRoomId = sessionStorage.getItem(`live_room_id_${currentHostLiveId}`);
        if (mappedRoomId && mappedRoomId === liveId) return true;
      }
    }
    return false;
  });

  const [actualLiveId, setActualLiveId] = useState<string>(liveId);
  const actualLiveIdRef = useRef<string>(liveId);
  useEffect(() => {
    actualLiveIdRef.current = actualLiveId;
  }, [actualLiveId]);
  const [isLiveEnded, setIsLiveEnded] = useState<boolean>(false);
  const [hostUserId, setHostUserId] = useState<string | undefined>(undefined);
  const [streamThumbnail, setStreamThumbnail] = useState<string>(() => {
    if (typeof window !== "undefined") {
      try {
        const byLiveId =
          sessionStorage.getItem(`live_thumbnail_${liveId}`) ||
          localStorage.getItem(`live_thumbnail_${liveId}`);
        if (byLiveId && byLiveId.trim()) return byLiveId.trim();
      } catch {
        // ignore storage parse issues
      }
    }
    return "";
  });
  const [streamTitle, setStreamTitle] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return sessionStorage.getItem(`live_title_${liveId}`) || "";
    }
    return "";
  });

  const persistAndSetPoster = (posterUrl?: string, targetId?: string) => {
    const cleaned = typeof posterUrl === "string" ? posterUrl.trim() : "";
    if (!cleaned) return;
    setStreamThumbnail(cleaned);
    if (typeof window !== "undefined") {
      const keyId = targetId || actualLiveIdRef.current || liveId;
      if (keyId) {
        try {
          sessionStorage.setItem(`live_thumbnail_${keyId}`, cleaned);
          localStorage.setItem(`live_thumbnail_${keyId}`, cleaned);
        } catch {
          // ignore storage quota errors for large data URLs
        }
      }
    }
  };

  // Co-host state: viewer becomes cohost after accepting invitation
  const [isCohost, setIsCohost] = useState<boolean>(false);

  // Tracks whether products were added/removed via real-time socket events during this session
  const hasRealtimeProductMutationRef = useRef<boolean>(false);

  const [socketProducts, setSocketProducts] = useState<any[]>(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = sessionStorage.getItem(`live_products_${liveId}`);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            const valid = parsed.filter(isValidLiveProduct);
            if (valid.length > 0) return valid;
          }
          sessionStorage.removeItem(`live_products_${liveId}`);
        }
      } catch (e) {
        console.warn("Could not read initial live products from sessionStorage", e);
      }
    }
    return [];
  });

  // 1. Read cached / buffered reconnect live stream info for this specific liveId
  useEffect(() => {
    hasRealtimeProductMutationRef.current = false;
    if (typeof window !== "undefined") {
      try {
        const bufferedArgs = liveSocketService.getLastHostReconnectArgs();
        if (bufferedArgs) {
          const bufferedSession = parseReconnectSessionArgs(bufferedArgs);
          if (
            bufferedSession.isValid &&
            (bufferedSession.liveId === liveId ||
              bufferedSession.roomId === liveId ||
              liveId === "live-session-101")
          ) {
            persistReconnectedSessionState(bufferedSession, true);
            setIsHost(true);
            if (bufferedSession.liveId) {
              setActualLiveId(bufferedSession.liveId);
              if (params?.id && params.id !== bufferedSession.liveId) {
                router.replace(`/live-stream/${bufferedSession.liveId}`);
              }
            }
            if (bufferedSession.hostId) setHostUserId(bufferedSession.hostId);
            if (bufferedSession.title) setStreamTitle(bufferedSession.title);
            if (bufferedSession.poster) {
              persistAndSetPoster(bufferedSession.poster, bufferedSession.liveId);
            }
            if (typeof bufferedSession.viewerCount === "number") {
              setViewerCount(bufferedSession.viewerCount);
            }
            const validBufferedProducts = bufferedSession.products.filter(isValidLiveProduct);
            setSocketProducts(validBufferedProducts);
          }
        }

        const cachedByLiveId =
          sessionStorage.getItem(`live_thumbnail_${liveId}`) ||
          localStorage.getItem(`live_thumbnail_${liveId}`);
        if (cachedByLiveId && cachedByLiveId.trim()) {
          setStreamThumbnail(cachedByLiveId.trim());
        }

        const cachedTitle = sessionStorage.getItem(`live_title_${liveId}`);
        if (cachedTitle) {
          setStreamTitle(cachedTitle);
        }

        const cachedProducts = sessionStorage.getItem(`live_products_${liveId}`);
        if (cachedProducts) {
          const parsedProds = JSON.parse(cachedProducts);
          if (Array.isArray(parsedProds)) {
            const validCached = parsedProds.filter(isValidLiveProduct);
            if (validCached.length > 0) {
              setSocketProducts((prev) => (prev.length === 0 ? validCached : prev));
            } else {
              sessionStorage.removeItem(`live_products_${liveId}`);
            }
          }
        }
      } catch (err) {
        console.warn("Could not read live stream state from storage:", err);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveId]);

  // Auto-redirect to active stream if on base /live-stream without id
  useEffect(() => {
    if (!params?.id) {
      if (typeof window !== "undefined") {
        const storedHostLiveId =
          sessionStorage.getItem("current_host_live_id") ||
          localStorage.getItem("current_host_live_id");
        if (storedHostLiveId && storedHostLiveId !== "live-session-101") {
          router.replace(`/live-stream/${storedHostLiveId}`);
        }
      }
    }
  }, [params?.id, router]);

  // Sync actual live ID & host user ID & thumbnail/title from rawLives (/lives API)
  useEffect(() => {
    if (Array.isArray(rawLives) && rawLives.length > 0) {
      const currentLive = rawLives.find(
        (item: any) =>
          item._id === liveId ||
          item.id === liveId ||
          item._id === actualLiveId ||
          item.id === actualLiveId ||
          item.hmsRoomId === liveId ||
          item.roomId === liveId ||
          item.hmsRoomId === actualLiveId ||
          item.host?._id === liveId ||
          item.host?.id === liveId ||
          item.host === liveId ||
          (hostUserId && (item.host?._id === hostUserId || item.host?.id === hostUserId || item.host === hostUserId))
      );
      if (currentLive) {
        if (currentLive._id) {
          setActualLiveId(currentLive._id);
          if (!params?.id || params.id === "live-session-101") {
            router.replace(`/live-stream/${currentLive._id}`);
          }
        }
        const resolvedPoster = extractLivePosterUrl(currentLive);
        if (resolvedPoster) {
          persistAndSetPoster(resolvedPoster, currentLive._id || liveId);
        } else {
          setStreamThumbnail("");
          if (typeof window !== "undefined") {
            sessionStorage.removeItem(`live_thumbnail_${liveId}`);
            localStorage.removeItem(`live_thumbnail_${liveId}`);
            if (currentLive._id) {
              sessionStorage.removeItem(`live_thumbnail_${currentLive._id}`);
              localStorage.removeItem(`live_thumbnail_${currentLive._id}`);
            }
          }
        }
        if (currentLive.title) {
          setStreamTitle(currentLive.title);
        }
        const hostObj = typeof currentLive.host === "object" ? currentLive.host : null;
        const hostId =
          hostObj?._id ||
          hostObj?.id ||
          (typeof currentLive.host === "string" ? currentLive.host : undefined);
        if (hostId) {
          setHostUserId(hostId);
          const currentUserId = (user as any)?._id || (user as any)?.id;
          if (currentUserId && String(hostId) === String(currentUserId)) {
            setIsHost(true);
            if (typeof window !== "undefined") {
              sessionStorage.setItem("current_host_live_id", currentLive._id || liveId);
              localStorage.setItem("current_host_live_id", currentLive._id || liveId);
            }
          }
        }

        if (Array.isArray(currentLive.products)) {
          const validApiProducts = currentLive.products.filter(isValidLiveProduct);
          const storageKeyId = currentLive._id || liveId;
          if (validApiProducts.length === 0) {
            if (!hasRealtimeProductMutationRef.current) {
              setSocketProducts([]);
              if (typeof window !== "undefined") {
                sessionStorage.removeItem(`live_products_${liveId}`);
                if (currentLive._id) {
                  sessionStorage.removeItem(`live_products_${currentLive._id}`);
                }
              }
            }
          } else {
            setSocketProducts((prev) => {
              if (!hasRealtimeProductMutationRef.current) {
                if (typeof window !== "undefined") {
                  sessionStorage.setItem(
                    `live_products_${storageKeyId}`,
                    JSON.stringify(validApiProducts)
                  );
                }
                return validApiProducts;
              }

              const mergedMap = new Map<string, any>();
              validApiProducts.forEach((item: any) => {
                const id = resolveProductId(item);
                if (id) mergedMap.set(id, item);
              });
              prev.filter(isValidLiveProduct).forEach((item: any) => {
                const id = resolveProductId(item);
                if (id && !mergedMap.has(id)) {
                  mergedMap.set(id, item);
                }
              });
              const merged = Array.from(mergedMap.values());
              if (typeof window !== "undefined") {
                sessionStorage.setItem(`live_products_${storageKeyId}`, JSON.stringify(merged));
              }
              return merged;
            });
          }
        }
      }
    }
  }, [rawLives, liveId, actualLiveId, hostUserId, user, params?.id, router]);

  // Extract valid populated products for active live session (never generate dummy products)
  const activeLiveProducts: LiveProductItem[] = useMemo(() => {
    if (!socketProducts || socketProducts.length === 0) return [];

    const validRawProducts = socketProducts.filter(isValidLiveProduct);
    if (validRawProducts.length === 0) return [];

    // Deduplicate products by unique product ID
    const dedupedMap = new Map<string, any>();
    validRawProducts.forEach((rawP: any, index: number) => {
      const pId = resolveProductId(rawP);
      if (pId) {
        dedupedMap.set(pId, rawP);
      } else {
        dedupedMap.set(`item-${index}`, rawP);
      }
    });

    const uniqueRawProducts = Array.from(dedupedMap.values());
    return uniqueRawProducts.map((rawP: any, idx: number) => {
      const p = rawP?.product && typeof rawP.product === "object" ? rawP.product : rawP;
      const productId = resolveProductId(rawP) || `p-${idx}`;
      const imageUrl = extractProductImageUrl(rawP);
      const title = p.name || p.title || "";
      // Extract pricing object if available
      const pricing = rawP?.pricing || p?.pricing || rawP?.product?.pricing;
      const discountObj = pricing?.discount || rawP?.discount || p?.discount;

      // Selling / effective price
      let price: number = 0;
      if (pricing?.discountedPrice !== undefined && pricing?.discountedPrice !== null) {
        price = typeof pricing.discountedPrice === "number" ? pricing.discountedPrice : parseFloat(pricing.discountedPrice) || 0;
      } else if (p?.discountedPrice !== undefined && p?.discountedPrice !== null) {
        price = typeof p.discountedPrice === "number" ? p.discountedPrice : parseFloat(p.discountedPrice) || 0;
      } else if (p?.price !== undefined && p?.price !== null) {
        price = typeof p.price === "number" ? p.price : parseFloat(p.price) || 0;
      } else if (rawP?.price !== undefined && rawP?.price !== null) {
        price = typeof rawP.price === "number" ? rawP.price : parseFloat(rawP.price) || 0;
      }

      // Original / pre-discount price
      let originalPrice: number | undefined = undefined;
      if (pricing?.originalPrice !== undefined && pricing?.originalPrice !== null) {
        originalPrice = typeof pricing.originalPrice === "number" ? pricing.originalPrice : parseFloat(pricing.originalPrice) || undefined;
      } else if (p?.originalPrice !== undefined && p?.originalPrice !== null) {
        originalPrice = typeof p.originalPrice === "number" ? p.originalPrice : parseFloat(p.originalPrice) || undefined;
      } else if (rawP?.originalPrice !== undefined && rawP?.originalPrice !== null) {
        originalPrice = typeof rawP.originalPrice === "number" ? rawP.originalPrice : parseFloat(rawP.originalPrice) || undefined;
      }

      // Format discount badge
      let discount: string | undefined = undefined;
      if (discountObj && discountObj.status !== "INACTIVE") {
        if (discountObj.type === "PERCENTAGE" && discountObj.value !== undefined) {
          discount = `${discountObj.value}% Discount`;
        } else if (discountObj.type === "FIXED_AMOUNT" && discountObj.value !== undefined) {
          discount = `$${discountObj.value} Discount`;
        }
      }

      if (!discount && pricing?.discountAmount !== undefined && pricing.discountAmount > 0) {
        discount = `$${pricing.discountAmount} Discount`;
      }

      if (!discount && typeof p?.discount === "string" && p.discount.trim()) {
        discount = p.discount;
      } else if (!discount && originalPrice && originalPrice > price) {
        const pct = Math.round(((originalPrice - price) / originalPrice) * 100);
        if (pct > 0) {
          discount = `${pct}% Discount`;
        }
      }
      // Quantity (Stock) and Quantity Sold
      const rawQuantity =
        typeof p?.quantity === "number"
          ? p.quantity
          : typeof rawP?.quantity === "number"
            ? rawP.quantity
            : typeof p?.stock === "number"
              ? p.stock
              : typeof rawP?.stock === "number"
                ? rawP.stock
                : p?.quantity !== undefined && !isNaN(Number(p.quantity))
                  ? Number(p.quantity)
                  : rawP?.quantity !== undefined && !isNaN(Number(rawP.quantity))
                    ? Number(rawP.quantity)
                    : undefined;

      const rawQuantitySold =
        typeof p?.quantitySold === "number"
          ? p.quantitySold
          : typeof rawP?.quantitySold === "number"
            ? rawP.quantitySold
            : p?.quantitySold !== undefined && !isNaN(Number(p.quantitySold))
              ? Number(p.quantitySold)
              : rawP?.quantitySold !== undefined && !isNaN(Number(rawP.quantitySold))
                ? Number(rawP.quantitySold)
                : typeof p?.soldCount === "number"
                  ? p.soldCount
                  : typeof rawP?.soldCount === "number"
                    ? rawP.soldCount
                    : p?.soldCount !== undefined && !isNaN(Number(p.soldCount))
                      ? Number(p.soldCount)
                      : undefined;

      const soldCount =
        rawQuantitySold !== undefined ? `${rawQuantitySold}` : p?.soldCount || rawP?.soldCount || "0";

      const uploaderRole =
        rawP?.uploaderRole ||
        p?.uploaderRole ||
        rawP?.role ||
        p?.role ||
        rawP?.uploadedByRole ||
        p?.uploadedByRole ||
        (rawP?.isCohost ? "co-host" : undefined) ||
        (rawP?.isHost ? "host" : undefined) ||
        undefined;

      const uploaderName =
        rawP?.uploadedBy?.name ||
        p?.uploadedBy?.name ||
        (typeof rawP?.uploadedBy === "string" ? rawP.uploadedBy : undefined) ||
        (typeof p?.uploadedBy === "string" ? p.uploadedBy : undefined) ||
        rawP?.uploader?.name ||
        p?.uploader?.name ||
        rawP?.uploaderName ||
        p?.uploaderName ||
        undefined;

      return {
        id: productId,
        title,
        price,
        originalPrice,
        discount,
        image: imageUrl,
        quantity: rawQuantity,
        quantitySold: rawQuantitySold,
        soldCount,
        uploaderRole,
        uploaderName,
      };
    });
  }, [socketProducts]);

  // 100ms SDK
  const hmsActions = useHMSActions();
  const isHMSConnected = useHMSStore(selectIsConnectedToRoom);
  const localPeer = useHMSStore(selectLocalPeer);
  const localPeerVideoTrack = useHMSStore(selectVideoTrackByPeerID(localPeer?.id));
  const localPeerAudioTrack = useHMSStore(selectAudioTrackByPeerID(localPeer?.id));
  const hmsPeers = useHMSStore(selectPeers) || [];
  const tracksMap = useHMSStore(selectTracksMap) || {};
  const [pendingPromotions, setPendingPromotions] = useState<string[]>([]);
  const hmsPeersRef = useRef(hmsPeers);
  useEffect(() => {
    hmsPeersRef.current = hmsPeers;
  }, [hmsPeers]);

  const localAudioTrackIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    localAudioTrackIdRef.current = localPeerAudioTrack?.id || localPeer?.audioTrack;
  }, [localPeerAudioTrack?.id, localPeer?.audioTrack]);

  const localVideoTrackIdRef = useRef<string | undefined>(undefined);
  const localVideoTrackEnabledRef = useRef<boolean>(false);
  useEffect(() => {
    localVideoTrackIdRef.current = localPeerVideoTrack?.id || localPeer?.videoTrack;
    localVideoTrackEnabledRef.current = Boolean(localPeerVideoTrack?.enabled);
  }, [localPeerVideoTrack?.id, localPeerVideoTrack?.enabled, localPeer?.videoTrack]);

  const amIHost = isHost || localPeer?.roleName?.toLowerCase() === "host" || localPeer?.roleName?.toLowerCase() === "broadcaster";

  const amICohost =
    !amIHost &&
    (isCohost ||
      ["co-host", "cohost", "co_host"].includes(
        localPeer?.roleName?.toLowerCase() || ""
      ));

  const existingProductIds = useMemo(
    () => activeLiveProducts.map((p) => p.id).filter(Boolean),
    [activeLiveProducts]
  );

  const availableRoles = useHMSStore(selectAvailableRoleNames) || [];
  const cohostRoleName = useMemo(() => {
    return availableRoles.find((role) => {
      const name = role.toLowerCase();
      return name === "co-host" || name === "cohost" || name === "co_host";
    }) || "co-host";
  }, [availableRoles]);

  const viewerRoleName = useMemo(() => {
    return availableRoles.find((role) => {
      const name = role.toLowerCase();
      return name === "viewer" || name === "audience" || name === "listener";
    }) || "viewer";
  }, [availableRoles]);

  // Stream controls state persisted from pre-stream setup (Host defaults ON; Co-Host/Viewer defaults OFF)
  const [isMicOn, setIsMicOn] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      if (isHost) {
        const savedMic = sessionStorage.getItem(`host_mic_${liveId}`);
        if (savedMic !== null) return savedMic === "true";
        return true;
      }
      const savedCohostMic = sessionStorage.getItem(`cohost_mic_${liveId}`);
      if (savedCohostMic !== null) return savedCohostMic === "true";
    }
    return isHost;
  });

  const [isCameraOn, setIsCameraOn] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      if (isHost) {
        const savedCam = sessionStorage.getItem(`host_camera_${liveId}`);
        if (savedCam !== null) return savedCam === "true";
        return true;
      }
      const savedCohostCam = sessionStorage.getItem(`cohost_camera_${liveId}`);
      if (savedCohostCam !== null) return savedCohostCam === "true";
    }
    // Co-host / viewer camera is OFF by default until manually turned ON
    return isHost;
  });

  const desiredMicStateRef = useRef<boolean>(isMicOn);
  const appliedMicStateRef = useRef<boolean>(isMicOn);
  const micToggleRunningRef = useRef<boolean>(false);
  const hasUnlockedAudioDeviceRef = useRef<boolean>(false);
  const knownCohostMuteByUserIdRef = useRef<Map<string, boolean>>(new Map());
  const prevRemoteAudioEnabledRef = useRef<Record<string, boolean>>({});

  // Sync local mic state with HMS track status when changed externally (e.g. muted remotely by host)
  useEffect(() => {
    if (!localPeerAudioTrack) return;
    if (micToggleRunningRef.current) return;

    const trackEnabled = Boolean(localPeerAudioTrack.enabled);
    desiredMicStateRef.current = trackEnabled;
    appliedMicStateRef.current = trackEnabled;
    setIsMicOn(trackEnabled);
    if (typeof window !== "undefined" && (amIHost || amICohost)) {
      const keyPrefix = amIHost ? "host_mic_" : "cohost_mic_";
      const val = trackEnabled ? "true" : "false";
      sessionStorage.setItem(`${keyPrefix}${liveId}`, val);
      if (actualLiveIdRef.current && actualLiveIdRef.current !== liveId) {
        sessionStorage.setItem(`${keyPrefix}${actualLiveIdRef.current}`, val);
      }
    }
  }, [localPeerAudioTrack?.enabled, amIHost, amICohost, liveId]);

  // Sync local camera state with HMS track status (e.g. if turned off remotely by host)
  useEffect(() => {
    if (isTogglingCameraRef.current) return;
    if (fallbackAuxVideoTrackRef.current) return;
    if (localPeerVideoTrack) {
      setIsCameraOn(localPeerVideoTrack.enabled);
    }
  }, [localPeerVideoTrack?.enabled]);
  const [isMirrored, setIsMirrored] = useState(false);

  // Live session statistics
  const [viewerCount, setViewerCount] = useState<number>(() => {
    if (typeof window !== "undefined") {
      const savedCount = sessionStorage.getItem(`live_viewer_count_${liveId}`);
      if (savedCount !== null && !Number.isNaN(Number(savedCount))) {
        return Number(savedCount);
      }
    }
    return 0;
  });

  // Fetch live participants (for real co-host names & avatars on video cards and modals)
  const { data: participantsData, refetch: refetchParticipants } = useLiveParticipantsQuery(
    actualLiveId || liveId,
    !isLiveEnded
  );

  // Lookup map of userId -> { name, avatar } kept in a ref for socket event handlers & passed to LiveVideoGrid
  const participantsLookupRef = useRef<Map<string, { name?: string; avatar?: string }>>(new Map());
  const [participantProfiles, setParticipantProfiles] = useState<Record<string, ParticipantProfileInfo>>({});

  // Resolve current authenticated user's ID, display name, and avatar (falling back to localStorage before Redux hydration)
  const resolvedLocalIdentity = useMemo(() => {
    let u: any = user;
    if (!u && typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem("user") || localStorage.getItem("auth-user");
        if (raw) u = JSON.parse(raw);
      } catch {
        // ignore JSON parse issues
      }
    }
    const id = u?._id || u?.id ? String(u._id || u.id) : "";
    const name = String(u?.name || u?.username || "").trim();
    const avatar = String(u?.profileImage || u?.avatar || u?.image || "").trim() || undefined;
    return { id, name, avatar };
  }, [user]);

  // Keep a ref to refetchParticipants so socket handlers can call it without re-running socket effect
  const refetchParticipantsRef = useRef(refetchParticipants);
  useEffect(() => {
    refetchParticipantsRef.current = refetchParticipants;
  }, [refetchParticipants]);

  // Cohosts list & Modal
  const [cohosts, setCohosts] = useState<CohostParticipant[]>([]);
  const [isCohostModalOpen, setIsCohostModalOpen] = useState(false);

  // Sync co-host real names & avatars from /lives/:liveId/participants API
  useEffect(() => {
    if (!participantsData) return;

    const lookup = new Map<string, { name?: string; avatar?: string }>();
    const profileRecord: Record<string, ParticipantProfileInfo> = {};

    const hostFromParticipants =
      participantsData.host?.user?._id ||
      (participantsData.host as any)?.user?.id ||
      (!participantsData.host?.user ? participantsData.host?._id : undefined);
    if (hostFromParticipants && !hostUserId) {
      setHostUserId(String(hostFromParticipants));
    }

    const allItems = [
      ...(participantsData.host ? [participantsData.host] : []),
      ...(Array.isArray(participantsData.coHosts) ? participantsData.coHosts : []),
      ...(Array.isArray(participantsData.viewers) ? participantsData.viewers : []),
      ...(Array.isArray(participantsData.participants) ? participantsData.participants : []),
    ];

    allItems.forEach((item) => {
      const actualUserId = item?.user?._id || (item?.user as any)?.id;
      const recordId = item?._id;
      const name = item?.user?.name || (item as any)?.name;
      const avatar = item?.user?.profileImage || (item as any)?.profileImage || (item as any)?.avatar;

      const registerKey = (key?: string) => {
        if (!key) return;
        const strKey = String(key);
        const prev = lookup.get(strKey);
        const entry = {
          name: name || prev?.name,
          avatar: avatar || prev?.avatar,
        };
        lookup.set(strKey, entry);
        profileRecord[strKey] = entry;
      };

      registerKey(actualUserId);
      if (recordId && String(recordId) !== String(actualUserId || "")) {
        registerKey(recordId);
      }
    });
    participantsLookupRef.current = lookup;
    setParticipantProfiles(profileRecord);

    const apiCoHosts = (
      Array.isArray(participantsData.coHosts) && participantsData.coHosts.length > 0
        ? participantsData.coHosts
        : Array.isArray(participantsData.participants)
        ? participantsData.participants.filter((p) => {
            const r = String(p.role || "").toLowerCase();
            return r === "cohost" || r === "co-host" || r === "co_host";
          })
        : []
    ).filter((p) => String(p.status || "").toUpperCase() === "JOINED");

    setCohosts((prev) => {
      let changed = false;
      const updatedMap = new Map<string, CohostParticipant>();

      prev.forEach((c) => {
        const info = lookup.get(String(c.userId));
        const isGenericName =
          !c.username || c.username.trim().toLowerCase() === "co-host";
        const nextName =
          info?.name && (isGenericName || c.username !== info.name)
            ? info.name
            : c.username;
        const nextAvatar = info?.avatar || c.avatar;
        if (nextName !== c.username || nextAvatar !== c.avatar) {
          changed = true;
        }
        updatedMap.set(String(c.userId), {
          ...c,
          username: nextName || "Co-Host",
          avatar: nextAvatar,
        });
      });

      apiCoHosts.forEach((item) => {
        const uId = String(item?.user?._id || item?._id || "");
        if (!uId) return;
        const existing = updatedMap.get(uId);
        const realName = item?.user?.name || existing?.username || "Co-Host";
        const realAvatar = item?.user?.profileImage || existing?.avatar;
        const apiMuted =
          typeof (item as any)?.isMuted === "boolean"
            ? (item as any).isMuted
            : typeof (item as any)?.muted === "boolean"
            ? (item as any).muted
            : undefined;
        const knownMuted = knownCohostMuteByUserIdRef.current.get(uId);
        const initialMuted =
          typeof knownMuted === "boolean"
            ? knownMuted
            : typeof apiMuted === "boolean"
            ? apiMuted
            : false;
        if (!existing) {
          changed = true;
          updatedMap.set(uId, {
            userId: uId,
            username: realName,
            role: "cohost",
            isMuted: initialMuted,
            avatar: realAvatar,
          });
        } else if (existing.username !== realName || existing.avatar !== realAvatar) {
          changed = true;
          updatedMap.set(uId, {
            ...existing,
            username: realName,
            avatar: realAvatar,
          });
        }
      });

      return changed ? Array.from(updatedMap.values()) : prev;
    });
  }, [participantsData]);

  // End Stream Confirmation Modal state
  const [isEndModalOpen, setIsEndModalOpen] = useState(false);
  const [isEndingStream, setIsEndingStream] = useState(false);

  // Leave Room Confirmation Modal state (Viewer only)
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [isLeavingStream, setIsLeavingStream] = useState(false);

  // Share Stream Modal state
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);

  // Cohost invite state (for viewer who receives invitation)
  const [cohostInvite, setCohostInvite] = useState<{
    hostUsername: string;
    liveId: string;
    invitationId?: string;
  } | null>(null);

  // Co-host product selection modal state (on invite accept & adding more products during live)
  const [isCohostProductModalOpen, setIsCohostProductModalOpen] = useState(false);
  const [cohostProductModalMode, setCohostProductModalMode] = useState<"initial" | "add-more">("initial");

  const handleOpenAddCohostProducts = () => {
    setCohostProductModalMode("add-more");
    setIsCohostProductModalOpen(true);
  };

  const hasJoinedRef = useRef(false);
  const hmsJoinInProgressRef = useRef(false);
  const hasInitializedCohostMediaRef = useRef(false);
  const isTogglingCameraRef = useRef(false);
  const wasCameraDeniedRef = useRef(false);
  const pendingCameraEnableAfterGrantRef = useRef(false);
  const fallbackAuxVideoTrackRef = useRef<{
    trackId: string;
    nativeTrack: MediaStreamTrack;
  } | null>(null);
  const enableLocalCameraRef = useRef<
    ((options?: { forceReinit?: boolean; silentIfNotGranted?: boolean }) => Promise<void>) | null
  >(null);
  const isLeaveConfirmedRef = useRef(false);
  const hasPushedHistoryGuardRef = useRef(false);

  const isBlankOrEndedVideoTrack = (trackId?: string): boolean => {
    if (!trackId) return true;
    const getNativeTrackById = (hmsActions as unknown as {
      getNativeTrackById?: (id: string) => MediaStreamTrack | undefined;
    }).getNativeTrackById;
    if (typeof getNativeTrackById !== "function") return false;
    const nativeTrack = getNativeTrackById(trackId);
    if (!nativeTrack) return true;
    return (
      nativeTrack.readyState === "ended" ||
      "canvas" in nativeTrack ||
      nativeTrack.label === ""
    );
  };

  const cleanupFallbackAuxVideoTrack = async () => {
    const aux = fallbackAuxVideoTrackRef.current;
    if (!aux) return;
    fallbackAuxVideoTrackRef.current = null;
    try {
      await hmsActions.removeTrack(aux.trackId);
    } catch {
      // ignore if already removed
    }
    try {
      aux.nativeTrack.stop();
    } catch {
      // ignore
    }
  };

  const disableLocalCamera = async () => {
    if (!amIHost && !amICohost) return;
    if (isTogglingCameraRef.current) return;

    pendingCameraEnableAfterGrantRef.current = false;
    isTogglingCameraRef.current = true;
    const targetLiveId = actualLiveIdRef.current || actualLiveId;
    setIsCameraOn(false);
    persistLocalCameraState(false, amIHost, targetLiveId);
    try {
      if (isHMSConnected) {
        await cleanupFallbackAuxVideoTrack();
        if (localVideoTrackIdRef.current) {
          await hmsActions.setLocalVideoEnabled(false);
        }
      }
    } catch (err) {
      console.warn("Failed to disable local video:", err);
    } finally {
      isTogglingCameraRef.current = false;
    }
  };

  const enableLocalCamera = async (options?: {
    forceReinit?: boolean;
    silentIfNotGranted?: boolean;
  }) => {
    if (!amIHost && !amICohost) return;
    if (isTogglingCameraRef.current) return;

    const targetLiveId = actualLiveIdRef.current || actualLiveId;
    isTogglingCameraRef.current = true;
    try {
      const needsTrackReinit = Boolean(
        options?.forceReinit ||
          wasCameraDeniedRef.current ||
          (isHMSConnected && isBlankOrEndedVideoTrack(localVideoTrackIdRef.current))
      );

      const access = await checkAndRequestCameraPermission({
        skipStreamIfAlreadyGranted: isHMSConnected && !needsTrackReinit,
      });

      if (!access.granted) {
        wasCameraDeniedRef.current = true;
        setIsCameraOn(false);
        persistLocalCameraState(false, amIHost, targetLiveId);
        if (!options?.silentIfNotGranted) {
          pendingCameraEnableAfterGrantRef.current = true;
          toast.error(access.message, {
            toastId: "camera-permission-error",
            autoClose: 6000,
          });
        }
        return;
      }

      pendingCameraEnableAfterGrantRef.current = false;
      wasCameraDeniedRef.current = false;
      toast.dismiss("camera-permission-error");

      if (isHMSConnected) {
        // Allow brief hardware release settle time if a permission-probe stream was just closed
        if (access.openedProbeStream) {
          await new Promise((resolve) => setTimeout(resolve, 80));
        }

        await hmsActions.refreshDevices().catch(() => {});

        // Wait briefly if 100ms is still creating the local video track right after co-host promotion
        if (!localVideoTrackIdRef.current) {
          const deadline = Date.now() + 800;
          while (!localVideoTrackIdRef.current && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
        }

        const primaryTrackId = localVideoTrackIdRef.current;

        if (primaryTrackId) {
          await cleanupFallbackAuxVideoTrack();

          if (access.deviceId) {
            await hmsActions
              .setVideoSettings({ deviceId: access.deviceId })
              .catch(() => {});
          }

          // If HMS store believes the track is already enabled while the native track is blank/ended
          // (common after permission was denied and later granted), reset to false so setEnabled(true)
          // forces HMSLocalVideoTrack.replaceTrackWith() to acquire a live camera track.
          if (
            localVideoTrackEnabledRef.current &&
            isBlankOrEndedVideoTrack(primaryTrackId)
          ) {
            await hmsActions.setLocalVideoEnabled(false).catch(() => {});
          }

          try {
            await hmsActions.setLocalVideoEnabled(true);
          } catch (firstEnableErr) {
            if (
              access.openedProbeStream &&
              isCameraHardwareBusyError(firstEnableErr)
            ) {
              await new Promise((resolve) => setTimeout(resolve, 180));
              await hmsActions.setLocalVideoEnabled(true);
            } else {
              throw firstEnableErr;
            }
          }

          // Verify the underlying native track is actually live (not a leftover blank canvas track)
          if (isBlankOrEndedVideoTrack(primaryTrackId)) {
            await hmsActions.setLocalVideoEnabled(false).catch(() => {});
            await hmsActions.refreshDevices().catch(() => {});
            if (access.deviceId) {
              await hmsActions
                .setVideoSettings({ deviceId: access.deviceId })
                .catch(() => {});
            }
            await hmsActions.setLocalVideoEnabled(true);
          }
        } else {
          // 100ms did not create a primary video track when permission was previously denied;
          // acquire a live MediaStreamTrack and publish it directly into the existing room session.
          await cleanupFallbackAuxVideoTrack();
          const liveTrack = await acquireCameraVideoTrack(access.deviceId);
          try {
            await hmsActions.addTrack(liveTrack, "regular");
            fallbackAuxVideoTrackRef.current = {
              trackId: liveTrack.id,
              nativeTrack: liveTrack,
            };
          } catch (addTrackErr) {
            liveTrack.stop();
            throw addTrackErr;
          }
        }
      }

      setIsCameraOn(true);
      persistLocalCameraState(true, amIHost, targetLiveId);
    } catch (err) {
      console.warn("Failed to enable local video:", err);
      setIsCameraOn(false);
      persistLocalCameraState(false, amIHost, targetLiveId);
      if (!options?.silentIfNotGranted) {
        const message = await resolveCameraErrorMessage(err);
        toast.error(message, {
          toastId: "camera-permission-error",
          autoClose: 6000,
        });
      }
    } finally {
      isTogglingCameraRef.current = false;
    }
  };

  enableLocalCameraRef.current = enableLocalCamera;

  // Watch browser camera permission changes so co-host/host can grant permission in browser
  // settings and enable the camera without reloading the page or losing their active role/session.
  useEffect(() => {
    if ((!amIHost && !amICohost) || isLiveEnded) return;

    const tryAutoEnableAfterGrant = async () => {
      if (!pendingCameraEnableAfterGrantRef.current || isTogglingCameraRef.current) {
        return;
      }
      const state = await getCameraPermissionState();
      if (state === "granted") {
        toast.dismiss("camera-permission-error");
        void enableLocalCameraRef.current?.({
          forceReinit: true,
          silentIfNotGranted: true,
        });
      }
    };

    const unsubscribe = subscribeToCameraPermissionChanges((state) => {
      if (state === "denied") {
        wasCameraDeniedRef.current = true;
      } else if (state === "granted") {
        toast.dismiss("camera-permission-error");
        if (
          pendingCameraEnableAfterGrantRef.current &&
          !isTogglingCameraRef.current
        ) {
          void enableLocalCameraRef.current?.({
            forceReinit: true,
            silentIfNotGranted: true,
          });
        }
      }
    });

    const handleWindowFocus = () => {
      void tryAutoEnableAfterGrant();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void tryAutoEnableAfterGrant();
      }
    };

    window.addEventListener("focus", handleWindowFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      unsubscribe();
      window.removeEventListener("focus", handleWindowFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [amIHost, amICohost, isLiveEnded]);

  const persistLocalCameraState = (enabled: boolean, asHost: boolean, sessionLiveId?: string) => {
    if (typeof window === "undefined") return;
    const value = enabled ? "true" : "false";
    const keyPrefix = asHost ? "host_camera_" : "cohost_camera_";
    sessionStorage.setItem(`${keyPrefix}${liveId}`, value);
    const resolvedId = sessionLiveId || actualLiveIdRef.current;
    if (resolvedId && resolvedId !== liveId) {
      sessionStorage.setItem(`${keyPrefix}${resolvedId}`, value);
    }
  };

  const persistLocalMicState = (enabled: boolean, asHost: boolean, sessionLiveId?: string) => {
    if (typeof window === "undefined") return;
    const value = enabled ? "true" : "false";
    const keyPrefix = asHost ? "host_mic_" : "cohost_mic_";
    sessionStorage.setItem(`${keyPrefix}${liveId}`, value);
    const resolvedId = sessionLiveId || actualLiveIdRef.current;
    if (resolvedId && resolvedId !== liveId) {
      sessionStorage.setItem(`${keyPrefix}${resolvedId}`, value);
    }
  };

  // Safely apply initial publisher camera/mic after HMS room join so denied permissions
  // never break the 100ms connection or thumbnail-only streaming.
  const applyInitialPublisherMedia = async (
    wantCamera: boolean,
    wantMic: boolean,
    asHost: boolean,
    sessionLiveId?: string
  ) => {
    let shouldEnableCamera = wantCamera;
    if (shouldEnableCamera) {
      const camPerm = await getCameraPermissionState();
      if (camPerm === "denied") {
        shouldEnableCamera = false;
      }
    }

    if (shouldEnableCamera) {
      try {
        await hmsActions.setLocalVideoEnabled(true);
        setIsCameraOn(true);
        persistLocalCameraState(true, asHost, sessionLiveId);
      } catch (camErr) {
        console.warn("Initial camera enable skipped (thumbnail-only fallback):", camErr);
        setIsCameraOn(false);
        persistLocalCameraState(false, asHost, sessionLiveId);
        await hmsActions.setLocalVideoEnabled(false).catch(() => {});
      }
    } else {
      setIsCameraOn(false);
      persistLocalCameraState(false, asHost, sessionLiveId);
      await hmsActions.setLocalVideoEnabled(false).catch(() => {});
    }

    let actualMicEnabled = false;
    let shouldEnableMic = wantMic;
    if (shouldEnableMic) {
      const micPerm = await getMicrophonePermissionState();
      if (micPerm === "denied") {
        shouldEnableMic = false;
      }
    }

    if (shouldEnableMic) {
      try {
        if (!hasUnlockedAudioDeviceRef.current) {
          const micAccess = await checkAndRequestMicrophonePermission({
            skipStreamIfAlreadyGranted: true,
          });
          if (!micAccess.granted) {
            throw new Error(micAccess.message || "Microphone permission denied");
          }
          if (micAccess.openedProbeStream) {
            await new Promise((resolve) => setTimeout(resolve, 60));
          }
          await hmsActions.refreshDevices().catch(() => {});
          if (micAccess.deviceId) {
            await hmsActions
              .setAudioSettings({ deviceId: micAccess.deviceId })
              .catch(() => {});
          }
          hasUnlockedAudioDeviceRef.current = true;
        }
        await hmsActions.setLocalAudioEnabled(true);
        actualMicEnabled = true;
      } catch (micErr) {
        console.warn("Initial microphone enable skipped:", micErr);
        actualMicEnabled = false;
        await hmsActions.setLocalAudioEnabled(false).catch(() => {});
      }
    } else {
      actualMicEnabled = false;
      await hmsActions.setLocalAudioEnabled(false).catch(() => {});
    }

    desiredMicStateRef.current = actualMicEnabled;
    appliedMicStateRef.current = actualMicEnabled;
    setIsMicOn(actualMicEnabled);
    persistLocalMicState(actualMicEnabled, asHost, sessionLiveId);

    const targetLiveSessionId = sessionLiveId || actualLiveIdRef.current || liveId;
    if (!asHost && targetLiveSessionId) {
      liveSocketService.selfMute(targetLiveSessionId, !actualMicEnabled).catch(() => {});
    }
  };

  // Serialized, coalescing microphone toggle queue so rapid repeated mute/unmute clicks
  // always apply to the WebRTC audio track and sync to the host in strict chronological order.
  const handleToggleMic = async () => {
    if (!amIHost && !amICohost) return;

    const targetLiveId = actualLiveIdRef.current || actualLiveId || liveId;
    const nextDesired = !desiredMicStateRef.current;
    desiredMicStateRef.current = nextDesired;
    setIsMicOn(nextDesired);
    persistLocalMicState(nextDesired, amIHost, targetLiveId);

    if (amICohost && resolvedLocalIdentity.id) {
      const selfId = String(resolvedLocalIdentity.id);
      knownCohostMuteByUserIdRef.current.set(selfId, !nextDesired);
      setCohosts((prev) =>
        prev.map((c) =>
          String(c.userId) === selfId ? { ...c, isMuted: !nextDesired } : c
        )
      );
    }

    if (micToggleRunningRef.current) {
      return;
    }

    micToggleRunningRef.current = true;
    try {
      while (appliedMicStateRef.current !== desiredMicStateRef.current) {
        const targetState = desiredMicStateRef.current;

        if (isHMSConnected) {
          // Wait briefly if 100ms is still creating the local audio track right after co-host promotion
          if (!localAudioTrackIdRef.current) {
            const deadline = Date.now() + 1500;
            while (!localAudioTrackIdRef.current && Date.now() < deadline) {
              await new Promise((resolve) => setTimeout(resolve, 50));
            }
          }

          if (targetState) {
            const micAccess = await checkAndRequestMicrophonePermission({
              skipStreamIfAlreadyGranted: true,
            });
            if (!micAccess.granted) {
              desiredMicStateRef.current = false;
              appliedMicStateRef.current = false;
              setIsMicOn(false);
              persistLocalMicState(false, amIHost, targetLiveId);
              if (amICohost && resolvedLocalIdentity.id) {
                const selfId = String(resolvedLocalIdentity.id);
                knownCohostMuteByUserIdRef.current.set(selfId, true);
                setCohosts((prev) =>
                  prev.map((c) =>
                    String(c.userId) === selfId ? { ...c, isMuted: true } : c
                  )
                );
              }
              toast.error(micAccess.message, {
                toastId: "mic-permission-error",
                autoClose: 6000,
              });
              await liveSocketService.selfMute(targetLiveId, true).catch(() => {});
              break;
            }

            if (micAccess.openedProbeStream) {
              await new Promise((resolve) => setTimeout(resolve, 60));
            }
            if (micAccess.openedProbeStream || !hasUnlockedAudioDeviceRef.current) {
              await hmsActions.refreshDevices().catch(() => {});
              if (micAccess.deviceId) {
                await hmsActions
                  .setAudioSettings({ deviceId: micAccess.deviceId })
                  .catch(() => {});
              }
              hasUnlockedAudioDeviceRef.current = true;
            }
          }

          try {
            await hmsActions.setLocalAudioEnabled(targetState);
          } catch (hmsErr) {
            if (targetState) {
              console.warn("Failed to enable local audio:", hmsErr);
              desiredMicStateRef.current = false;
              appliedMicStateRef.current = false;
              setIsMicOn(false);
              persistLocalMicState(false, amIHost, targetLiveId);
              if (amICohost && resolvedLocalIdentity.id) {
                const selfId = String(resolvedLocalIdentity.id);
                knownCohostMuteByUserIdRef.current.set(selfId, true);
                setCohosts((prev) =>
                  prev.map((c) =>
                    String(c.userId) === selfId ? { ...c, isMuted: true } : c
                  )
                );
              }
              const errMsg = await resolveMicrophoneErrorMessage(hmsErr);
              toast.error(errMsg, {
                toastId: "mic-permission-error",
                autoClose: 6000,
              });
              await liveSocketService.selfMute(targetLiveId, true).catch(() => {});
              break;
            }
          }
        }

        appliedMicStateRef.current = targetState;
        await liveSocketService.selfMute(targetLiveId, !targetState).catch((err) => {
          console.warn("Failed to sync mic state over socket:", err);
        });
      }
    } finally {
      micToggleRunningRef.current = false;
    }
  };

  // 100ms Live Session Connection & Role Management
  useEffect(() => {
    let isMounted = true;

    async function initStreamSession() {
      if (hasJoinedRef.current) return;
      hasJoinedRef.current = true;

      if (isHost) {
        // HOST FLOW: Host created stream or reconnected to existing active session.
        // Never create a new stream here; reuse existing HMS token or fetch fresh token for this liveId.
        let token = "";
        const targetSessionId = actualLiveIdRef.current || liveId;
        if (typeof window !== "undefined") {
          token =
            sessionStorage.getItem(`hms_token_${targetSessionId}`) ||
            localStorage.getItem(`hms_token_${targetSessionId}`) ||
            sessionStorage.getItem(`hms_token_${liveId}`) ||
            localStorage.getItem(`hms_token_${liveId}`) ||
            "";
        }

        const requestHostJoinToken = async (): Promise<string> => {
          try {
            const rawRes = await liveSocketService.joinLive(targetSessionId);
            const res = Array.isArray(rawRes) ? rawRes[0] : rawRes;

            if (res && res.success === false) {
              if (res.error === "LIVE_ALREADY_ENDED" || res.error === "LIVE_NOT_FOUND") {
                liveSocketService.clearLastHostReconnectArgs();
                if (typeof window !== "undefined") {
                  sessionStorage.removeItem("current_host_live_id");
                  localStorage.removeItem("current_host_live_id");
                  sessionStorage.removeItem(`hms_token_${liveId}`);
                  localStorage.removeItem(`hms_token_${liveId}`);
                }
                setIsLiveEnded(true);
                toast.warn(res.message || "This live session is no longer active.");
                return "";
              }
            }

            const fresh = res?.data?.token || res?.token || "";
            const liveObj = res?.data?.live || res?.live;
            if (liveObj?._id) {
              setActualLiveId(liveObj._id);
            }
            const hostJoinPoster = extractLivePosterUrl(liveObj);
            if (hostJoinPoster) {
              persistAndSetPoster(hostJoinPoster, liveObj?._id || targetSessionId);
            }
            if (liveObj?.title) {
              setStreamTitle(liveObj.title);
            }
            if (typeof liveObj?.viewerCount === "number") {
              setViewerCount(liveObj.viewerCount);
            }
            if (liveObj?.products && Array.isArray(liveObj.products)) {
              const validHostJoinProducts = liveObj.products.filter(isValidLiveProduct);
              setSocketProducts(validHostJoinProducts);
              if (typeof window !== "undefined") {
                const key = `live_products_${liveObj._id || targetSessionId}`;
                if (validHostJoinProducts.length > 0) {
                  sessionStorage.setItem(key, JSON.stringify(validHostJoinProducts));
                } else {
                  sessionStorage.removeItem(key);
                }
              }
            }
            const joinedMessages = liveObj?.messages || liveObj?.chats || liveObj?.chatMessages;
            if (Array.isArray(joinedMessages) && joinedMessages.length > 0 && typeof window !== "undefined") {
              sessionStorage.setItem(
                `live_messages_${liveObj?._id || targetSessionId}`,
                JSON.stringify(joinedMessages)
              );
            }
            if (fresh && typeof window !== "undefined") {
              sessionStorage.setItem(`hms_token_${liveObj?._id || targetSessionId}`, fresh);
              localStorage.setItem(`hms_token_${liveObj?._id || targetSessionId}`, fresh);
            }
            return fresh;
          } catch (e) {
            console.warn("Host reconnect join check failed:", e instanceof Error ? e.message : "unknown error");
            return "";
          }
        };

        if (!token) {
          token = await requestHostJoinToken();
        }

        if (token && isMounted && !isHMSConnected && !hmsJoinInProgressRef.current) {
          hmsJoinInProgressRef.current = true;
          let joinedRoom = false;
          try {
            await hmsActions.join({
              userName: resolvedLocalIdentity.name || "Host",
              authToken: token,
            });
            joinedRoom = true;
          } catch {
            // Cached HMS token may have expired; clear stale token and retry once gracefully
            if (typeof window !== "undefined") {
              sessionStorage.removeItem(`hms_token_${targetSessionId}`);
              localStorage.removeItem(`hms_token_${targetSessionId}`);
              sessionStorage.removeItem(`hms_token_${liveId}`);
              localStorage.removeItem(`hms_token_${liveId}`);
            }
            const retryToken = await requestHostJoinToken();
            if (retryToken && isMounted && !isHMSConnected) {
              try {
                await hmsActions.join({
                  userName: resolvedLocalIdentity.name || "Host",
                  authToken: retryToken,
                });
                joinedRoom = true;
              } catch (retryErr) {
                console.warn(
                  "HMS Host Reconnect error:",
                  retryErr instanceof Error ? retryErr.message : "connection failed"
                );
                toast.error("Unable to reconnect live stream room. Please check your connection.");
              }
            }
          } finally {
            hmsJoinInProgressRef.current = false;
          }

          if (joinedRoom && isMounted) {
            await applyInitialPublisherMedia(isCameraOn, isMicOn, true, targetSessionId);
          }
        }
      } else {
        // VIEWER FLOW: Use pre-saved token from home-view join (to avoid double join),
        // or call joinLive as fallback if navigated directly.
        let token = "";

        // Check if home-view already called joinLive and stored the token
        const cachedToken =
          typeof window !== "undefined"
            ? sessionStorage.getItem(`viewer_join_token_${liveId}`)
            : "";

        if (cachedToken) {
          token = cachedToken;
          // Clear so it's only used once
          sessionStorage.removeItem(`viewer_join_token_${liveId}`);

          // Restore host id if persisted
          const cachedHostId =
            typeof window !== "undefined"
              ? sessionStorage.getItem(`live_host_id_${liveId}`)
              : "";
          if (cachedHostId) {
            setHostUserId(cachedHostId);
            sessionStorage.removeItem(`live_host_id_${liveId}`);
          }
        } else {
          // Fallback: viewer navigated directly (e.g. deep link), call joinLive now
          try {
            const rawRes = await liveSocketService.joinLive(liveId);
            const res = Array.isArray(rawRes) ? rawRes[0] : rawRes;

            if (res && res.success === false) {
              const errorMsg = String(res.error || res.message || "").toLowerCase();
              const isAlreadyJoined = errorMsg.includes("already");

              if (res.error === "LIVE_ALREADY_ENDED" || res.error === "LIVE_NOT_FOUND") {
                setIsLiveEnded(true);
                toast.warn(res.message || "This stream is no longer active.");
                return;
              }

              if (!isAlreadyJoined) {
                toast.error(res.message || "Failed to join live stream.");
                return;
              }
            }

            const liveObj = res?.data?.live || res?.live;
            if (liveObj?._id) {
              setActualLiveId(liveObj._id);
            }
            const viewerJoinPoster = extractLivePosterUrl(liveObj);
            if (viewerJoinPoster) {
              persistAndSetPoster(viewerJoinPoster, liveObj?._id || liveId);
            }
            if (liveObj?.title) {
              setStreamTitle(liveObj.title);
            }

            const hostId = liveObj?.host?._id || liveObj?.host;
            if (hostId) {
              setHostUserId(typeof hostId === "string" ? hostId : hostId._id);
            }

            const joinedProducts = liveObj?.products ?? res?.data?.products;
            if (Array.isArray(joinedProducts)) {
              const validViewerJoinProducts = joinedProducts.filter(isValidLiveProduct);
              setSocketProducts(validViewerJoinProducts);
              if (typeof window !== "undefined") {
                const key = `live_products_${liveObj?._id || liveId}`;
                if (validViewerJoinProducts.length > 0) {
                  sessionStorage.setItem(key, JSON.stringify(validViewerJoinProducts));
                } else {
                  sessionStorage.removeItem(key);
                }
              }
            }

            token = res?.data?.token || "";
          } catch (err) {
            console.warn("Viewer socket join error:", err);
          }
        }
        if (token && isMounted && !isHMSConnected && !hmsJoinInProgressRef.current) {
          hmsJoinInProgressRef.current = true;
          try {
            await hmsActions.join({
              userName: resolvedLocalIdentity.name || "Viewer",
              authToken: token,
            });
            // CRITICAL VIEWER RULE: Never publish local media for viewer (cohost handled separately)
            hmsActions.setLocalVideoEnabled(false);
            hmsActions.setLocalAudioEnabled(false);
          } catch (err) {
            console.warn("HMS Viewer Join error:", err);
          } finally {
            hmsJoinInProgressRef.current = false;
          }
        }
      }
    }

    initStreamSession();

    // Socket Event Listeners (registered via service so listeners survive socket reconnects)
    liveSocketService.connect();

    const handleViewerCountUpdated = (rawRes: any) => {
      const res = Array.isArray(rawRes) ? rawRes[0] : rawRes;
      const count = res?.data?.count ?? res?.count;
      if (typeof count === "number") {
        setViewerCount(count);
      }
    };

    const handleLiveEnded = (rawRes?: any) => {
      const res = Array.isArray(rawRes)
        ? typeof rawRes[0] === "string"
          ? rawRes[1]
          : rawRes[0]
        : rawRes;
      const resData = res?.data || res;
      const endedLiveId =
        resData?.liveId ||
        resData?.live?._id ||
        resData?.live?.id ||
        resData?._id ||
        res?.liveId ||
        res?.live?._id ||
        res?._id;

      if (
        endedLiveId &&
        String(endedLiveId) !== String(liveId) &&
        String(endedLiveId) !== String(actualLiveIdRef.current)
      ) {
        return;
      }

      setIsLiveEnded(true);
      isLeaveConfirmedRef.current = true;
      setIsLeaveModalOpen(false);
      setIsCohostProductModalOpen(false);
      setCohostInvite(null);
      toast.info("The live stream has ended.", { toastId: "live-ended-toast" });
      liveSocketService.clearLastHostReconnectArgs();
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("current_host_live_id");
        localStorage.removeItem("current_host_live_id");
        sessionStorage.removeItem(`hms_token_${liveId}`);
        localStorage.removeItem(`hms_token_${liveId}`);
        sessionStorage.removeItem(`host_mic_${liveId}`);
        sessionStorage.removeItem(`host_camera_${liveId}`);
        sessionStorage.removeItem(`live_thumbnail_${liveId}`);
        localStorage.removeItem(`live_thumbnail_${liveId}`);
        sessionStorage.removeItem(`live_messages_${liveId}`);
        sessionStorage.removeItem(`live_viewer_count_${liveId}`);
        sessionStorage.removeItem(`live_title_${liveId}`);
        sessionStorage.removeItem(`live_products_${liveId}`);
        if (actualLiveIdRef.current) {
          sessionStorage.removeItem(`live_products_${actualLiveIdRef.current}`);
        }
        sessionStorage.removeItem("draft_live_stream");
        localStorage.removeItem("draft_live_stream");
      }
      queryClient.invalidateQueries({ queryKey: ["lives"] });
      queryClient.refetchQueries({ queryKey: ["lives"] });
      hmsActions.leave().catch(() => { });

      if (!isHost) {
        router.replace("/");
      }
    };

    const handleHostReconnected = async (...args: any[]) => {
      const session = parseReconnectSessionArgs(args);
      if (!session.isValid) return;

      persistReconnectedSessionState(session, true);

      const streamLiveId = session.liveId || liveId;
      const freshToken = session.token;

      setIsHost(true);
      if (streamLiveId) {
        setActualLiveId(streamLiveId);
        if (!params?.id || params.id !== streamLiveId) {
          router.replace(`/live-stream/${streamLiveId}`);
        }
      }
      if (session.poster) {
        persistAndSetPoster(session.poster, streamLiveId);
      }
      if (session.title) {
        setStreamTitle(session.title);
      }
      if (typeof session.viewerCount === "number") {
        setViewerCount(session.viewerCount);
      }
      if (session.hostId) {
        setHostUserId(session.hostId);
      }
      setSocketProducts(session.products.filter(isValidLiveProduct));

      if (freshToken && !isHMSConnected && !hmsJoinInProgressRef.current) {
        hmsJoinInProgressRef.current = true;
        let joinedRoom = false;
        try {
          await hmsActions.join({
            authToken: freshToken,
            userName: resolvedLocalIdentity.name || "Host",
          });
          joinedRoom = true;
        } catch (e) {
          console.warn(
            "HMS Reconnect rejoin error:",
            e instanceof Error ? e.message : "join failed"
          );
        } finally {
          hmsJoinInProgressRef.current = false;
        }

        if (joinedRoom && isMounted) {
          await applyInitialPublisherMedia(isCameraOn, isMicOn, true, streamLiveId);
        }
      }
    };

    const handleReconnected = async (...args: any[]) => {
      const session = parseReconnectSessionArgs(args);
      if (!session.isValid) return;

      const role = session.role;
      const isCohostRole = role === "co-host" || role === "cohost" || role === "co_host";
      const isHostRole = role === "host" || role === "broadcaster";
      const streamLiveId = session.liveId || liveId;
      const freshToken = session.token;

      if (isHostRole || isCohostRole) {
        persistReconnectedSessionState(session, isHostRole);
      }

      if (streamLiveId) {
        setActualLiveId(streamLiveId);
        if (!params?.id || params.id !== streamLiveId) {
          router.replace(`/live-stream/${streamLiveId}`);
        }
      }

      if (session.poster) {
        persistAndSetPoster(session.poster, streamLiveId);
      }
      if (session.title) {
        setStreamTitle(session.title);
      }
      if (typeof session.viewerCount === "number") {
        setViewerCount(session.viewerCount);
      }
      setSocketProducts(session.products.filter(isValidLiveProduct));

      if (isCohostRole) {
        setIsCohost(true);
        const currentUserId = (user as any)?._id || (user as any)?.id;
        const currentUserName = (user as any)?.name || (user as any)?.username || "Co-Host";
        if (currentUserId) {
          setCohosts((prev) => {
            if (prev.some((c) => c.userId === currentUserId)) return prev;
            return [...prev, { userId: currentUserId, username: currentUserName, role: "cohost", isMuted: false }];
          });
        }
      } else if (isHostRole) {
        setIsHost(true);
      }

      if (freshToken && !isHMSConnected && !hmsJoinInProgressRef.current) {
        hmsJoinInProgressRef.current = true;
        let joinedRoom = false;
        try {
          await hmsActions.join({
            authToken: freshToken,
            userName:
              resolvedLocalIdentity.name ||
              (isHostRole ? "Host" : isCohostRole ? "Co-Host" : "Viewer"),
          });
          joinedRoom = true;
        } catch (e) {
          console.warn(
            "HMS Reconnect error:",
            e instanceof Error ? e.message : "join failed"
          );
        } finally {
          hmsJoinInProgressRef.current = false;
        }

        if (joinedRoom && isMounted) {
          if (isHostRole) {
            await applyInitialPublisherMedia(isCameraOn, isMicOn, true, streamLiveId);
          } else if (isCohostRole) {
            const savedCohostCam =
              typeof window !== "undefined" &&
              sessionStorage.getItem(`cohost_camera_${streamLiveId}`) === "true";
            const savedCohostMic =
              typeof window !== "undefined"
                ? sessionStorage.getItem(`cohost_mic_${streamLiveId}`) !== "false"
                : true;
            await applyInitialPublisherMedia(savedCohostCam, savedCohostMic, false, streamLiveId);
          } else {
            await hmsActions.setLocalVideoEnabled(false).catch(() => {});
            await hmsActions.setLocalAudioEnabled(false).catch(() => {});
          }
        }
      }
    };

    // Co-host event listeners
    const handleCohostInvited = (data: any) => {
      const resData = data?.data || data;
      const resolvedLiveId =
        resData?.liveId ||
        resData?.live?._id ||
        resData?.live?.id ||
        resData?._id ||
        data?.liveId;

      if (resolvedLiveId) {
        setActualLiveId(resolvedLiveId);
      }

      setCohostInvite({
        hostUsername: resData?.hostUsername || resData?.host?.name || resData?.host?.username || "Host",
        liveId: resolvedLiveId || actualLiveId || liveId,
        invitationId: resData?.invitationId,
      });
    };

    const handleCohostAdded = (data: any) => {
      const resData = data?.data || data;
      const cohostEntry = resData?.coHost || resData?.participant || resData;

      const userId =
        cohostEntry?.userId ||
        cohostEntry?.user?._id ||
        cohostEntry?.user?.id ||
        resData?.userId ||
        resData?.user?._id ||
        (!resData?.live && !resData?.title ? cohostEntry?._id : undefined);

      const lookupInfo = userId ? participantsLookupRef.current.get(String(userId)) : undefined;
      const resolvedName =
        cohostEntry?.user?.name ||
        cohostEntry?.username ||
        resData?.username ||
        resData?.user?.name ||
        (!resData?.title ? cohostEntry?.name : undefined) ||
        lookupInfo?.name ||
        "Co-Host";
      const resolvedAvatar =
        cohostEntry?.user?.profileImage ||
        cohostEntry?.profileImage ||
        cohostEntry?.avatar ||
        resData?.profileImage ||
        resData?.user?.profileImage ||
        resData?.avatar ||
        lookupInfo?.avatar;

      toast.success(`${resolvedName} joined as co-host.`);
      if (userId) {
        setCohosts((prev) => {
          const existingIdx = prev.findIndex((c) => String(c.userId) === String(userId));
          if (existingIdx !== -1) {
            const existing = prev[existingIdx];
            const nextName =
              resolvedName !== "Co-Host" ? resolvedName : existing.username;
            const nextAvatar = resolvedAvatar || existing.avatar;
            if (nextName === existing.username && nextAvatar === existing.avatar) {
              return prev;
            }
            const copy = [...prev];
            copy[existingIdx] = { ...existing, username: nextName, avatar: nextAvatar };
            return copy;
          }
          const initialMuted =
            knownCohostMuteByUserIdRef.current.get(String(userId)) ??
            (typeof cohostEntry?.isMuted === "boolean"
              ? cohostEntry.isMuted
              : typeof cohostEntry?.muted === "boolean"
              ? cohostEntry.muted
              : false);
          return [
            ...prev,
            {
              userId: String(userId),
              username: resolvedName,
              role: "cohost",
              isMuted: initialMuted,
              avatar: resolvedAvatar,
            },
          ];
        });

        queryClient.invalidateQueries({ queryKey: liveParticipantsKeys.all });
        refetchParticipantsRef.current?.();

        if (amIHost) {
          // Target the latest connected peer for this userId (handles reconnections where a stale peer is still timing out)
          const matchingPeers = hmsPeersRef.current.filter(
            (p) =>
              !p.isLocal &&
              (String(p.customerUserId) === String(userId) || String(p.id) === String(userId))
          );
          const targetPeer = matchingPeers[matchingPeers.length - 1];
          if (targetPeer) {
            hmsActions
              .changeRoleOfPeer(targetPeer.id, cohostRoleName, true)
              .then(() => { })
              .catch((err) => {
                console.error(`[HMS ROLE] Role change failed:`, err);
              });
          } else {
            setPendingPromotions((prev) => {
              if (prev.includes(String(userId))) return prev;
              return [...prev, String(userId)];
            });
          }
        }
      }
    };

    const handleCohostRejected = (data: any) => {
      toast.info("Co-host invitation was declined.");
      const userId = data?.data?.userId;
      if (userId) {
        setCohosts((prev) => prev.filter((c) => c.userId !== userId));
      }
    };

    const handleCohostRemoved = (data: any) => {
      const resData = data?.data || data;
      const userId = typeof resData === "string" ? resData : resData?.userId || resData?.user?._id || resData?._id;
      if (userId) {
        setCohosts((prev) => prev.filter((c) => String(c.userId) !== String(userId)));
        queryClient.invalidateQueries({ queryKey: liveParticipantsKeys.all });
        refetchParticipantsRef.current?.();
        toast.info("A co-host was removed from the stream.");

        if (amIHost) {
          const matchingPeers = hmsPeersRef.current.filter(
            (p) =>
              !p.isLocal &&
              (String(p.customerUserId) === String(userId) || String(p.id) === String(userId))
          );
          matchingPeers.forEach((peer) => {
            hmsActions
              .changeRoleOfPeer(peer.id, viewerRoleName, true)
              .then(() => { })
              .catch((err) => {
                console.error(`[HMS ROLE] Role change failed for peer ${peer.name}:`, err);
              });
          });
        }
      }
    };

    const applyIncomingMuteUpdate = (rawPayload: any, defaultMuted: boolean) => {
      const unwrapped = Array.isArray(rawPayload)
        ? typeof rawPayload[0] === "string"
          ? rawPayload[1]
          : rawPayload[0]
        : rawPayload;
      const resData = unwrapped?.data || unwrapped;
      if (!resData) return;

      const entry = resData?.coHost || resData?.participant || resData;
      const rawUserId =
        (typeof resData === "string" ? resData : undefined) ||
        entry?.userId ||
        entry?.user?._id ||
        entry?.user?.id ||
        resData?.userId ||
        resData?.user?._id ||
        resData?.user?.id ||
        unwrapped?.userId ||
        (!resData?.live && !resData?.title ? entry?._id : undefined);

      if (!rawUserId) return;
      const targetUserId = String(rawUserId);

      const explicitMute =
        typeof resData?.mute === "boolean"
          ? resData.mute
          : typeof resData?.isMuted === "boolean"
          ? resData.isMuted
          : typeof resData?.muted === "boolean"
          ? resData.muted
          : typeof entry?.isMuted === "boolean"
          ? entry.isMuted
          : typeof entry?.muted === "boolean"
          ? entry.muted
          : typeof unwrapped?.mute === "boolean"
          ? unwrapped.mute
          : typeof unwrapped?.isMuted === "boolean"
          ? unwrapped.isMuted
          : defaultMuted;

      knownCohostMuteByUserIdRef.current.set(targetUserId, explicitMute);

      setCohosts((prev) => {
        let updated = false;
        const next = prev.map((c) => {
          if (String(c.userId) === targetUserId) {
            if (c.isMuted !== explicitMute) {
              updated = true;
              return { ...c, isMuted: explicitMute };
            }
          }
          return c;
        });
        return updated ? next : prev;
      });

      // If this client is the targeted co-host (e.g. muted remotely by host), sync local mic state
      const myUserId = String(
        resolvedLocalIdentity.id || localPeer?.customerUserId || ""
      );
      if (
        myUserId &&
        myUserId === targetUserId &&
        !amIHost &&
        !micToggleRunningRef.current &&
        explicitMute
      ) {
        desiredMicStateRef.current = false;
        appliedMicStateRef.current = false;
        setIsMicOn(false);
        persistLocalMicState(false, false, actualLiveIdRef.current || liveId);
        hmsActions.setLocalAudioEnabled(false).catch(() => {});
      }
    };

    const handleCohostMuted = (data: any) => applyIncomingMuteUpdate(data, true);
    const handleCohostUnmuted = (data: any) => applyIncomingMuteUpdate(data, false);

    const getProductId = (p: any): string => {
      return resolveProductId(p);
    };

    const handleProductAdded = (data: any) => {
      console.log("Socket event: product added received", data);
      const payload = Array.isArray(data) ? (typeof data[0] === "string" ? data[1] : data[0]) : data;
      const resData = payload?.data || payload;

      const incomingList =
        resData?.products ||
        resData?.live?.products ||
        payload?.live?.products ||
        payload?.products ||
        resData?.addedProducts ||
        payload?.addedProducts ||
        resData?.items ||
        payload?.items ||
        resData?.productIds ||
        payload?.productIds ||
        (Array.isArray(resData) ? resData : undefined) ||
        (Array.isArray(payload) ? payload : undefined);

      const singleItem =
        resData?.product ||
        payload?.product ||
        resData?.addedProduct ||
        payload?.addedProduct;

      const prodsToMerge: any[] = Array.isArray(incomingList)
        ? incomingList
        : singleItem
          ? [singleItem]
          : [];

      if (prodsToMerge.length > 0) {
        const validProdsToMerge = prodsToMerge.filter(isValidLiveProduct);
        toast.info("New products added to the live stream!");
        if (validProdsToMerge.length > 0) {
          hasRealtimeProductMutationRef.current = true;
          setSocketProducts((prev) => {
            const mergedMap = new Map<string, any>();
            prev.filter(isValidLiveProduct).forEach((item) => {
              const id = resolveProductId(item);
              if (id) mergedMap.set(id, item);
            });

            validProdsToMerge.forEach((item, index) => {
              const id = resolveProductId(item);
              if (id) {
                const existing = mergedMap.get(id);
                if (existing && typeof existing === "object" && typeof item === "object") {
                  mergedMap.set(id, { ...existing, ...item });
                } else {
                  mergedMap.set(id, item);
                }
              } else {
                mergedMap.set(`added-${Date.now()}-${index}`, item);
              }
            });

            const updated = Array.from(mergedMap.values());
            if (typeof window !== "undefined" && actualLiveId) {
              sessionStorage.setItem(`live_products_${actualLiveId}`, JSON.stringify(updated));
            }
            return updated;
          });
        }
        // Always refresh /lives query so populated product data stays in sync with the API
        queryClient.invalidateQueries({ queryKey: ["lives"] });
        refetch();
      }
    };

    const handleProductRemoved = (data: any) => {
      console.log("Socket event: product removed received", data);
      const payload = Array.isArray(data) ? (typeof data[0] === "string" ? data[1] : data[0]) : data;
      const resData = payload?.data || payload;
      const prods = resData?.products || payload?.products;
      const removedId =
        resData?.productId ||
        payload?.productId ||
        resData?.id ||
        payload?.id;
      const removedIds: string[] =
        resData?.productIds ||
        payload?.productIds ||
        (Array.isArray(prods) ? prods.map(resolveProductId).filter(Boolean) : []) ||
        (removedId ? [removedId] : []);

      if (removedIds.length > 0) {
        hasRealtimeProductMutationRef.current = true;
        setSocketProducts((prev) => {
          const updated = prev
            .filter(isValidLiveProduct)
            .filter((p: any) => {
              const pId = resolveProductId(p);
              return !removedIds.includes(pId);
            });
          if (typeof window !== "undefined" && actualLiveId) {
            if (updated.length > 0) {
              sessionStorage.setItem(`live_products_${actualLiveId}`, JSON.stringify(updated));
            } else {
              sessionStorage.removeItem(`live_products_${actualLiveId}`);
            }
          }
          return updated;
        });
        queryClient.invalidateQueries({ queryKey: ["lives"] });
        refetch();
      }
    };

    liveSocketService.on("live:viewer-count-updated", handleViewerCountUpdated);
    liveSocketService.on("live:ended", handleLiveEnded);
    liveSocketService.on("live:host-reconnected", handleHostReconnected);
    liveSocketService.on("live:reconnected", handleReconnected);
    liveSocketService.on("live:viewer-reconnected", handleReconnected);
    liveSocketService.on("live:cohost-invited", handleCohostInvited);
    liveSocketService.on("live:cohost-added", handleCohostAdded);
    liveSocketService.on("live:cohost-rejected", handleCohostRejected);
    liveSocketService.on("live:cohost-removed", handleCohostRemoved);
    liveSocketService.on("live:cohost-left", handleCohostRemoved);
    liveSocketService.on("live:user-left", handleCohostRemoved);
    liveSocketService.on("live:participant-left", handleCohostRemoved);
    liveSocketService.on("live:cohost-muted", handleCohostMuted);
    liveSocketService.on("live:cohost-unmuted", handleCohostUnmuted);
    liveSocketService.on("live:self-muted", handleCohostMuted);
    liveSocketService.on("live:self-unmuted", handleCohostUnmuted);
    liveSocketService.on("live:self-mute", handleCohostMuted);
    liveSocketService.on("live:participant-muted", handleCohostMuted);
    liveSocketService.on("live:participant-unmuted", handleCohostUnmuted);
    liveSocketService.on("live:products-added", handleProductAdded);
    liveSocketService.on("live:products-updated", handleProductAdded);
    liveSocketService.on("live:product-added", handleProductAdded);
    liveSocketService.on("live:product-updated", handleProductAdded);
    liveSocketService.on("live:cohost-products-added", handleProductAdded);
    liveSocketService.on("live:cohost-product-added", handleProductAdded);
    liveSocketService.on("live:products", handleProductAdded);
    liveSocketService.on("live:add-products", handleProductAdded);
    liveSocketService.on("live:products-removed", handleProductRemoved);
    liveSocketService.on("live:product-removed", handleProductRemoved);

    return () => {
      isMounted = false;
      liveSocketService.off("live:viewer-count-updated", handleViewerCountUpdated);
      liveSocketService.off("live:ended", handleLiveEnded);
      liveSocketService.off("live:host-reconnected", handleHostReconnected);
      liveSocketService.off("live:reconnected", handleReconnected);
      liveSocketService.off("live:viewer-reconnected", handleReconnected);
      liveSocketService.off("live:cohost-invited", handleCohostInvited);
      liveSocketService.off("live:cohost-added", handleCohostAdded);
      liveSocketService.off("live:cohost-rejected", handleCohostRejected);
      liveSocketService.off("live:cohost-removed", handleCohostRemoved);
      liveSocketService.off("live:cohost-left", handleCohostRemoved);
      liveSocketService.off("live:user-left", handleCohostRemoved);
      liveSocketService.off("live:participant-left", handleCohostRemoved);
      liveSocketService.off("live:cohost-muted", handleCohostMuted);
      liveSocketService.off("live:cohost-unmuted", handleCohostUnmuted);
      liveSocketService.off("live:self-muted", handleCohostMuted);
      liveSocketService.off("live:self-unmuted", handleCohostUnmuted);
      liveSocketService.off("live:self-mute", handleCohostMuted);
      liveSocketService.off("live:participant-muted", handleCohostMuted);
      liveSocketService.off("live:participant-unmuted", handleCohostUnmuted);
      liveSocketService.off("live:products-added", handleProductAdded);
      liveSocketService.off("live:products-updated", handleProductAdded);
      liveSocketService.off("live:product-added", handleProductAdded);
      liveSocketService.off("live:product-updated", handleProductAdded);
      liveSocketService.off("live:cohost-products-added", handleProductAdded);
      liveSocketService.off("live:cohost-product-added", handleProductAdded);
      liveSocketService.off("live:products", handleProductAdded);
      liveSocketService.off("live:add-products", handleProductAdded);
      liveSocketService.off("live:products-removed", handleProductRemoved);
      liveSocketService.off("live:product-removed", handleProductRemoved);
    };
  }, [liveId, isHost, amIHost, isHMSConnected, hmsActions]);

  // Host-only observer to change roles of peers that accepted co-host invitations
  useEffect(() => {
    if (!amIHost || !isHMSConnected || pendingPromotions.length === 0) return;

    const promotedUserIds: string[] = [];

    pendingPromotions.forEach((userId) => {
      // Find the latest connected peer in the room matching the user's ID
      const matchingPeers = hmsPeers.filter(
        (p) =>
          !p.isLocal &&
          (String(p.customerUserId) === String(userId) || String(p.id) === String(userId))
      );
      const peer = matchingPeers[matchingPeers.length - 1];
      if (peer) {
        const normalizedRole = peer.roleName?.toLowerCase() || "";
        if (normalizedRole === "co-host" || normalizedRole === "cohost" || normalizedRole === "co_host") {
          promotedUserIds.push(userId);
          return;
        }

        hmsActions
          .changeRoleOfPeer(peer.id, cohostRoleName, true)
          .then(() => { })
          .catch((err) => {
            console.error(`[HMS ROLE] Role change failed for peer ${peer.name}:`, err);
          });

        promotedUserIds.push(userId);
      }
    });

    if (promotedUserIds.length > 0) {
      setPendingPromotions((prev) => prev.filter((id) => !promotedUserIds.includes(id)));
    }
  }, [hmsPeers, pendingPromotions, amIHost, isHMSConnected, hmsActions]);

  // Keep track of cohost connection statuses in the 100ms room
  const cohostStatusRef = useRef<{
    [userId: string]: {
      addedAt: number;
      hasJoined100ms: boolean;
      lastSeenIn100ms: number;
    };
  }>({});

  // Sync cohosts list with local status tracking ref
  useEffect(() => {
    const now = Date.now();
    const currentStatus = cohostStatusRef.current;

    cohosts.forEach((c) => {
      if (!currentStatus[c.userId]) {
        currentStatus[c.userId] = {
          addedAt: now,
          hasJoined100ms: false,
          lastSeenIn100ms: now,
        };
      }
    });

    Object.keys(currentStatus).forEach((userId) => {
      if (!cohosts.some((c) => c.userId === userId)) {
        delete currentStatus[userId];
      }
    });
  }, [cohosts]);

  // Host-only effect to cleanup stale or disconnected cohosts
  useEffect(() => {
    if (!amIHost) return;

    const timer = setInterval(() => {
      const currentStatus = cohostStatusRef.current;
      const now = Date.now();

      cohosts.forEach((cohost) => {
        const status = currentStatus[cohost.userId];
        if (!status) return;

        const isPresentIn100ms = hmsPeers.some(
          (p) =>
            p.customerUserId === cohost.userId ||
            p.id === cohost.userId ||
            (cohost.username && p.name && cohost.username.toLowerCase() === p.name.toLowerCase())
        );

        if (isPresentIn100ms) {
          status.hasJoined100ms = true;
          status.lastSeenIn100ms = now;
        } else {
          // If they joined previously and left 100ms, immediately remove them from cohosts
          if (status.hasJoined100ms) {
            setCohosts((prev) => prev.filter((c) => c.userId !== cohost.userId));
            liveSocketService.kickCohost(liveId, cohost.userId).catch(() => { });
          } else {
            // Never joined 100ms within 10 seconds -> cleanup
            if (now - status.addedAt > 10000) {
              setCohosts((prev) => prev.filter((c) => c.userId !== cohost.userId));
              liveSocketService.kickCohost(liveId, cohost.userId).catch(() => { });
            }
          }
        }
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [hmsPeers, cohosts, amIHost, liveId]);

  // Sync remote co-host 100ms WebRTC audio track mute/unmute transitions into cohosts state in real time
  useEffect(() => {
    if (!isHMSConnected || hmsPeers.length === 0) return;

    const prevAudioStates = prevRemoteAudioEnabledRef.current;
    const activeTrackKeys = new Set<string>();
    const muteUpdates = new Map<string, boolean>();

    hmsPeers.forEach((peer) => {
      if (peer.isLocal) return;
      const role = (peer.roleName || "").trim().toLowerCase();
      const isPeerCohost =
        role === "co-host" || role === "cohost" || role === "co_host";
      const peerUserId = String(peer.customerUserId || peer.id || "").trim();
      if (!peerUserId) return;
      if (
        !isPeerCohost &&
        !cohosts.some((c) => String(c.userId) === peerUserId)
      ) {
        return;
      }

      if (!peer.audioTrack) return;
      const track = (tracksMap as Record<string, any>)[peer.audioTrack];
      if (!track || typeof track.enabled !== "boolean") return;

      const trackKey = `${peer.id}:${peer.audioTrack}`;
      activeTrackKeys.add(trackKey);

      if (prevAudioStates[trackKey] !== track.enabled) {
        prevAudioStates[trackKey] = track.enabled;
        muteUpdates.set(peerUserId, !track.enabled);
      }
    });

    Object.keys(prevAudioStates).forEach((key) => {
      if (!activeTrackKeys.has(key)) {
        delete prevAudioStates[key];
      }
    });

    if (muteUpdates.size > 0) {
      muteUpdates.forEach((isMuted, uid) => {
        knownCohostMuteByUserIdRef.current.set(uid, isMuted);
      });

      setCohosts((prev) => {
        let changed = false;
        const next = prev.map((c) => {
          const nextMuted = muteUpdates.get(String(c.userId));
          if (typeof nextMuted === "boolean" && c.isMuted !== nextMuted) {
            changed = true;
            return { ...c, isMuted: nextMuted };
          }
          return c;
        });
        return changed ? next : prev;
      });
    }
  }, [isHMSConnected, hmsPeers, tracksMap, cohosts]);

  // Observer for local peer role change inside the 100ms room
  useEffect(() => {
    if (!localPeer?.roleName) return;

    const currentRole = localPeer.roleName.toLowerCase();
    const isCohostRole = currentRole === "co-host" || currentRole === "cohost" || currentRole === "co_host";
    const hasLocalAudioTrackReady = Boolean(
      localPeerAudioTrack?.id || localPeer?.audioTrack
    );

    if (isCohostRole) {
      setIsCohost(true);
      // Wait until 100ms has created the co-host's local audio track before enabling media
      // so setLocalAudioEnabled is never dropped as a silent no-op during role promotion
      if (!hasInitializedCohostMediaRef.current && hasLocalAudioTrackReady) {
        hasInitializedCohostMediaRef.current = true;
        const initCohostMedia = async () => {
          // Default camera OFF when co-host first joins; preserve only if explicitly turned ON in this session
          const targetId = actualLiveIdRef.current || liveId;
          const savedCam =
            typeof window !== "undefined" &&
            (sessionStorage.getItem(`cohost_camera_${targetId}`) === "true" ||
              sessionStorage.getItem(`cohost_camera_${liveId}`) === "true");
          const savedMic =
            typeof window !== "undefined"
              ? sessionStorage.getItem(`cohost_mic_${targetId}`) !== "false" &&
                sessionStorage.getItem(`cohost_mic_${liveId}`) !== "false"
              : true;

          await applyInitialPublisherMedia(savedCam, savedMic, false, targetId);
        };

        void initCohostMedia();
      }
    } else if (currentRole === viewerRoleName.toLowerCase()) {
      hasInitializedCohostMediaRef.current = false;
      const disableMedia = async () => {
        try {
          setIsCohost(false);
          setIsCohostProductModalOpen(false);
          if (typeof window !== "undefined") {
            const targetId = actualLiveIdRef.current || liveId;
            sessionStorage.removeItem(`cohost_camera_${liveId}`);
            sessionStorage.removeItem(`cohost_camera_${targetId}`);
            sessionStorage.removeItem(`cohost_mic_${liveId}`);
            sessionStorage.removeItem(`cohost_mic_${targetId}`);
          }

          pendingCameraEnableAfterGrantRef.current = false;
          desiredMicStateRef.current = false;
          appliedMicStateRef.current = false;
          setIsCameraOn(false);
          setIsMicOn(false);

          await cleanupFallbackAuxVideoTrack();
          await hmsActions.setLocalVideoEnabled(false);
          await hmsActions.setLocalAudioEnabled(false);
        } catch (error) {
          console.error("[100ms Role Observer] Failed to disable local media publishing:", error);
        }
      };

      void disableMedia();
    }
  }, [localPeer?.roleName, localPeer?.audioTrack, localPeerAudioTrack?.id, hmsActions, viewerRoleName, liveId]);

  const handleConfirmEndLive = async () => {
    try {
      setIsEndingStream(true);
      isLeaveConfirmedRef.current = true;
      const targetLiveId = actualLiveId || liveId;
      try {
        await hmsActions.leave();
      } catch (e) {
        console.warn("HMS leave error:", e);
      }
      await liveSocketService.endLive(targetLiveId);
      if (typeof window !== "undefined") {
        sessionStorage.removeItem("current_host_live_id");
        localStorage.removeItem("current_host_live_id");
        sessionStorage.removeItem(`hms_token_${liveId}`);
        localStorage.removeItem(`hms_token_${liveId}`);
        sessionStorage.removeItem(`hms_token_${targetLiveId}`);
        localStorage.removeItem(`hms_token_${targetLiveId}`);
        sessionStorage.removeItem(`host_mic_${liveId}`);
        sessionStorage.removeItem(`host_camera_${liveId}`);
        sessionStorage.removeItem(`live_thumbnail_${liveId}`);
        localStorage.removeItem(`live_thumbnail_${liveId}`);
        sessionStorage.removeItem(`live_thumbnail_${targetLiveId}`);
        localStorage.removeItem(`live_thumbnail_${targetLiveId}`);
        sessionStorage.removeItem(`live_messages_${liveId}`);
        sessionStorage.removeItem(`live_messages_${targetLiveId}`);
        sessionStorage.removeItem(`live_viewer_count_${liveId}`);
        sessionStorage.removeItem(`live_viewer_count_${targetLiveId}`);
        sessionStorage.removeItem(`live_title_${liveId}`);
        sessionStorage.removeItem(`live_title_${targetLiveId}`);
        sessionStorage.removeItem(`live_room_id_${liveId}`);
        sessionStorage.removeItem(`live_room_id_${targetLiveId}`);
        sessionStorage.removeItem(`live_products_${liveId}`);
        sessionStorage.removeItem(`live_products_${targetLiveId}`);
        sessionStorage.removeItem("draft_live_stream");
        localStorage.removeItem("draft_live_stream");
      }
      queryClient.invalidateQueries({ queryKey: ["lives"] });
      queryClient.refetchQueries({ queryKey: ["lives"] });
      setIsEndModalOpen(false);
      setIsLiveEnded(true);
      router.replace("/");
    } catch (error: any) {
      isLeaveConfirmedRef.current = false;
      console.error("Failed to end live stream:", error);
      toast.error(error?.message || "Failed to end live stream.");
    } finally {
      setIsEndingStream(false);
    }
  };

  const handleAddToCart = (product: LiveProductItem) => {
    if (!user) {
      toast.error("You must be logged in to add products to your cart.");
      return;
    }
    setSelectedProduct(product);
    setShowDeliveryModal(true);
  };

  const handleSelectFulfillment = async (method: { selfPickup: boolean; delivery: boolean }) => {
    if (!selectedProduct) return;
    const productId = selectedProduct.id;
    if (!productId) return;

    try {
      // API call: BaseUrl/users/cart-products/:id (POST)
      const res = await axiosInstance.post(`/users/cart-product/${productId}`, {
        fulfillmentMethod: method,
      });
      markProductAsAdded(productId);
      const successMessage = res.data?.message || `Added "${selectedProduct.title}" to cart!`;
      toast.success(successMessage, {
        icon: () => <span aria-hidden="true">✓</span>,
      });
    } catch (error: any) {
      console.error("Add to cart error:", error);
      const errorMsg =
        error?.response?.data?.message ||
        error?.message ||
        "Failed to add product to cart.";
      const responseDetails = JSON.stringify(error?.response?.data ?? error);
      if (/already added to cart|already in cart/i.test(`${errorMsg} ${responseDetails}`)) {
        markProductAsAdded(productId);
        toast.success("Product already added to cart.", {
          icon: () => <span aria-hidden="true">✓</span>,
        });
        return;
      }
      toast.error(errorMsg);
    } finally {
      setShowDeliveryModal(false);
      setSelectedProduct(null);
    }
  };

  // Intercept browser back button for both Host (End Stream modal) and Viewers (Leave Room modal)
  useEffect(() => {
    if (isLiveEnded) return;

    if (typeof window !== "undefined") {
      if (!hasPushedHistoryGuardRef.current) {
        window.history.pushState({ liveRoom: true }, "", window.location.href);
        hasPushedHistoryGuardRef.current = true;
      }

      const handlePopState = () => {
        if (!isLeaveConfirmedRef.current) {
          window.history.pushState({ liveRoom: true }, "", window.location.href);
          if (isHost || amIHost) {
            setIsEndModalOpen(true);
          } else {
            setIsLeaveModalOpen(true);
          }
        }
      };

      window.addEventListener("popstate", handlePopState);
      return () => {
        window.removeEventListener("popstate", handlePopState);
      };
    }
  }, [isHost, amIHost, isLiveEnded]);

  // Automatically leave room when the tab/window is closed
  useEffect(() => {
    const handleBeforeUnload = () => {
      if (liveId && !isHost) {
        liveSocketService.leaveLive(liveId);
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [liveId, isHost]);

  const handleConfirmLeaveLive = async () => {
    try {
      setIsLeavingStream(true);
      isLeaveConfirmedRef.current = true;
      const currentUserId =
        user?._id ||
        (user?.id ? String(user.id) : undefined) ||
        localPeer?.customerUserId;
      if (isCohost && currentUserId) {
        try {
          await liveSocketService.kickCohost(liveId, currentUserId);
        } catch (err) {
          console.warn("Failed to remove co-host state on leave:", err);
        }
      }
      try {
        await hmsActions.leave();
      } catch (e) {
        console.warn("HMS leave error:", e);
      }
      await liveSocketService.leaveLive(liveId);
      if (typeof window !== "undefined") {
        sessionStorage.removeItem(`live_products_${liveId}`);
        if (actualLiveId) {
          sessionStorage.removeItem(`live_products_${actualLiveId}`);
        }
      }
      queryClient.invalidateQueries({ queryKey: ["lives"] });
      queryClient.refetchQueries({ queryKey: ["lives"] });
      toast.info("You left the live stream.");
      setIsLeaveModalOpen(false);
      router.push("/");
    } catch (error: any) {
      console.error("Error leaving live stream:", error);
      setIsLeaveModalOpen(false);
      router.push("/");
    } finally {
      setIsLeavingStream(false);
    }
  };

  const handleShareStream = () => {
    setIsShareModalOpen(true);
  };

  return (
    <div className="w-full min-h-screen bg-[#0E131E] flex flex-col justify-between select-none">
      {/* Outer Page Title */}
      <header className="w-full py-3 px-6 sm:px-10 bg-[#0E131E] border-b border-white/5">
        <h1 className="text-base sm:text-lg font-bold text-white tracking-tight">
          {isHost ? "Live Broadcast Studio" : "Live Stream Room"}
        </h1>
      </header>

      {/* Main Broadcast Container Card (Matching Screenshot 1:1) */}
      <main className="flex-1 w-full max-w-[1280px] mx-auto px-2 sm:px-6 py-4 sm:py-6">
        <div className="w-full bg-[#111622] border border-white/10 rounded-[24px] overflow-hidden shadow-2xl flex flex-col">
          {/* Header Row Inside Dark Card */}
          <div className="w-full py-2.5 sm:py-3.5 px-3 sm:px-6 bg-[#111622] border-b border-white/10 flex items-center justify-between gap-2">
            {/* Stream Title */}
            <h2 className="text-xs sm:text-base font-bold text-white tracking-tight truncate min-w-0">
              {isHost ? "My Live Broadcast" : "Watching Broadcast"}
            </h2>

            {/* Badges & Actions */}
            <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
              {/* LIVE Tag */}
              <span
                className={`${isLiveEnded ? "bg-gray-600" : "bg-[#FF3B30] animate-pulse"
                  } text-white text-[10px] sm:text-[11px] font-black px-2 sm:px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-md uppercase tracking-wider whitespace-nowrap shrink-0`}
              >
                <HiSignal className="text-xs" /> {isLiveEnded ? "ENDED" : "LIVE"}
              </span>

              {/* Viewer Count Pill */}
              <div className="flex items-center gap-1 bg-white/10 backdrop-blur-md px-2 sm:px-3 py-1 rounded-full text-white text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0">
                <Eye className="w-3 sm:w-3.5 h-3 sm:h-3.5 text-white" />
                <span>
                  {viewerCount >= 1000
                    ? `${(viewerCount / 1000).toFixed(1)}k`
                    : `${viewerCount}`}
                </span>
              </div>

              {/* Invite Co-Host Button (Host Only) */}
              {isHost && !isLiveEnded && (
                <button
                  type="button"
                  onClick={() => {
                    setIsCohostModalOpen(true);
                    queryClient.invalidateQueries({ queryKey: ['live-participants'] });
                  }}
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  title="Invite Co-Host"
                >
                  <UserPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                </button>
              )}

              {/* Add More Products Button (Co-Host Only) */}
              {amICohost && !isLiveEnded && (
                <button
                  type="button"
                  onClick={handleOpenAddCohostProducts}
                  className="bg-[#0098EA] hover:bg-[#0082c9] active:scale-95 text-white text-[11px] sm:text-xs font-bold px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-full shadow-md transition-all cursor-pointer flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0"
                  title="Add Products to Live Stream"
                >
                  <PackagePlus className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">Add Products</span>
                  <span className="sm:hidden">Products</span>
                </button>
              )}

              {/* Share Stream Button */}
              <button
                type="button"
                onClick={handleShareStream}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title="Share Stream"
              >
                <Share2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>

              {/* End Livestream Button (Host Only) */}
              {isHost && !isLiveEnded && (
                <button
                  type="button"
                  onClick={() => setIsEndModalOpen(true)}
                  className="bg-[#FF3B30] hover:bg-red-600 active:scale-95 text-white text-[11px] sm:text-xs font-bold px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-full shadow-md transition-all cursor-pointer whitespace-nowrap shrink-0"
                >
                  End Livestream
                </button>
              )}

              {/* Leave Stream Button (Viewer Only) */}
              {!isHost && (
                <button
                  type="button"
                  onClick={() => setIsLeaveModalOpen(true)}
                  className="bg-gray-700 hover:bg-gray-600 active:scale-95 text-white text-[11px] sm:text-xs font-bold px-2.5 sm:px-4 py-1.5 sm:py-2.5 rounded-full shadow-md transition-all cursor-pointer flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                  <span>Leave Room</span>
                </button>
              )}
            </div>
          </div>

          {/* Main Broadcast & Chat Section (Video & Chat Aligned Side-by-Side) */}
          <div className="w-full flex flex-col lg:flex-row items-stretch  border-b border-white/10 overflow-hidden">
            {/* Main Video Stream */}
            <div className="flex-1 overflow-hidden">
              <LiveVideoGrid
                liveId={actualLiveId || liveId}
                isHost={amIHost}
                isCohost={amICohost}
                hostUserId={hostUserId}
                currentUserId={resolvedLocalIdentity.id}
                currentUserName={resolvedLocalIdentity.name}
                currentUserAvatar={resolvedLocalIdentity.avatar}
                participantProfiles={participantProfiles}
                isMicOn={isMicOn}
                isCameraOn={isCameraOn}
                isMirrored={true}
                cohosts={cohosts}
                isLiveEnded={isLiveEnded}
                posterImage={streamThumbnail}
                thumbnailUrl={streamThumbnail}
                onToggleMic={handleToggleMic}
                onToggleCamera={async () => {
                  if (!amIHost && !amICohost) return;
                  if (isCameraOn) {
                    await disableLocalCamera();
                  } else {
                    await enableLocalCamera();
                  }
                }}
                onCameraError={async (err) => {
                  setIsCameraOn(false);
                  persistLocalCameraState(false, amIHost, actualLiveId);
                  const message = await resolveCameraErrorMessage(err);
                  toast.error(message, {
                    toastId: "camera-permission-error",
                    autoClose: 6000,
                  });
                }}
              />
            </div>

            {/* Right Column: Real-time Audience Chat */}
            <LiveChatPanel
              liveId={liveId}
              isHost={isHost}
              currentUsername={user?.name || user?.username || ""}
              isLiveEnded={isLiveEnded}
            />
          </div>

          {/* Products Showcase Carousel (Visible to Host, Co-host & Viewers) */}
          <LiveProductsCarousel
            products={activeLiveProducts}
            onAddToCart={handleAddToCart}
            addedToCartIds={addedToCartIds}
            isLoading={isLivesLoading}
            isRefreshing={isLivesFetching}
            onRefresh={async () => {
              if (isLivesFetching) return;
              hasRealtimeProductMutationRef.current = false;
              await refetch();
            }}
            showAddToCart={!isHost && !amICohost}
            canAddProducts={amICohost && !isLiveEnded}
            onAddProducts={handleOpenAddCohostProducts}
          />
        </div>
      </main>

      {/* Cohost Management Modal */}
      {isHost && (
        <CohostModal
          isOpen={isCohostModalOpen}
          onClose={() => setIsCohostModalOpen(false)}
          liveId={actualLiveId || liveId}
          cohosts={cohosts}
          onUpdateCohosts={setCohosts}
        />
      )}

      {/* End Stream Confirmation Modal (Host only) */}
      {(isHost || amIHost) && (
        <EndStreamModal
          isOpen={isEndModalOpen}
          onClose={() => setIsEndModalOpen(false)}
          onConfirm={handleConfirmEndLive}
          isEnding={isEndingStream}
        />
      )}

      {/* Leave Stream Confirmation Modal (Viewer only) */}
      {!isHost && (
        <LeaveRoomModal
          isOpen={isLeaveModalOpen}
          onClose={() => setIsLeaveModalOpen(false)}
          onConfirm={handleConfirmLeaveLive}
          isLeaving={isLeavingStream}
        />
      )}

      {/* Share Stream Modal */}
      <ShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        liveId={liveId}
      />

      {/* Cohost Invite Accept/Reject Modal (Viewer only) */}
      {cohostInvite && (
        <CohostInviteModal
          isOpen={!!cohostInvite}
          hostUsername={cohostInvite.hostUsername}
          liveId={cohostInvite.liveId}
          invitationId={cohostInvite.invitationId}
          onAccept={async () => {
            try {
              const rawRes = await liveSocketService.acceptCohost(cohostInvite.liveId, localPeer?.id);
              const res = Array.isArray(rawRes) ? rawRes[0] : rawRes;
 
              const resolvedLiveId =
                res?.data?.live?._id ||
                res?.data?.live?.id ||
                res?.data?.liveId ||
                res?.data?._id ||
                res?.liveId ||
                cohostInvite.liveId ||
                actualLiveId;

              if (resolvedLiveId) {
                setActualLiveId(resolvedLiveId);
              }

              // Ensure every newly joined co-host starts with camera OFF by default
              hasInitializedCohostMediaRef.current = false;
              setIsCameraOn(false);
              if (typeof window !== "undefined") {
                sessionStorage.setItem(`cohost_camera_${liveId}`, "false");
                if (resolvedLiveId) {
                  sessionStorage.setItem(`cohost_camera_${resolvedLiveId}`, "false");
                }
              }

              toast.info("Accepted co-host invitation. Connecting to stream...");
              setCohostProductModalMode("initial");
              setIsCohostProductModalOpen(true);
            } catch (err) {
              toast.error("Failed to accept co-host invitation.");
            } finally {
              setCohostInvite(null);
            }
          }}
          onReject={async () => {
            try {
              await liveSocketService.rejectCohost(cohostInvite.liveId);
              toast.info("You declined the co-host invitation.");
            } catch (err) {
              console.warn("Reject cohost error:", err);
            } finally {
              setCohostInvite(null);
            }
          }}
        />
      )}

      {/* Co-Host Product Selection Modal */}
      <CohostProductSelectModal
        isOpen={isCohostProductModalOpen}
        liveId={actualLiveId || cohostInvite?.liveId || liveId}
        existingProductIds={existingProductIds}
        mode={cohostProductModalMode}
        onClose={() => setIsCohostProductModalOpen(false)}
        onSuccess={(addedProductIds, returnedProducts) => {
          console.log("[Co-Host] Products added to live:", addedProductIds, returnedProducts);
          const validReturned = Array.isArray(returnedProducts)
            ? returnedProducts.filter(isValidLiveProduct)
            : [];
          if (validReturned.length > 0) {
            hasRealtimeProductMutationRef.current = true;
            setSocketProducts((prev) => {
              const map = new Map<string, any>();
              prev.filter(isValidLiveProduct).forEach((item) => {
                const id = resolveProductId(item);
                if (id) map.set(id, item);
              });
              validReturned.forEach((item) => {
                const id = resolveProductId(item);
                if (id) {
                  const existing = map.get(id);
                  if (existing && typeof existing === "object" && typeof item === "object") {
                    map.set(id, { ...existing, ...item });
                  } else {
                    map.set(id, item);
                  }
                }
              });
              const updated = Array.from(map.values());
              if (typeof window !== "undefined") {
                const targetId = actualLiveId || liveId;
                if (targetId) {
                  sessionStorage.setItem(`live_products_${targetId}`, JSON.stringify(updated));
                }
              }
              return updated;
            });
          }
          refetch();
        }}
      />

      <ChooseDeliveryModal
        showPopup={showDeliveryModal}
        handleShowPopup={() => setShowDeliveryModal(false)}
        handleSelectFulfillmentMethod={handleSelectFulfillment}
      />
    </div>
  );
}
