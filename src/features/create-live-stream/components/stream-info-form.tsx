"use client";

import React from "react";
import { UseFormRegister, FieldErrors, UseFormWatch, Control, Controller } from "react-hook-form";
import { Layers, Tag, List } from "lucide-react";
import { CreateLiveStreamSchemaType } from "../schemas/create-live-stream.schema";
import ThumbnailUploader from "./thumbnail-uploader";
import CategoryCustomDropdown from "./category-custom-dropdown";

interface StreamInfoFormProps {
  register: UseFormRegister<CreateLiveStreamSchemaType>;
  errors: FieldErrors<CreateLiveStreamSchemaType>;
  watch: UseFormWatch<CreateLiveStreamSchemaType>;
  control: Control<CreateLiveStreamSchemaType>;
  onThumbnailValidationError?: (errorMessage: string | null) => void;
}

export default function StreamInfoForm({
  register,
  errors,
  watch,
  control,
  onThumbnailValidationError,
}: StreamInfoFormProps) {
  const titleValue = watch("title") || "";
  const descriptionValue = watch("description") || "";

  return (
    <div className="w-full grid grid-cols-1 lg:grid-cols-[1.12fr_1fr] gap-5 sm:gap-6 items-start">
      {/* Left Column: Stream Details Card */}
      <div className="bg-white rounded-[22px] border border-[#E4EDF9] shadow-[0_6px_24px_-8px_rgba(15,43,102,0.07)] p-5 sm:p-6 flex flex-col gap-4">
        {/* Card Header */}
        <div className="flex items-start gap-3">
          <div className="mt-0.5 text-[#135ED8] shrink-0">
            <Layers className="w-[22px] h-[22px]" strokeWidth={2.1} />
          </div>
          <div className="flex flex-col">
            <h2 className="text-[17px] font-bold text-[#0D1E40] leading-snug tracking-tight">
              Stream Details
            </h2>
            <p className="text-[13px] text-[#64748B] mt-0.5">
              Provide the basic information for your live stream.
            </p>
          </div>
        </div>

        {/* Live Title */}
        <div className="w-full flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[13.5px] font-semibold text-[#0F1E3A]">
              Live Title <span className="text-[#EF4444]">*</span>
            </label>
            <span
              className={`text-xs font-medium tabular-nums ${
                titleValue.length > 30 ? "text-red-500" : "text-[#64748B]"
              }`}
            >
              {titleValue.length}/30
            </span>
          </div>
          <div className="relative w-full">
            <Tag
              className="w-[16px] h-[16px] text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.9}
            />
            <input
              type="text"
              placeholder="Enter Title"
              maxLength={30}
              {...register("title")}
              className={`w-full h-[46px] pl-10 pr-4 rounded-[12px] bg-white border text-[13.5px] text-[#1E293B] placeholder:text-[#7C8BA1] shadow-[inset_0_1px_2px_rgba(15,23,42,0.02)] outline-none transition-all ${
                errors.title
                  ? "border-red-400 focus:border-red-500 focus:ring-[3px] focus:ring-red-400/15"
                  : "border-[#DCE5F2] hover:border-[#C5D5EA] focus:border-[#0078E8] focus:ring-[3px] focus:ring-[#0078E8]/12"
              }`}
            />
          </div>
          {errors.title && (
            <span className="text-xs font-medium text-red-500">
              {errors.title.message}
            </span>
          )}
        </div>

        {/* Description */}
        <div className="w-full flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[13.5px] font-semibold text-[#0F1E3A]">
              Description{" "}
              <span className="text-xs font-normal text-[#64748B]">(Optional)</span>
            </label>
            <span
              className={`text-xs font-medium tabular-nums ${
                descriptionValue.length > 300 ? "text-red-500" : "text-[#64748B]"
              }`}
            >
              {descriptionValue.length}/300
            </span>
          </div>
          <div className="relative w-full">
           
            <textarea
              rows={4}
              placeholder="Enter Description (optional)"
              maxLength={300}
              {...register("description")}
              className={`w-full min-h-[108px] p-4 rounded-[12px] bg-white border text-[13.5px] text-[#1E293B] placeholder:text-[#7C8BA1] shadow-[inset_0_1px_2px_rgba(15,23,42,0.02)] outline-none resize-y transition-all leading-relaxed ${
                errors.description
                  ? "border-red-400 focus:border-red-500 focus:ring-[3px] focus:ring-red-400/15"
                  : "border-[#DCE5F2] hover:border-[#C5D5EA] focus:border-[#0078E8] focus:ring-[3px] focus:ring-[#0078E8]/12"
              }`}
            />
          </div>
          {errors.description && (
            <span className="text-xs font-medium text-red-500">
              {errors.description.message}
            </span>
          )}
        </div>

        {/* Category */}
        <div className="w-full flex flex-col gap-1.5">
          <label className="text-[13.5px] font-semibold text-[#0F1E3A]">
            Category{" "}
            <span className="text-xs font-normal text-[#64748B]">(Optional)</span>
          </label>
          <Controller
            name="category"
            control={control}
            render={({ field }) => (
              <CategoryCustomDropdown
                value={field.value || ""}
                onChange={(val) => field.onChange(val)}
                error={errors.category?.message}
              />
            )}
          />
          {errors.category && (
            <span className="text-xs font-medium text-red-500">
              {errors.category.message}
            </span>
          )}
        </div>
      </div>

      {/* Right Column: Thumbnail Card */}
      <div className="bg-white rounded-[22px] border border-[#E4EDF9] shadow-[0_6px_24px_-8px_rgba(15,43,102,0.07)] p-5 sm:p-6 flex flex-col">
        <Controller
          name="thumbnail"
          control={control}
          render={({ field }) => (
            <ThumbnailUploader
              value={field.value}
              onChange={(file) => field.onChange(file)}
              error={errors.thumbnail?.message as string | undefined}
              onValidationError={onThumbnailValidationError}
            />
          )}
        />
      </div>
    </div>
  );
}
