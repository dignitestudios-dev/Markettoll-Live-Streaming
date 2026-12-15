"use client";

import React, { useEffect, useRef, useState } from "react";
import { IoClose } from "react-icons/io5";
import { toast } from "react-toastify";
import ButtonLoader from "@/components/ui/button-loader";
import { updateProfileImageApi } from "../api/account.service";
import { useAuth } from "@/hooks/use-auth";
import { useAppDispatch } from "@/store";
import { setCredentials } from "@/store/slices/auth.slice";
import Cookies from "js-cookie";

interface UpdateProfileImageModalProps {
  openProfileImageModal: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

const ALLOWED_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp)$/i;
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const UNSUPPORTED_FORMAT_MESSAGE =
  "Unsupported file format. Only JPG, JPEG, PNG, and WEBP images are allowed.";

async function hasValidImageSignature(file: File): Promise<boolean> {
  try {
    const buffer = await file.slice(0, 12).arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 4) return false;

    // JPEG: FF D8 FF
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (isJpeg) return true;

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    const isPng =
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a;
    if (isPng) return true;

    // WEBP: "RIFF" (0..3) + "WEBP" (8..11)
    const isWebp =
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50;
    return isWebp;
  } catch {
    return false;
  }
}

export async function validateProfileImageFile(
  file: File
): Promise<{ valid: boolean; error?: string }> {
  const fileName = (file.name || "").trim().toLowerCase();
  const mimeType = (file.type || "").trim().toLowerCase();

  // Explicitly reject .web.m / .webm and any extension other than .jpg, .jpeg, .png, .webp
  if (
    !fileName ||
    fileName.endsWith(".web.m") ||
    fileName.endsWith(".webm") ||
    !ALLOWED_IMAGE_EXTENSIONS.test(fileName)
  ) {
    return { valid: false, error: UNSUPPORTED_FORMAT_MESSAGE };
  }

  if (mimeType && !ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    return { valid: false, error: UNSUPPORTED_FORMAT_MESSAGE };
  }

  const validSignature = await hasValidImageSignature(file);
  if (!validSignature) {
    return { valid: false, error: UNSUPPORTED_FORMAT_MESSAGE };
  }

  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return { valid: false, error: "Image size must be 5MB or less" };
  }

  return { valid: true };
}

export default function UpdateProfileImageModal({
  openProfileImageModal,
  onClose,
  onSuccess,
}: UpdateProfileImageModalProps) {
  const { user, accessToken } = useAuth();
  const dispatch = useAppDispatch();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [image, setImage] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [formatError, setFormatError] = useState<string>("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!openProfileImageModal) {
      setImage(null);
      setFormatError("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }, [openProfileImageModal]);

  useEffect(() => {
    if (!image) {
      setPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(image);
    setPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [image]);

  if (!openProfileImageModal) return null;

  const handleSelectFile = async (file: File | null) => {
    if (!file) return;

    const validation = await validateProfileImageFile(file);
    if (!validation.valid) {
      setImage(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      const errMsg = validation.error || UNSUPPORTED_FORMAT_MESSAGE;
      setFormatError(errMsg);
      toast.error(errMsg, { toastId: "profile-image-validation-error" });
      return;
    }

    setFormatError("");
    setImage(file);
  };

  const handleUpdateProfileImage = async () => {
    if (!image) {
      const msg = formatError || "Please select an image first";
      toast.error(msg, { toastId: "profile-image-validation-error" });
      return;
    }

    const validation = await validateProfileImageFile(image);
    if (!validation.valid) {
      const errMsg = validation.error || UNSUPPORTED_FORMAT_MESSAGE;
      setImage(null);
      setFormatError(errMsg);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      toast.error(errMsg, { toastId: "profile-image-validation-error" });
      return;
    }

    const token =
      accessToken ||
      Cookies.get("auth-token") ||
      (typeof window !== "undefined" ? localStorage.getItem("auth-token") : "") ||
      "";

    setLoading(true);
    const formData = new FormData();
    formData.append("profileImage", image);

    try {
      const res = await updateProfileImageApi(formData, token);
      const newImageUrl =
        res?.data?.profileImage ||
        res?.profileImage ||
        URL.createObjectURL(image);

      const updatedUser = { ...(user || {}), profileImage: newImageUrl };

      Cookies.set("user", JSON.stringify(updatedUser));
      if (typeof window !== "undefined") {
        localStorage.setItem("user", JSON.stringify(updatedUser));
        localStorage.setItem("auth-user", JSON.stringify(updatedUser));
      }

      dispatch(setCredentials({ user: updatedUser as any, accessToken: token }));
      onSuccess?.();
      onClose();
    } catch (error: any) {
      const msg = error?.response?.data?.message || error?.message || "Failed to update profile image";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const currentImage = (user as any)?.profileImage || (user as any)?.image;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-[487px] bg-white rounded-[20px] p-6 relative flex flex-col items-center justify-center gap-4 shadow-xl border border-gray-100">
        <button
          type="button"
          onClick={onClose}
          className="w-8 h-8 rounded-full bg-[#F7F7F7] flex items-center justify-center absolute top-4 right-4 hover:bg-gray-200 transition cursor-pointer"
        >
          <IoClose className="w-5 h-5 text-gray-600" />
        </button>

        <div className="w-[85%] flex flex-col text-center gap-2 items-center justify-center pt-2">
          <p className="text-[#0098EA] text-[20px] font-bold">
            Update Profile Image
          </p>
          <p className="text-xs text-gray-500">
            Supported formats: JPG, JPEG, PNG, WEBP (Max 5MB)
          </p>
        </div>

        <div className="flex flex-col items-center justify-center w-full my-2 gap-2">
          <label
            htmlFor="dropzone-file"
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const droppedFile = e.dataTransfer.files?.[0] || null;
              void handleSelectFile(droppedFile);
            }}
            className={`flex flex-col items-center justify-center w-[140px] h-[140px] border-2 border-dashed rounded-full cursor-pointer bg-gray-50 hover:bg-gray-100 transition overflow-hidden relative group ${
              formatError ? "border-red-400" : "border-gray-300"
            }`}
          >
            <div className="flex flex-col items-center justify-center w-full h-full rounded-full">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="preview"
                  onError={() => {
                    setImage(null);
                    setFormatError(UNSUPPORTED_FORMAT_MESSAGE);
                    if (fileInputRef.current) {
                      fileInputRef.current.value = "";
                    }
                    toast.error(UNSUPPORTED_FORMAT_MESSAGE, {
                      toastId: "profile-image-validation-error",
                    });
                  }}
                  className="h-full w-full rounded-full object-cover"
                />
              ) : currentImage ? (
                <img
                  src={currentImage}
                  alt="profile"
                  className="h-full w-full rounded-full object-cover"
                />
              ) : (
                <img
                  src="/upload-profile-image-icon.png"
                  alt="upload"
                  className="h-[40px] w-[43px] object-contain opacity-80"
                />
              )}
            </div>
            <input
              ref={fileInputRef}
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                void handleSelectFile(file);
              }}
              id="dropzone-file"
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              className="hidden"
            />
          </label>

          {formatError && (
            <p className="text-xs font-medium text-red-500 text-center max-w-[340px]">
              {formatError}
            </p>
          )}
        </div>

        <div className="w-[90%] flex flex-col gap-1 items-center justify-center">
          <button
            className="w-full py-3 rounded-[15px] bg-[#0098EA] hover:bg-blue-600 active:scale-[0.99] text-white font-semibold h-[50px] transition cursor-pointer flex items-center justify-center"
            type="button"
            onClick={handleUpdateProfileImage}
            disabled={loading}
          >
            {loading ? <ButtonLoader size={20} className="text-white" /> : "Update"}
          </button>
        </div>
      </div>
    </div>
  );
}
