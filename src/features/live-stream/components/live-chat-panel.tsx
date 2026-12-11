"use client";

import React, { useEffect, useRef, useState } from "react";
import { IoPaperPlane, IoChatbubblesOutline } from "react-icons/io5";
import { useAuth } from "@/hooks/use-auth";
import { liveSocketService } from "../services/live-socket.service";

export interface ChatMessage {
  id: string;
  sender: string;
  username: string;
  avatar?: string;
  role?: "host" | "cohost" | "viewer" | string;
  message: string;
  createdAt: string;
}

interface LiveChatPanelProps {
  liveId: string;
  isHost?: boolean;
  currentUsername?: string;
  isLiveEnded?: boolean;
}

export default function LiveChatPanel({
  liveId,
  isHost = true,
  currentUsername,
  isLiveEnded = false,
}: LiveChatPanelProps) {
  const { user } = useAuth();
  const currentUserId = (user as any)?._id || (user as any)?.id ? String((user as any)?._id || (user as any)?.id) : "";
  const userAvatar =
    (user as any)?.profileImage ||
    (user as any)?.avatar ||
    (user as any)?.image ||
    "/upload-profile-image-icon.png";
  const myName = user?.name || user?.username || currentUsername || (isHost ? "Host" : "User");

  const normalizeRawChatMessages = (rawList: any[]): ChatMessage[] => {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set<string>();
    const normalized: ChatMessage[] = [];

    rawList.forEach((item, index) => {
      if (!item || typeof item !== "object") return;
      const text = String(item.message || item.text || "").trim();
      if (!text) return;

      const id = String(item.id || item._id || `restored-${index}-${item.createdAt || ""}`);
      if (seen.has(id)) return;
      seen.add(id);

      const senderId = String(item.sender || item.userId || item.user?._id || "");
      const isCurrentUserMsg = Boolean(currentUserId && senderId === currentUserId);

      normalized.push({
        id,
        sender: senderId || (isCurrentUserMsg ? "current-user" : "user-id"),
        username:
          item.username ||
          item.name ||
          item.senderName ||
          item.user?.name ||
          item.user?.username ||
          (isCurrentUserMsg ? myName : "User"),
        avatar:
          item.avatar ||
          item.profileImage ||
          item.user?.profileImage ||
          item.user?.avatar ||
          item.user?.image ||
          (isCurrentUserMsg ? userAvatar : "") ||
          "/upload-profile-image-icon.png",
        role: item.role || (isCurrentUserMsg && isHost ? "host" : "viewer"),
        message: text,
        createdAt: item.createdAt || new Date().toISOString(),
      });
    });

    return normalized;
  };

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (typeof window !== "undefined" && liveId) {
      try {
        const stored = sessionStorage.getItem(`live_messages_${liveId}`);
        if (stored) {
          return normalizeRawChatMessages(JSON.parse(stored));
        }
      } catch {
        // ignore storage parse issues
      }
    }
    return [];
  });
  const [inputMessage, setInputMessage] = useState("");
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);

  // Sync restored messages if liveId changes on route normalization
  useEffect(() => {
    if (typeof window === "undefined" || !liveId) return;
    try {
      const stored = sessionStorage.getItem(`live_messages_${liveId}`);
      if (stored) {
        const restored = normalizeRawChatMessages(JSON.parse(stored));
        if (restored.length > 0) {
          setMessages((prev) => (prev.length === 0 ? restored : prev));
        }
      }
    } catch {
      // ignore storage parse issues
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveId]);

  // Persist active chat messages in sessionStorage so refreshes/reconnects retain chat history
  useEffect(() => {
    if (typeof window === "undefined" || !liveId || messages.length === 0) return;
    try {
      const recent = messages.slice(-100);
      sessionStorage.setItem(`live_messages_${liveId}`, JSON.stringify(recent));
    } catch {
      // ignore storage quota errors
    }
  }, [messages, liveId]);

  // Socket listener for new messages
  useEffect(() => {
    liveSocketService.connect();

    const handleNewMessage = (res: any) => {
      const msgData = res?.data || res;
      if (!msgData || (!msgData.message && !msgData.text)) return;

      const incomingText = (msgData.message || msgData.text || "").trim();
      const incomingId = msgData._id || msgData.id || `msg-${Date.now()}-${Math.random()}`;
      const senderId = String(msgData.sender || msgData.userId || msgData.user?._id || "");
      const isCurrentUserMsg = Boolean(currentUserId && senderId === currentUserId);

      const username =
        msgData.name ||
        msgData.username ||
        msgData.senderName ||
        msgData.user?.name ||
        msgData.user?.username ||
        (isCurrentUserMsg ? myName : "User");

      const avatar =
        msgData.profileImage ||
        msgData.avatar ||
        msgData.user?.profileImage ||
        msgData.user?.avatar ||
        msgData.user?.image ||
        (isCurrentUserMsg ? userAvatar : "") ||
        "/upload-profile-image-icon.png";

      const formattedMsg: ChatMessage = {
        id: incomingId,
        sender: senderId || (isCurrentUserMsg ? "current-user" : "user-id"),
        username,
        avatar,
        role: msgData.role || (isCurrentUserMsg && isHost ? "host" : "viewer"),
        message: incomingText,
        createdAt: msgData.createdAt || new Date().toISOString(),
      };

      setMessages((prev) => {
        // 1. Check if exact message id already exists
        if (prev.some((m) => m.id === incomingId)) {
          return prev;
        }

        // 2. Check if an optimistic client message exists with same text to replace
        const clientIndex = prev.findIndex(
          (m) => m.id.startsWith("client-") && m.message === incomingText
        );

        if (clientIndex !== -1) {
          const updated = [...prev];
          updated[clientIndex] = formattedMsg;
          return updated;
        }

        // 3. Otherwise append new message
        return [...prev, formattedMsg];
      });
    };

    liveSocketService.on("live:new-message", handleNewMessage);

    return () => {
      liveSocketService.off("live:new-message", handleNewMessage);
    };
  }, [liveId, isHost, myName, currentUserId, userAvatar]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container || messages.length === 0) return;
    container.scrollTo({
      top: container.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLiveEnded || !inputMessage.trim()) return;

    const text = inputMessage.trim();
    setInputMessage("");

    const clientMsgId = `client-${Date.now()}`;
    const newMsg: ChatMessage = {
      id: clientMsgId,
      sender: currentUserId || "current-user",
      username: myName,
      avatar: userAvatar,
      role: isHost ? "host" : "viewer",
      message: text,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, newMsg]);
    const res = await liveSocketService.sendMessage(liveId, text);
    if (res?.data) {
      const serverData = res.data;
      const serverMsgId = serverData.id || serverData._id;
      const serverName =
        serverData.name ||
        serverData.username ||
        serverData.senderName ||
        myName;
      const serverAvatar =
        serverData.profileImage ||
        serverData.avatar ||
        userAvatar;

      if (serverMsgId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === clientMsgId
              ? {
                  ...m,
                  id: serverMsgId,
                  username: serverName,
                  avatar: serverAvatar,
                  createdAt: serverData.createdAt || m.createdAt,
                }
              : m
          )
        );
      }
    }
    if (!res.success) {
      console.warn("Send message notice:", res.message || res.error);
    }
  };

  const handleSendReaction = async (emoji: string) => {
    if (isLiveEnded) return;
    const clientMsgId = `client-${Date.now()}`;
    const newMsg: ChatMessage = {
      id: clientMsgId,
      sender: currentUserId || "current-user",
      username: myName,
      avatar: userAvatar,
      role: isHost ? "host" : "viewer",
      message: emoji,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, newMsg]);
    const res = await liveSocketService.sendMessage(liveId, emoji);
    if (res?.data) {
      const serverData = res.data;
      const serverMsgId = serverData.id || serverData._id;
      const serverName =
        serverData.name ||
        serverData.username ||
        serverData.senderName ||
        myName;
      const serverAvatar =
        serverData.profileImage ||
        serverData.avatar ||
        userAvatar;

      if (serverMsgId) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === clientMsgId
              ? {
                  ...m,
                  id: serverMsgId,
                  username: serverName,
                  avatar: serverAvatar,
                  createdAt: serverData.createdAt || m.createdAt,
                }
              : m
          )
        );
      }
    }
  };

  return (
    <div className="w-full lg:w-[320px] xl:w-[360px] h-[460px] lg:h-[500px] max-h-[500px] bg-[#0E1420] border-l border-white/10 flex flex-col justify-between p-4 shadow-2xl select-none overflow-hidden shrink-0">
      {/* Messages Scroll Area */}
      <div
        ref={messagesContainerRef}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain py-2 flex flex-col gap-3 pr-1.5 scrollbar-thin scrollbar-thumb-white/20 scrollbar-track-transparent"
      >
        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center h-full select-none my-auto">
            <div className="w-14 h-14 rounded-full bg-gradient-to-tr from-[#0098EA]/10 to-[#003DAC]/20 flex items-center justify-center mb-3.5 border border-white/5 shadow-inner">
              <IoChatbubblesOutline className="text-2xl text-[#0098EA] animate-pulse" />
            </div>
            <h3 className="text-white font-semibold text-sm mb-1 tracking-wide">
              No Messages Yet
            </h3>
            <p className="text-gray-400 text-[11px] max-w-[200px] leading-relaxed font-light">
              Welcome to the live chat! Be the first to send a message.
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="flex items-start gap-2.5 text-xs text-white">
              <img
                src={
                  msg.avatar && msg.avatar.trim() !== ""
                    ? msg.avatar
                    : "/upload-profile-image-icon.png"
                }
                alt={msg.username || "User"}
                className="w-7 h-7 rounded-full object-cover shrink-0 border border-white/20 mt-0.5"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = "/upload-profile-image-icon.png";
                }}
              />
              <div className="flex-1 min-w-0">
                <span className="font-bold text-[#0098EA] text-[12px] block truncate">
                  {msg.username}
                </span>
                <p className="text-gray-200 text-xs leading-relaxed break-words mt-0.5">
                  {msg.message}
                </p>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Floating Reactions Toolbar & Message Input */}
      <div className="pt-3 border-t border-white/10 flex flex-col gap-2.5">
        {/* Emoji Quick Reactions Bar */}
        <div className="flex items-center justify-between px-2 text-base">
          {["❤️", "🎁", "👏", "🎉", "🤩", "🔥"].map((emoji) => (
            <button
              key={emoji}
              type="button"
              disabled={isLiveEnded}
              onClick={() => handleSendReaction(emoji)}
              className="hover:scale-125 active:scale-95 transition-transform cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {emoji}
            </button>
          ))}
        </div>

        {/* Input Form */}
        <form onSubmit={handleSendMessage} className="flex items-center gap-2">
          <input
            type="text"
            placeholder={isLiveEnded ? "Stream ended" : "Say something..."}
            disabled={isLiveEnded}
            value={inputMessage}
            onChange={(e) => setInputMessage(e.target.value)}
            className="flex-1 bg-[#1B2433] border border-white/10 rounded-full px-4 py-2.5 text-xs text-white placeholder-gray-400 focus:outline-none focus:border-[#0098EA] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          />
          <button
            type="submit"
            disabled={isLiveEnded}
            className="w-9 h-9 bg-[#0098EA] hover:bg-[#0082c9] active:scale-95 text-white rounded-full transition-all shadow-md flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <IoPaperPlane className="text-sm" />
          </button>
        </form>
      </div>
    </div>
  );
}
