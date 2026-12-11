"use client";

import { useEffect, useRef } from "react";
import { useRouter, usePathname } from "next/navigation";
import Cookies from "js-cookie";
import { toast } from "react-toastify";
import { liveSocketService } from "../services/live-socket.service";
import { isValidLiveProduct } from "@/features/home/api/lives.service";
import { useAuth } from "@/hooks/use-auth";

const INACTIVE_LIVE_STATUSES = new Set([
  "ended",
  "closed",
  "completed",
  "cancelled",
  "canceled",
  "inactive",
]);

export interface ParsedReconnectSession {
  isValid: boolean;
  liveId: string;
  roomId: string;
  token: string;
  hostId: string;
  role: string;
  title: string;
  poster: string;
  viewerCount?: number;
  products: any[];
  messages: any[];
}

const EMPTY_SESSION: ParsedReconnectSession = {
  isValid: false,
  liveId: "",
  roomId: "",
  token: "",
  hostId: "",
  role: "",
  title: "",
  poster: "",
  viewerCount: undefined,
  products: [],
  messages: [],
};

export function parseReconnectSessionArgs(args: any[]): ParsedReconnectSession {
  try {
    if (!args || args.length === 0) return EMPTY_SESSION;

    // Unwrap Socket.IO callback args: supports (payload), ("event", payload), ([payload]), (["event", payload])
    let candidate: any = null;
    for (const arg of args) {
      if (Array.isArray(arg)) {
        const objInArr = arg.find((item) => item && typeof item === "object" && !Array.isArray(item));
        if (objInArr) {
          candidate = objInArr;
          break;
        }
      } else if (arg && typeof arg === "object") {
        candidate = arg;
        break;
      }
    }

    if (!candidate || typeof candidate !== "object") {
      return EMPTY_SESSION;
    }

    const res = candidate;
    const resData =
      res.data && typeof res.data === "object" && !Array.isArray(res.data)
        ? res.data
        : res;

    // Verify reconnect did not explicitly fail
    if (res.success === false || resData.success === false) {
      return EMPTY_SESSION;
    }

    const rawLive =
      resData.live ??
      res.live ??
      resData.data?.live ??
      (resData.title || resData.host || resData.hmsRoomId || resData.products ? resData : null);

    const liveObj = rawLive && typeof rawLive === "object" && !Array.isArray(rawLive) ? rawLive : null;

    // Verify the returned live session is still active
    if (liveObj) {
      const normalizedStatus = String(liveObj.status || "").trim().toLowerCase();
      if (
        (normalizedStatus && INACTIVE_LIVE_STATUSES.has(normalizedStatus)) ||
        liveObj.isEnded === true ||
        liveObj.isActive === false
      ) {
        return EMPTY_SESSION;
      }
    }

    // Prioritize the live document ID (_id / id / liveId) over 100ms roomId
    const liveId = String(
      liveObj?._id ||
        liveObj?.id ||
        liveObj?.liveId ||
        resData?.liveId ||
        res?.liveId ||
        resData?.data?.liveId ||
        (typeof rawLive === "string" ? rawLive : "") ||
        (!res.live && !resData.live ? resData?._id || resData?.id || res?._id || res?.id : "") ||
        resData?.roomId ||
        res?.roomId ||
        resData?.data?.roomId ||
        liveObj?.hmsRoomId ||
        liveObj?.roomId ||
        ""
    ).trim();

    if (!liveId) {
      return EMPTY_SESSION;
    }

    const roomId = String(
      resData?.roomId ||
        res?.roomId ||
        resData?.data?.roomId ||
        liveObj?.hmsRoomId ||
        liveObj?.roomId ||
        ""
    ).trim();

    const token = String(
      resData?.token ||
        res?.token ||
        resData?.data?.token ||
        resData?.hmsToken ||
        res?.hmsToken ||
        liveObj?.token ||
        ""
    ).trim();

    const host = liveObj?.host ?? resData?.host ?? res?.host;
    const hostId = String(
      typeof host === "object" && host !== null
        ? host._id || host.id || ""
        : typeof host === "string"
        ? host
        : ""
    ).trim();

    const role = String(
      resData?.role || res?.role || resData?.data?.role || ""
    )
      .trim()
      .toLowerCase();

    const title = String(liveObj?.title || resData?.title || "").trim();

    const rawPoster =
      liveObj?.posterImage ||
      liveObj?.thumbnail ||
      liveObj?.thumbnailUrl ||
      liveObj?.coverImage ||
      liveObj?.image ||
      "";
    const poster = String(
      typeof rawPoster === "string"
        ? rawPoster
        : typeof rawPoster?.url === "string"
        ? rawPoster.url
        : ""
    ).trim();

    const rawViewerCount =
      liveObj?.viewerCount ??
      resData?.viewerCount ??
      resData?.count ??
      res?.viewerCount;
    const viewerCount =
      typeof rawViewerCount === "number" && !Number.isNaN(rawViewerCount)
        ? rawViewerCount
        : undefined;

    const rawProducts =
      liveObj?.products ?? resData?.products ?? res?.products;
    const products = Array.isArray(rawProducts) ? rawProducts : [];

    const rawMessages =
      liveObj?.messages ??
      liveObj?.chats ??
      liveObj?.chatMessages ??
      resData?.messages ??
      resData?.chats;
    const messages = Array.isArray(rawMessages) ? rawMessages : [];

    return {
      isValid: true,
      liveId,
      roomId,
      token,
      hostId,
      role,
      title,
      poster,
      viewerCount,
      products,
      messages,
    };
  } catch (err) {
    console.warn("Failed to parse live reconnect payload:", err instanceof Error ? err.message : "unknown error");
    return EMPTY_SESSION;
  }
}

export function persistReconnectedSessionState(
  session: ParsedReconnectSession,
  isHostSession: boolean
): void {
  if (typeof window === "undefined" || !session.isValid || !session.liveId) return;

  const { liveId, roomId, token, hostId, title, poster, viewerCount, products, messages } = session;

  // Ensure auth-token cookie is synced from localStorage so Next.js middleware never blocks /live-stream/[id]
  const storedAuthToken = localStorage.getItem("auth-token");
  if (storedAuthToken && !Cookies.get("auth-token")) {
    Cookies.set("auth-token", storedAuthToken, { path: "/" });
  }

  if (isHostSession) {
    sessionStorage.setItem("current_host_live_id", liveId);
    localStorage.setItem("current_host_live_id", liveId);

    // Preserve previous camera/mic toggle state if saved, otherwise default to enabled
    if (sessionStorage.getItem(`host_camera_${liveId}`) === null) {
      sessionStorage.setItem(`host_camera_${liveId}`, "true");
    }
    if (sessionStorage.getItem(`host_mic_${liveId}`) === null) {
      sessionStorage.setItem(`host_mic_${liveId}`, "true");
    }
  }

  if (roomId) {
    sessionStorage.setItem(`live_room_id_${liveId}`, roomId);
  }

  if (token) {
    sessionStorage.setItem(`hms_token_${liveId}`, token);
    localStorage.setItem(`hms_token_${liveId}`, token);
  }

  if (hostId) {
    sessionStorage.setItem(`live_host_id_${liveId}`, hostId);
  }

  if (title) {
    sessionStorage.setItem(`live_title_${liveId}`, title);
  }

  if (typeof viewerCount === "number") {
    sessionStorage.setItem(`live_viewer_count_${liveId}`, String(viewerCount));
  }

  if (poster) {
    try {
      sessionStorage.setItem(`live_thumbnail_${liveId}`, poster);
      localStorage.setItem(`live_thumbnail_${liveId}`, poster);
    } catch {
      // ignore storage quota errors
    }
  }

  const validProducts = products.filter(isValidLiveProduct);
  if (validProducts.length > 0) {
    try {
      sessionStorage.setItem(`live_products_${liveId}`, JSON.stringify(validProducts));
    } catch {
      // ignore storage quota errors
    }
  } else {
    sessionStorage.removeItem(`live_products_${liveId}`);
  }

  if (messages.length > 0) {
    try {
      sessionStorage.setItem(`live_messages_${liveId}`, JSON.stringify(messages));
    } catch {
      // ignore storage quota errors
    }
  }
}

export default function GlobalLiveReconnectListener() {
  const router = useRouter();
  const pathname = usePathname();
  const { isAuthenticated, accessToken, user } = useAuth();

  const routerRef = useRef(router);
  routerRef.current = router;

  const activeNavLockRef = useRef<{ liveId: string; until: number }>({
    liveId: "",
    until: 0,
  });
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const isAlreadyOnTargetLiveRoute = (liveId: string, roomId: string): boolean => {
      if (typeof window === "undefined") return false;
      const currentPath = window.location.pathname.replace(/\/+$/, "");
      if (currentPath === `/live-stream/${liveId}` || currentPath.endsWith(`/${liveId}`)) {
        return true;
      }
      if (roomId && (currentPath === `/live-stream/${roomId}` || currentPath.endsWith(`/${roomId}`))) {
        return true;
      }
      return false;
    };

    const navigateToStudio = (session: ParsedReconnectSession, isHostSession: boolean) => {
      if (!session.isValid || !session.liveId) return;

      persistReconnectedSessionState(session, isHostSession);

      // Skip navigation if already inside this live stream studio
      if (isAlreadyOnTargetLiveRoute(session.liveId, session.roomId)) {
        return;
      }

      const now = Date.now();
      if (
        activeNavLockRef.current.liveId === session.liveId &&
        now < activeNavLockRef.current.until
      ) {
        return;
      }

      activeNavLockRef.current = {
        liveId: session.liveId,
        until: now + 3500,
      };

      const targetPath = `/live-stream/${session.liveId}`;

      toast.success("Reconnected to your active live stream!", {
        toastId: `live-reconnect-${session.liveId}`,
      });

      routerRef.current.replace(targetPath);

      // Verify arrival in case an in-flight auth/login redirect raced with router.replace
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
      }
      retryTimerRef.current = setTimeout(() => {
        if (
          typeof window !== "undefined" &&
          !isAlreadyOnTargetLiveRoute(session.liveId, session.roomId)
        ) {
          routerRef.current.replace(targetPath);
        }
      }, 450);
    };

    const handleHostReconnected = (...args: any[]) => {
      const session = parseReconnectSessionArgs(args);
      if (!session.isValid) {
        return;
      }
      navigateToStudio(session, true);
    };

    const handleReconnected = (...args: any[]) => {
      const session = parseReconnectSessionArgs(args);
      if (!session.isValid) {
        return;
      }

      const isHostRole = session.role === "host" || session.role === "broadcaster";
      const isCohostRole =
        session.role === "co-host" ||
        session.role === "cohost" ||
        session.role === "co_host";

      // Do not auto-redirect normal viewers
      if (!isHostRole && !isCohostRole) {
        return;
      }

      navigateToStudio(session, isHostRole);
    };

    // Register persistent listeners on the singleton service BEFORE connecting
    liveSocketService.on("live:host-reconnected", handleHostReconnected);
    liveSocketService.on("live:reconnected", handleReconnected);

    liveSocketService.connect();

    // Replay buffered reconnect payload if it fired before this listener subscribed
    const bufferedArgs = liveSocketService.getLastHostReconnectArgs();
    if (bufferedArgs) {
      handleHostReconnected(...bufferedArgs);
    }

    return () => {
      liveSocketService.off("live:host-reconnected", handleHostReconnected);
      liveSocketService.off("live:reconnected", handleReconnected);
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [isAuthenticated, accessToken, user, pathname]);

  return null;
}
