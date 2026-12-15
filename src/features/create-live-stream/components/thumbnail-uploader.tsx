"use client";

import React, { useEffect, useRef, useState } from "react";
import { Image as ImageIcon, Upload, X } from "lucide-react";
import { toast } from "react-toastify";
import {
  UNSUPPORTED_THUMBNAIL_FORMAT_MESSAGE,
  validateThumbnailFile,
} from "../schemas/create-live-stream.schema";

interface ThumbnailUploaderProps {
  value?: File | string | null;
  onChange: (file: File | null) => void;
  error?: string;
  onValidationError?: (errorMessage: string | null) => void;
}

export default function ThumbnailUploader({
  value,
  onChange,
  error,
  onValidationError,
}: ThumbnailUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [objectPreviewUrl, setObjectPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!(value instanceof File)) {
      setObjectPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(value);
    setObjectPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [value]);

  const previewUrl =
    typeof value === "string"
      ? value
      : value instanceof File
      ? objectPreviewUrl
      : null;

  const displayedError = localError || error;

  const processSelectedFile = async (file: File) => {
    const validation = await validateThumbnailFile(file);
    if (!validation.valid) {
      const errMsg = validation.error || UNSUPPORTED_THUMBNAIL_FORMAT_MESSAGE;
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      onChange(null);
      setLocalError(errMsg);
      onValidationError?.(errMsg);
      toast.error(errMsg, { toastId: "thumbnail-validation-error" });
      return;
    }

    setLocalError(null);
    onValidationError?.(null);
    onChange(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processSelectedFile(file);
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processSelectedFile(file);
    }
  };

  const handleRemove = (e: React.MouseEvent) => {
    e.stopPropagation();
    setLocalError(null);
    onValidationError?.(null);
    onChange(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  return (
    <div className="w-full flex flex-col gap-4">
      {/* Card Header */}
      <div className="flex items-start gap-3">
        <div className="mt-0.5 text-[#135ED8] shrink-0">
          <ImageIcon className="w-[22px] h-[22px]" strokeWidth={2.1} />
        </div>
        <div className="flex flex-col">
          <label className="text-[17px] font-bold text-[#0D1E40] leading-snug tracking-tight">
            Thumbnail{" "}
            <span className="text-[13px] font-normal text-[#64748B]">(Optional)</span>
          </label>
          <p className="text-[13px] text-[#64748B] mt-0.5">
            Add a cover image for your live stream (JPG, JPEG, PNG, or WEBP).
          </p>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        onChange={handleFileChange}
        className="hidden"
      />

      <div
        onClick={() => fileInputRef.current?.click()}
        onDragEnter={handleDrag}
        onDragLeave={handleDrag}
        onDragOver={handleDrag}
        onDrop={handleDrop}
        className={`relative w-full aspect-video rounded-[18px] border-[1.5px] transition-all flex items-center justify-center cursor-pointer overflow-hidden ${
          previewUrl
            ? "border-[#D5E3F5] border-solid bg-[#F4F8FD]"
            : dragActive
            ? "min-h-[190px] sm:min-h-0 border-dashed border-[#0B66E4] bg-[#E8F2FF]"
            : displayedError
            ? "min-h-[190px] sm:min-h-0 border-dashed border-red-400 bg-red-50/30"
            : "min-h-[190px] sm:min-h-0 border-dashed border-[#73AEFA] hover:border-[#2B7BF0] bg-gradient-to-b from-[#F4F9FF] via-[#F6FAFF] to-[#EBF4FF]"
        }`}
      >
        {previewUrl ? (
          <div className="absolute inset-0 w-full h-full flex items-center justify-center group">
            <img
              src={previewUrl}
              alt="Thumbnail preview"
              onError={() => {
                onChange(null);
                if (fileInputRef.current) {
                  fileInputRef.current.value = "";
                }
                setLocalError(UNSUPPORTED_THUMBNAIL_FORMAT_MESSAGE);
                onValidationError?.(UNSUPPORTED_THUMBNAIL_FORMAT_MESSAGE);
                toast.error(UNSUPPORTED_THUMBNAIL_FORMAT_MESSAGE, {
                  toastId: "thumbnail-validation-error",
                });
              }}
              className="max-w-full max-h-full w-full h-full object-contain object-center select-none"
            />
            <div className="absolute inset-0 bg-[#0D1E40]/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3">
              <span className="text-xs font-semibold text-white bg-black/65 backdrop-blur-xs px-3.5 py-2 rounded-full flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5" /> Change Thumbnail
              </span>
              <button
                type="button"
                onClick={handleRemove}
                className="w-8 h-8 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center transition-transform hover:scale-105 cursor-pointer"
                title="Remove thumbnail"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Subtle decorative bottom corner waves */}
            <svg
              aria-hidden="true"
              viewBox="0 0 400 120"
              preserveAspectRatio="none"
              className="pointer-events-none absolute bottom-0 left-0 w-full h-16 opacity-65"
            >
              <path
                d="M0,65 C85,35 145,115 245,90 C315,72 355,40 400,55 L400,120 L0,120 Z"
                fill="#DCEBFF"
              />
            </svg>

            <div className="relative z-10 flex flex-col items-center justify-center px-4 py-3 text-center">
              {/* Layered Image + Upload Badge Graphic */}
              <div className="relative w-[80px] h-[60px] flex items-center justify-center mb-2">
                {/* Back tilted card */}
                <div className="absolute left-1.5 top-2 w-[48px] h-[38px] rounded-[9px] bg-[#C5DDFC] -rotate-12 shadow-xs" />
                {/* Front photo card */}
                <div className="relative w-[56px] h-[42px] rounded-[10px] bg-gradient-to-br from-[#8FC0FF] to-[#5B9EFF] shadow-[0_6px_16px_rgba(37,118,243,0.22)] overflow-hidden flex items-end justify-center">
                  {/* Sun dot */}
                  <div className="absolute top-2 left-2.5 w-2 h-2 rounded-full bg-white/85" />
                  {/* Mountain peaks */}
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 64 32"
                    className="w-full h-6"
                  >
                    <path
                      d="M0,32 L20,12 L34,24 L46,14 L64,32 Z"
                      fill="rgba(255,255,255,0.68)"
                    />
                  </svg>
                </div>
                {/* Circular Blue Upload Badge */}
                <div className="absolute right-0.5 bottom-0 w-9 h-9 rounded-full bg-gradient-to-br from-[#1B8BFF] to-[#0A5EE0] border-[2.5px] border-[#F4F9FF] shadow-[0_6px_14px_rgba(10,94,224,0.35)] flex items-center justify-center">
                  <Upload className="w-4 h-4 text-white" strokeWidth={2.4} />
                </div>
              </div>

              <p className="text-[15.5px] font-bold text-[#0D1E40] tracking-tight leading-snug">
                Upload Thumbnail
              </p>
              <p className="text-[12.5px] text-[#5B6B82] font-normal mt-0.5">
                Drag &amp; drop an image here, or click to browse
              </p>

              <span className="mt-2.5 inline-flex items-center px-3.5 py-1 rounded-full bg-[#DCEBFF] text-[#0B57D0] text-[12px] font-semibold">
                JPG, JPEG, PNG, WEBP • 16:9 (Max 5MB)
              </span>
            </div>
          </>
        )}
      </div>

      {displayedError && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-red-500">
            {displayedError}
          </span>
          {localError && (
            <button
              type="button"
              onClick={() => {
                setLocalError(null);
                onValidationError?.(null);
              }}
              className="text-xs font-semibold text-gray-500 hover:text-gray-700 underline shrink-0 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
      )}
    </div>
  );
}
