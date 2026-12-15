"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Radio } from "lucide-react";
import { toast } from "react-toastify";

import {
  createLiveStreamSchema,
  CreateLiveStreamSchemaType,
  UNSUPPORTED_THUMBNAIL_FORMAT_MESSAGE,
  validateThumbnailFile,
} from "../schemas/create-live-stream.schema";
import StreamInfoForm from "./stream-info-form";
import ProductSelectorGrid from "./product-selector-grid";
import ButtonLoader from "@/components/ui/button-loader";
import { uploadThumbnailFile, compressImageFile } from "@/features/home/api/lives.service";

export default function CreateLiveStreamView() {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [thumbnailValidationError, setThumbnailValidationError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    control,
    setValue,
    formState: { errors },
  } = useForm<CreateLiveStreamSchemaType>({
    resolver: zodResolver(createLiveStreamSchema),
    defaultValues: {
      title: "",
      description: "",
      category: "",
      thumbnail: null,
      selectedProductIds: [],
    },
  });

  const onSubmit = async (data: CreateLiveStreamSchemaType) => {
    if (thumbnailValidationError) {
      toast.error(thumbnailValidationError, {
        toastId: "thumbnail-validation-error",
      });
      return;
    }

    try {
      setIsSubmitting(true);

      let thumbnailUrl = "";
      if (typeof data.thumbnail === "string" && data.thumbnail) {
        thumbnailUrl = data.thumbnail;
      } else if (data.thumbnail instanceof File) {
        const validation = await validateThumbnailFile(data.thumbnail);
        if (!validation.valid) {
          const errMsg = validation.error || UNSUPPORTED_THUMBNAIL_FORMAT_MESSAGE;
          setValue("thumbnail", null);
          setThumbnailValidationError(errMsg);
          toast.error(errMsg, { toastId: "thumbnail-validation-error" });
          return;
        }

        // 1. Try Multipart FormData upload via API endpoint
        thumbnailUrl = await uploadThumbnailFile(data.thumbnail);

        // 2. Fallback to lightweight compressed JPEG Data URL if no remote upload endpoint
        if (!thumbnailUrl) {
          thumbnailUrl = await compressImageFile(data.thumbnail);
        }
      }

      if (typeof window !== "undefined") {
        const draftPayload = JSON.stringify({
          title: data.title.trim(),
          description: (data.description || "").trim(),
          category: (data.category || "").trim(),
          products: data.selectedProductIds || [],
          thumbnail: thumbnailUrl,
          posterImage: thumbnailUrl,
        });
        sessionStorage.setItem("draft_live_stream", draftPayload);
        try {
          localStorage.setItem("draft_live_stream", draftPayload);
        } catch {
          // ignore localStorage quota errors for large base64 data URLs
        }
      }

      router.push("/pre-stream-setup");
    } catch (error) {
      console.error("Error creating live stream:", error);
      toast.error("Failed to save live stream info. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full min-h-screen bg-gradient-to-b from-[#EAF2FD] via-[#F2F7FE] to-[#EAF2FD] py-6 sm:py-8 lg:py-10 px-4 sm:px-6 lg:px-8 flex justify-center items-start">
      <div className="w-full max-w-[1160px] bg-white/90 backdrop-blur-sm rounded-[28px] p-5 sm:p-7 lg:p-8 shadow-[0_14px_42px_-14px_rgba(15,43,102,0.10)] border border-[#E1ECFB] flex flex-col gap-6">
        {/* Header: Back button, Title, Subtitle & Top Submit Button */}
        <div className="flex flex-wrap md:flex-nowrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
            <button
              type="button"
              onClick={() => router.back()}
              className="h-[40px] px-4 rounded-full bg-white border border-[#DCE6F5] shadow-[0_2px_8px_rgba(15,43,102,0.06)] hover:bg-[#F5F9FF] hover:border-[#BFD4F2] active:scale-[0.98] text-[14px] font-semibold text-[#0F1E3A] inline-flex items-center gap-2 transition-all cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-[#0B57D0]" strokeWidth={2.25} />
              <span>Back</span>
            </button>

            <div className="hidden sm:block h-8 w-px bg-[#DDE6F4] shrink-0" />

            <div className="flex items-center gap-3 min-w-0">
              <div className="text-[#0E74E6] shrink-0">
                <Radio className="w-6 h-6 sm:w-[26px] sm:h-[26px]" strokeWidth={2.1} />
              </div>
              <div className="flex flex-col min-w-0">
                <h1 className="text-[22px] sm:text-[26px] font-bold text-[#0D1E40] tracking-tight leading-tight">
                  Create Live Stream
                </h1>
                <p className="text-[12.5px] sm:text-[13.5px] text-[#5B6B82] font-normal mt-0.5 leading-snug">
                  Set up your live stream, add products, and go live to engage with your audience in real time.
                </p>
              </div>
            </div>
          </div>

          <button
            type="submit"
            form="create-stream-form"
            disabled={isSubmitting}
            className="w-full md:w-auto px-6 sm:px-7 h-[46px] bg-gradient-to-r from-[#1388FF] to-[#0068E1] hover:from-[#0C7DF2] hover:to-[#005CC9] active:scale-[0.99] text-white text-[14.5px] sm:text-[15px] font-semibold rounded-full shadow-[0_8px_20px_-4px_rgba(0,112,235,0.45)] hover:shadow-[0_10px_24px_-4px_rgba(0,112,235,0.55)] transition-all cursor-pointer flex items-center justify-center gap-2.5 disabled:opacity-70 disabled:cursor-not-allowed shrink-0"
          >
            {isSubmitting ? (
              <>
                <ButtonLoader size={18} className="text-white" />
                <span>Creating Stream...</span>
              </>
            ) : (
              <>
                <Radio className="w-[18px] h-[18px] text-white" strokeWidth={2.2} />
                <span>Start Live Stream</span>
              </>
            )}
          </button>
        </div>

        {/* Live Stream Form */}
        <form id="create-stream-form" onSubmit={handleSubmit(onSubmit)} className="w-full flex flex-col gap-6">
          {/* Stream Info (Two-Column: Stream Details & Thumbnail) */}
          <StreamInfoForm
            register={register}
            errors={errors}
            watch={watch}
            control={control}
            onThumbnailValidationError={setThumbnailValidationError}
          />

          {/* Select Products Grid */}
          <Controller
            name="selectedProductIds"
            control={control}
            render={({ field }) => (
              <ProductSelectorGrid
                selectedProductIds={field.value || []}
                onChangeSelected={(ids) => field.onChange(ids)}
                error={errors.selectedProductIds?.message}
              />
            )}
          />
        </form>
      </div>
    </div>
  );
}
