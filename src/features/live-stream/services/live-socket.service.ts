import { io, Socket } from "socket.io-client";
import jsCookie from "js-cookie";

export interface SocketAckResponse<T = any> {
  success: boolean;
  message: string;
  data?: T;
  error?: string;
}

type SocketEventHandler = (...args: any[]) => void;

class LiveSocketService {
  private socket: Socket | null = null;
  private isConnecting = false;
  private currentToken: string | null = null;
  private listeners = new Map<string, Set<SocketEventHandler>>();
  private lastHostReconnectArgs: any[] | null = null;

  private resolveAuthToken(): string {
    const cookieToken = jsCookie.get("auth-token");
    if (cookieToken && cookieToken.trim()) return cookieToken.trim();

    if (typeof window !== "undefined") {
      const storageToken = localStorage.getItem("auth-token");
      if (storageToken && storageToken.trim()) return storageToken.trim();

      try {
        const userStr = localStorage.getItem("user") || localStorage.getItem("auth-user");
        const parsedToken = userStr ? JSON.parse(userStr)?.token : "";
        if (typeof parsedToken === "string" && parsedToken.trim()) {
          return parsedToken.trim();
        }
      } catch {
        // ignore malformed user JSON
      }
    }

    return "";
  }

  private bindRegisteredListeners(targetSocket: Socket): void {
    this.listeners.forEach((handlers, event) => {
      handlers.forEach((handler) => {
        targetSocket.off(event, handler);
        targetSocket.on(event, handler);
      });
    });
  }

  public on(event: string, handler: SocketEventHandler): void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler);

    if (this.socket) {
      this.socket.off(event, handler);
      this.socket.on(event, handler);
    }
  }

  public off(event: string, handler: SocketEventHandler): void {
    const set = this.listeners.get(event);
    if (set) {
      set.delete(handler);
      if (set.size === 0) {
        this.listeners.delete(event);
      }
    }

    if (this.socket) {
      this.socket.off(event, handler);
    }
  }

  public getLastHostReconnectArgs(): any[] | null {
    return this.lastHostReconnectArgs;
  }

  public clearLastHostReconnectArgs(): void {
    this.lastHostReconnectArgs = null;
  }

  public connect(): Socket {
    const token = this.resolveAuthToken();

    // Keep auth-token cookie synced with localStorage so Next.js route middleware allows /live-stream/*
    if (token && typeof window !== "undefined" && !jsCookie.get("auth-token")) {
      jsCookie.set("auth-token", token, { path: "/" });
    }

    // If socket exists and auth token changed to a different value, replace the socket cleanly
    if (this.socket && this.currentToken !== token) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
      this.isConnecting = false;
      if (!token) {
        this.lastHostReconnectArgs = null;
      }
    }

    // Reuse existing socket instance so active event listeners are never orphaned
    if (this.socket) {
      this.bindRegisteredListeners(this.socket);
      if (!this.socket.connected && !this.isConnecting && token) {
        this.isConnecting = true;
        this.socket.auth = { token };
        this.socket.connect();
      }
      return this.socket;
    }

    this.currentToken = token;
    this.isConnecting = Boolean(token);

    const baseUrl =
      (typeof import.meta !== "undefined" && (import.meta as any).env?.VITE_BASE_URL) ||
      (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_BASE_URL) ||
      "https://dev.markettoll.com";

    // Extract origin URL for Socket.IO connection
    let socketUrl = baseUrl;
    try {
      const parsed = new URL(baseUrl);
      socketUrl = parsed.origin;
    } catch {
      // keep fallback baseUrl
    }

    const socket = io(socketUrl, {
      auth: { token },
      transports: ["websocket", "polling"],
      autoConnect: false,
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
    });

    this.socket = socket;

    // Capture host reconnect events before opening connection so early handshake pushes are never missed
    socket.on("live:host-reconnected", (...args: any[]) => {
      this.lastHostReconnectArgs = args;
    });

    socket.on("live:ended", () => {
      this.lastHostReconnectArgs = null;
    });

    socket.on("connect", () => {
      this.isConnecting = false;
    });

    socket.on("connect_error", (error) => {
      console.warn("Live Socket connection error:", error.message);
      this.isConnecting = false;
    });

    socket.on("disconnect", () => {
      this.isConnecting = false;
    });

    // Attach all persistent listeners BEFORE opening the transport connection
    this.bindRegisteredListeners(socket);

    if (token) {
      socket.connect();
    }

    return socket;
  }

  public getSocket(): Socket | null {
    return this.socket;
  }

  public disconnect(): void {
    this.lastHostReconnectArgs = null;
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
      this.currentToken = null;
      this.isConnecting = false;
    }
  }

  // Helper method for emitting with ACK promise
  public async emitWithAck<T = any>(event: string, payload: any): Promise<SocketAckResponse<T>> {
    const socket = this.connect();

    // If socket is establishing connection, wait up to 2.5s for connect event
    if (!socket.connected) {
      await new Promise<void>((resolve) => {
        let timer: NodeJS.Timeout;
        const onConnect = () => {
          clearTimeout(timer);
          socket.off("connect", onConnect);
          resolve();
        };
        socket.on("connect", onConnect);
        timer = setTimeout(() => {
          socket.off("connect", onConnect);
          resolve();
        }, 2500);
      });
    }

    if (!socket.connected) {
      console.warn(`Socket server offline/unreachable for event: ${event}`);
      return {
        success: false,
        message: "Socket server unavailable. Please check your connection.",
        error: "SOCKET_DISCONNECTED",
      };
    }

    return new Promise((resolve) => {
      const ackTimeout = setTimeout(() => {
        console.warn(`Socket ACK timeout for ${event}`);
        resolve({
          success: false,
          message: `Request timeout for ${event}. Please try again.`,
          error: "ACK_TIMEOUT",
        });
      }, 7000);

      socket.emit(event, payload, (response: SocketAckResponse<T>) => {
        clearTimeout(ackTimeout);
        if (response && response.success === false) {
          console.warn(`Socket error response on ${event}:`, response.error || response.message);
        }
        resolve(
          response || {
            success: false,
            message: `${event} failed to receive server response`,
            error: "NO_RESPONSE",
          }
        );
      });
    });
  }

  // 1. live:create
  public createLive(data: {
    title: string;
    description?: string;
    thumbnail?: string;
    category?: string;
    products?: string[];
    tags?: string[];
    visibility?: string;
  }) {
    const trimmedCategory = data.category?.trim() || "";
    const trimmedDescription = data.description?.trim() || "";
    const trimmedThumbnail = data.thumbnail?.trim() || "";

    return this.emitWithAck("live:create", {
      title: data.title.trim(),
      products: data.products || [],
      ...(trimmedCategory ? { category: trimmedCategory } : {}),
      ...(trimmedDescription ? { description: trimmedDescription } : {}),
      ...(trimmedThumbnail ? { thumbnail: trimmedThumbnail } : {}),
      ...(data.tags ? { tags: data.tags } : {}),
      ...(data.visibility ? { visibility: data.visibility } : {}),
    });
  }

  // 2. live:join
  public joinLive(liveId: string) {
    return this.emitWithAck("live:join", { liveId });
  }

  // 3. live:leave
  public leaveLive(liveId: string) {
    this.clearLastHostReconnectArgs();
    return this.emitWithAck("live:leave", { liveId });
  }

  // 4. live:invite-cohost
  public inviteCohost(liveId: string, userId: string) {
    return this.emitWithAck("live:invite-cohost", { liveId, userId });
  }

  // 5. live:accept-cohost
  public acceptCohost(liveId: string, peerId?: string) {
    return this.emitWithAck("live:accept-cohost", { liveId, peerId });
  }

  // 6. live:reject-cohost
  public rejectCohost(liveId: string) {
    return this.emitWithAck("live:reject-cohost", { liveId });
  }

  // 7. live:kick-cohost
  public kickCohost(liveId: string, userId: string) {
    return this.emitWithAck("live:kick-cohost", { liveId, userId });
  }

  // 8. live:mute-cohost
  public muteCohost(liveId: string, userId: string, mute: boolean) {
    return this.emitWithAck("live:mute-cohost", { liveId, userId, mute });
  }

  // 9. live:self-mute
  public selfMute(liveId: string, mute: boolean) {
    return this.emitWithAck("live:self-mute", { liveId, mute });
  }

  // 10. live:message
  public sendMessage(liveId: string, message: string) {
    return this.emitWithAck("live:message", { liveId, message });
  }

  // 11. live:end
  public endLive(liveId: string) {
    this.clearLastHostReconnectArgs();
    return this.emitWithAck("live:end", { liveId });
  }

  // 12. live:get-participants
  public getParticipants(liveId: string) {
    return this.emitWithAck("live:get-participants", { liveId });
  }

  // 13. live:add-products
  public addProducts(liveId: string, productIds: string[]) {
    return this.emitWithAck("live:add-products", { liveId, productIds });
  }

  // 14. live:remove-products
  public removeProducts(liveId: string, productIds: string[]) {
    return this.emitWithAck("live:remove-products", { liveId, productIds });
  }
}

export const liveSocketService = new LiveSocketService();
