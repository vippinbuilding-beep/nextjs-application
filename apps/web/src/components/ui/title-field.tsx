"use client";

import { useLayoutEffect, useRef } from "react";

import { Label } from "@vippin/ui/label";
import { cn } from "@vippin/ui/lib/utils";

interface TitleFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder: string;
  maxLength?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Visual prefix rendered inline before the title (e.g. `#` for community channels). */
  prefix?: React.ReactNode;
  /** Compact scale for dialogs; default is 28-32px editorial size. */
  size?: "page" | "dialog";
  error?: string | null;
  hint?: React.ReactNode;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
  className?: string;
}

/**
 * Frameless document-style title field with a hairline underline that expands on focus.
 * Auto-grows vertically so long titles stay readable without horizontal scrolling.
 */
export function TitleField({
  id,
  label,
  value,
  onChange,
  onBlur,
  placeholder,
  maxLength,
  disabled = false,
  autoFocus = false,
  prefix,
  size = "page",
  error,
  hint,
  inputRef,
  className,
}: TitleFieldProps) {
  const internalRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = inputRef ?? internalRef;

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value, size, textareaRef]);

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Label htmlFor={id} className="sr-only">
        {label}
      </Label>
      <div className="group relative flex items-baseline gap-1.5 border-b border-border/70 pb-2.5">
        {prefix && (
          <span
            aria-hidden
            className={cn(
              "text-muted-foreground shrink-0 font-semibold select-none",
              size === "page" ? "text-[28px] leading-[1.15] sm:text-[32px]" : "text-2xl leading-[1.2] sm:text-[26px]",
            )}
          >
            {prefix}
          </span>
        )}
        <textarea
          ref={textareaRef}
          id={id}
          rows={1}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          disabled={disabled}
          autoFocus={autoFocus}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => {
            const singleLine = e.target.value.replace(/[\r\n]+/g, " ");
            onChange(maxLength ? singleLine.slice(0, maxLength) : singleLine);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
            }
          }}
          onBlur={onBlur}
          className={cn(
            "placeholder:text-muted-foreground/55 text-foreground w-full resize-none overflow-hidden bg-transparent px-0 py-0.5 font-semibold tracking-[-0.025em] outline-none disabled:cursor-not-allowed disabled:opacity-50",
            size === "page"
              ? "text-[28px] leading-[1.15] sm:text-[32px]"
              : "text-2xl leading-[1.2] sm:text-[26px]",
          )}
        />
        <span
          aria-hidden
          className={cn(
            "ease-spring-soft pointer-events-none absolute inset-x-0 -bottom-px h-[1.5px] origin-left scale-x-0 transition-transform duration-200 group-focus-within:scale-x-100",
            error ? "bg-destructive scale-x-100" : "bg-foreground",
          )}
        />
      </div>

      {error ? (
        <p id={`${id}-error`} role="alert" className="text-destructive text-[13px] font-medium">
          {error}
        </p>
      ) : hint ? (
        <div className="text-muted-foreground text-[13px]">{hint}</div>
      ) : null}
    </div>
  );
}
