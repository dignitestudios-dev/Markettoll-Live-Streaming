"use client";

import React, { useEffect, useState } from "react";
import { LiveStream } from "../types/home.types";
import { Eye, Clock, Radio } from "lucide-react";

interface LiveStreamCardProps {
  stream: LiveStream;
  onCardClick?: (stream: LiveStream) => void;
}

export default function LiveStreamCard({
  stream,
  onCardClick,
}: LiveStreamCardProps) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  useEffect(() => {
    setThumbFailed(false);
  }, [stream.thumbnail]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [stream.streamerAvatar]);

  const hasValidThumbnail = Boolean(stream.thumbnail && stream.thumbnail.trim() !== "" && !thumbFailed);
  const hasValidAvatar = Boolean(stream.streamerAvatar && stream.streamerAvatar.trim() !== "" && !avatarFailed);
  const hostInitial = (stream.streamerName || "H").trim().charAt(0).toUpperCase() || "H";

  return (
    <div
      onClick={() => onCardClick?.(stream)}
      className="group bg-white w-full rounded-[16px] border border-black/5 shadow-[0px_1px_3px_rgba(0,0,0,0.1),0px_1px_2px_-1px_rgba(0,0,0,0.1)] hover:shadow-lg transition-all duration-300 flex flex-col justify-between cursor-pointer overflow-hidden"
    >
      <div>
        {/* Main Cover Image Section (Height ~183.8px) */}
        <div className="relative h-[183.8px] w-full bg-gray-100 overflow-hidden">
          {hasValidThumbnail ? (
            <img
              src={stream.thumbnail}
              alt={stream.title}
              onError={() => setThumbFailed(true)}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#0B1933] via-[#11326E] to-[#0078D4] flex flex-col items-center justify-center gap-2 relative overflow-hidden">
              <div className="absolute -top-10 -right-10 w-32 h-32 rounded-full bg-cyan-400/15 blur-2xl pointer-events-none" />
              <div className="absolute -bottom-10 -left-10 w-32 h-32 rounded-full bg-blue-500/20 blur-2xl pointer-events-none" />
              <div className="w-12 h-12 rounded-2xl bg-white/10 backdrop-blur-xs border border-white/20 flex items-center justify-center shadow-lg group-hover:scale-105 transition-transform duration-300">
                <Radio className="w-6 h-6 text-white" />
              </div>
              <span className="text-[11px] font-semibold text-white/80 tracking-wide">
                Live Broadcast
              </span>
            </div>
          )}
          
          {/* Gradient Overlay */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent pointer-events-none z-[1]" />

          {/* Top Row: LIVE Tag & Viewer Count */}
          <div className="absolute top-[10.89px] inset-x-3 z-10 flex items-center justify-between pointer-events-none">
            {/* LIVE Tag */}
            <div className="flex items-center gap-[6px] bg-[#FF3B30] text-white text-[12px] font-bold px-[10px] py-[4px] rounded-full shadow-xs">
              <span className="w-[8px] h-[8px] rounded-full bg-white animate-pulse" />
              <span>LIVE</span>
            </div>

            {/* Viewer Count Tag */}
            {/* <div className="flex items-center gap-[4px] bg-black/50 backdrop-blur-xs text-white text-[12px] font-semibold px-[8px] py-[4px] rounded-full shadow-xs">
              <Eye className="w-[12px] h-[12px] text-white" />
              <span>{stream.viewerCount}</span>
            </div> */}
          </div>

          {/* Bottom-Left: Duration Tag */}
          <div className="absolute bottom-[12px] left-[12px] z-10 flex items-center gap-[4px] bg-black/50 backdrop-blur-xs text-white text-[10px] font-medium px-[8px] py-[4px] rounded-full">
            <Clock className="w-[10px] h-[10px] text-white" />
            <span>{stream.duration || "1:24:38"}</span>
          </div>
        </div>

        {/* Card Details Section (Padding 16px) */}
        <div className="p-4 flex flex-col justify-between">
          {/* Streamer Profile Row */}
          <div className="flex items-center gap-[12px] mb-2.5">
            {/* Avatar with Live Indicator */}
            <div className="relative w-[40px] h-[40px] flex-shrink-0">
              {hasValidAvatar ? (
                <img
                  src={stream.streamerAvatar}
                  alt={stream.streamerName}
                  onError={() => setAvatarFailed(true)}
                  className="w-[40px] h-[40px] object-cover rounded-full border-[1.11px] border-[#00A9E0]/30"
                />
              ) : (
                <div className="w-[40px] h-[40px] rounded-full bg-gradient-to-br from-[#0078E8] to-[#003DAC] text-white font-bold text-sm flex items-center justify-center border-[1.11px] border-[#00A9E0]/30">
                  {hostInitial}
                </div>
              )}
              <span className="absolute bottom-0 right-0 w-[14px] h-[14px] bg-[#FF3B30] border-[1.11px] border-white rounded-full z-10" />
            </div>

            <div className="min-w-0 flex-1 flex flex-col gap-[2px]">
              <h3 className="text-[14px] font-semibold text-[#101828] leading-[20px] truncate group-hover:text-[#0098EA] transition-colors">
                {stream.streamerName}
              </h3>
              {stream.category && (
                <div>
                  <span className="inline-block bg-[#F3F4F6] text-[#4A5565] text-[12px] font-normal px-[8px] py-[2px] rounded-full">
                    {stream.category}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Stream Title */}
          <div className="my-[4px] min-h-[38px]">
            <p className="text-[14px] font-medium text-[#1E2939] leading-[19px] line-clamp-2">
              {stream.title}
            </p>
          </div>

          {/* Featured Products Row */}
          <div className="pt-3 border-t border-[#F3F4F6] mt-2">
            {stream.products && stream.products.length > 0 ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                    Products ({stream.products.length})
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {stream.products.slice(0, 4).map((product) => (
                    <div
                      key={product.id}
                      className="flex flex-col gap-1 min-w-0 group/prod"
                    >
                      <div className="relative aspect-square w-full rounded-[8px] bg-gray-100 border border-gray-100 overflow-hidden flex items-center justify-center">
                        {product.image ? (
                          <img
                            src={product.image}
                            alt={product.title || "product"}
                            className="w-full h-full object-cover group-hover/prod:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <span className="text-[8px] text-gray-400 font-medium">No Image</span>
                        )}
                        {product.discount && (
                          <span className="absolute top-1 left-1 bg-[#FF3B30] text-white text-[8px] font-black px-1 py-0.5 rounded shadow-xs z-10 leading-none">
                            {product.discount}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span
                          className="text-[10px] font-medium text-gray-700 truncate leading-tight"
                          title={product.title}
                        >
                          {product.title}
                        </span>
                        <div className="flex items-baseline gap-1 mt-0.5 flex-wrap">
                          <span className="text-[10px] font-bold text-[#0098EA] leading-tight">
                            {product.price}
                          </span>
                          {product.originalPrice && (
                            <span className="text-[8px] text-gray-400 line-through leading-tight">
                              {product.originalPrice}
                            </span>
                          )}
                        </div>
                        {/* Stock & Sold Badges */}
                        {(product.quantity !== undefined || product.quantitySold !== undefined) && (
                          <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                            {product.quantity !== undefined && (
                              <span className="text-[8px] font-semibold text-emerald-700 bg-emerald-50 px-1 py-0.5 rounded border border-emerald-200/60 leading-none">
                                Stk: {product.quantity}
                              </span>
                            )}
                            {product.quantitySold !== undefined && (
                              <span className="text-[8px] font-medium text-slate-600 bg-slate-100 px-1 py-0.5 rounded border border-slate-200/60 leading-none">
                                Sold: {product.quantitySold}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-center text-xs text-gray-400 font-medium py-1">
                No products listed
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
