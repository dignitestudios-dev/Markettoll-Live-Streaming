"use client";

import React, { useState, useRef, useEffect } from "react";
import { useProductCategoriesQuery } from "../api/product-categories.queries";
import { ChevronDown, Check, Search, Folder, X } from "lucide-react";

interface CategoryCustomDropdownProps {
  value: string;
  onChange: (categoryName: string) => void;
  error?: string;
}

export default function CategoryCustomDropdown({
  value,
  onChange,
  error,
}: CategoryCustomDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  const { data: categories = [], isLoading, isFetching } = useProductCategoriesQuery();

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filteredCategories = categories.filter((cat) =>
    cat.name.toLowerCase().includes(searchTerm.toLowerCase().trim())
  );

  const selectedCategory = categories.find((cat) => cat.name === value);

  const handleSelect = (categoryName: string) => {
    onChange(categoryName);
    setIsOpen(false);
    setSearchTerm("");
  };

  return (
    <div ref={dropdownRef} className="relative w-full">
      {/* Dropdown Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`w-full h-[46px] px-3.5 rounded-[12px] bg-white border text-[13.5px] text-left flex items-center justify-between shadow-[inset_0_1px_2px_rgba(15,23,42,0.02)] transition-all cursor-pointer ${
          error
            ? "border-red-400 focus:border-red-500 focus:ring-[3px] focus:ring-red-400/15"
            : isOpen
            ? "border-[#0078E8] ring-[3px] ring-[#0078E8]/12"
            : "border-[#DCE5F2] hover:border-[#C5D5EA]"
        }`}
      >
        <div className="flex items-center gap-2.5 overflow-hidden">
          {selectedCategory?.image ? (
            <img
              src={selectedCategory.image}
              alt={selectedCategory.name}
              className="w-5 h-5 rounded-md object-cover border border-gray-100 shrink-0"
            />
          ) : (
            <Folder
              className="w-[17px] h-[17px] text-[#5B6B82] shrink-0"
              strokeWidth={1.9}
            />
          )}

          <span
            className={`truncate ${
              value ? "text-[#0F1E3A] font-medium" : "text-[#7C8BA1] font-normal"
            }`}
          >
            {value || "Select Category (optional)"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {value && (
            <span
              role="button"
              tabIndex={0}
              title="Clear category"
              onClick={(e) => {
                e.stopPropagation();
                onChange("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  onChange("");
                }
              }}
              className="w-5 h-5 rounded-full hover:bg-slate-100 text-[#64748B] hover:text-red-500 flex items-center justify-center transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <ChevronDown
            className={`w-[18px] h-[18px] text-[#334155] transition-transform duration-200 shrink-0 ${
              isOpen ? "rotate-180 text-[#0B57D0]" : ""
            }`}
            strokeWidth={2}
          />
        </div>
      </button>

      {/* Custom Dropdown Menu Panel */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-[54px] z-50 p-2 bg-white border border-[#E2ECFA] rounded-[16px] shadow-[0_14px_36px_-8px_rgba(15,43,102,0.16)]">
          {/* Search Filter Input (if categories > 4) */}
          {categories.length > 4 && (
            <div className="relative mb-2">
              <input
                type="text"
                placeholder="Search category..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full h-9 pl-9 pr-3 rounded-[10px] bg-[#F8FAFD] border border-[#DCE5F2] text-xs text-[#1E293B] placeholder:text-[#7C8BA1] outline-none focus:border-[#0078E8] focus:bg-white transition-all"
              />
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B] pointer-events-none" />
            </div>
          )}

          {/* Categories List */}
          <div className="max-h-[220px] overflow-y-auto flex flex-col gap-0.5 pr-0.5">
            {isLoading || (isFetching && categories.length === 0) ? (
              <div className="p-4 text-center text-xs font-medium text-[#64748B] flex items-center justify-center gap-2">
                <div className="w-4 h-4 border-2 border-[#0078E8] border-t-transparent rounded-full animate-spin" />
                Loading categories...
              </div>
            ) : filteredCategories.length > 0 ? (
              filteredCategories.map((cat) => {
                const isSelected = cat.name === value;
                return (
                  <button
                    key={cat._id}
                    type="button"
                    onClick={() => handleSelect(cat.name)}
                    className={`w-full px-3 py-2.5 rounded-[10px] text-[13px] text-left flex items-center justify-between transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-[#E8F2FF] text-[#0B57D0] font-semibold"
                        : "text-[#334155] font-medium hover:bg-[#F5F9FF] hover:text-[#0B57D0]"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 overflow-hidden">
                      {cat.image ? (
                        <img
                          src={cat.image}
                          alt={cat.name}
                          className="w-5 h-5 rounded-md object-cover border border-gray-100 shrink-0"
                        />
                      ) : (
                        <Folder
                          className={`w-4 h-4 shrink-0 ${
                            isSelected ? "text-[#0B57D0]" : "text-[#64748B]"
                          }`}
                          strokeWidth={1.9}
                        />
                      )}
                      <span className="truncate">{cat.name}</span>
                    </div>

                    {isSelected && (
                      <Check
                        className="w-4 h-4 text-[#0B57D0] shrink-0"
                        strokeWidth={2.5}
                      />
                    )}
                  </button>
                );
              })
            ) : (
              <div className="p-4 text-center text-xs text-[#64748B]">
                No categories found
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
