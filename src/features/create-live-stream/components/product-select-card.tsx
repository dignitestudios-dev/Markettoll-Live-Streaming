import React from "react";
import { SelectableProduct } from "../types/create-live-stream.types";
import { calculateAverageRating } from "../api/seller-products.service";
import { FaStar } from "react-icons/fa";
import { Check } from "lucide-react";

interface ProductSelectCardProps {
  product: SelectableProduct;
  isSelected: boolean;
  onToggle: (id: string) => void;
}

export default function ProductSelectCard({
  product,
  isSelected,
  onToggle,
}: ProductSelectCardProps) {
  const numericRating =
    typeof product?.rating === "number" && !isNaN(product.rating)
      ? product.rating
      : calculateAverageRating((product as any)?.avgRating, product?.rating);

  const formattedRating = numericRating > 0 ? numericRating.toFixed(1) : "0.0";

  return (
    <div
      onClick={() => onToggle(product.id)}
      className={`group relative flex flex-col p-3 rounded-[20px] bg-white border transition-all duration-200 cursor-pointer select-none ${
        isSelected
          ? "border-[#0084FF] ring-2 ring-[#0084FF]/25 shadow-[0_8px_24px_-6px_rgba(0,132,255,0.22)]"
          : "border-[#E5EEF9] shadow-[0_4px_18px_-6px_rgba(15,43,102,0.08)] hover:border-[#BFD7F8] hover:shadow-[0_10px_26px_-8px_rgba(15,43,102,0.14)] hover:-translate-y-0.5"
      }`}
    >
      {/* Product Image (Vertical/Portrait Card Layout) */}
      <div className="relative w-full aspect-[1/0.96] rounded-[14px] overflow-hidden bg-[#F8FAFC] mb-3">
        <img
          src={product.image}
          alt={product.name}
          loading="lazy"
          decoding="async"
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />

        {/* Selection indicator circle on top right */}
        <div className="absolute top-2.5 right-2.5 z-10">
          <div
            className={`w-[22px] h-[22px] rounded-full flex items-center justify-center border-[1.5px] transition-all shadow-xs ${
              isSelected
                ? "bg-[#0084FF] border-[#0084FF] shadow-[0_2px_8px_rgba(0,132,255,0.4)]"
                : "bg-white/95 border-[#B7C7DD] group-hover:border-[#0084FF]"
            }`}
          >
            {isSelected && (
              <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />
            )}
          </div>
        </div>

        {/* Discount Badge */}
        {product.discount && (
          <span className="absolute top-2.5 left-2.5 z-10 bg-[#FF3B30] text-white text-[10px] font-extrabold px-2 py-0.5 rounded-full shadow-sm">
            {product.discount}
          </span>
        )}
      </div>

      {/* Product Details */}
      <div className="flex flex-col flex-1 px-0.5">
        <h4 className="text-[15.5px] font-bold text-[#0F1E3A] leading-snug line-clamp-1 group-hover:text-[#0B57D0] transition-colors">
          {product.name}
        </h4>

        <span className="text-[12.5px] font-normal text-[#64748B] mt-0.5">
          {product.deliveryType}
        </span>

        {/* Stock and Sold Badge Row */}
        {(product.quantity !== undefined || product.quantitySold !== undefined) && (
          <div className="flex items-center gap-1.5 mt-2.5 flex-wrap">
            {product.quantity !== undefined && (
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#15803D] bg-[#E8F8EE] px-2.5 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                Stock: <span className="font-bold text-[#14532D]">{product.quantity}</span>
              </span>
            )}
            {product.quantitySold !== undefined && (
              <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[#334155] bg-[#EFF4FA] px-2.5 py-0.5 rounded-full">
                Sold: <span className="font-bold text-[#0F1E3A]">{product.quantitySold}</span>
              </span>
            )}
          </div>
        )}

        {/* Rating and Price Row */}
        <div className="flex items-center justify-between mt-auto pt-3">
          <div className="flex items-center gap-1.5">
            <FaStar className="text-[#F5B700] text-[14px]" />
            <span className="font-medium text-[#475569] text-[13px] tabular-nums">
              {formattedRating}
            </span>
          </div>

          <div className="flex items-baseline gap-1.5">
            <span className="text-[18px] font-extrabold text-[#0B57D0] tracking-tight tabular-nums">
              ${typeof product.price === "number" ? product.price.toFixed(2) : product.price}
            </span>
            {product.originalPrice !== undefined && product.originalPrice > product.price && (
              <span className="text-[11.5px] font-medium text-[#94A3B8] line-through tabular-nums">
                ${typeof product.originalPrice === "number" ? product.originalPrice.toFixed(2) : product.originalPrice}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
