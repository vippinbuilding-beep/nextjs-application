"use client";

import { ptBR } from "date-fns/locale";
import { CalendarIcon } from "lucide-react";
import { useState } from "react";

import { formatDateInput, parseDateInput, toDateInput } from "@/lib/forms/date-time";
import { Calendar } from "@vippin/ui/calendar";
import { cn } from "@vippin/ui/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@vippin/ui/popover";

export interface DateFieldProps {
  id?: string;
  /** Date value in `yyyy-mm-dd` format (or empty string). */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  /** Optional controlled open state (e.g. opened from a quick shortcut pill). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  invalid?: boolean;
  triggerRef?: React.Ref<HTMLButtonElement>;
  className?: string;
}

/**
 * Date picker in Brazilian format (`dd/mm/yyyy`), keeping `yyyy-mm-dd` as the value.
 * Styled identically to `SelectTrigger` so it pairs naturally with `TimeField` and `Select`.
 */
export function DateField({
  id,
  value,
  onChange,
  placeholder = "Selecione uma data",
  required,
  disabled,
  open: controlledOpen,
  onOpenChange,
  invalid,
  triggerRef,
  className,
}: DateFieldProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const selected = parseDateInput(value);
  const formatted = formatDateInput(value);

  return (
    <Popover open={open} onOpenChange={(next) => !disabled && setOpen(next)}>
      <PopoverTrigger asChild>
        <button
          ref={triggerRef}
          id={id}
          type="button"
          disabled={disabled}
          data-invalid={invalid ? "" : undefined}
          data-placeholder={!formatted ? "" : undefined}
          className={cn(
            "border border-input flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-xl bg-card px-3.5 py-1 text-base font-medium whitespace-nowrap shadow-elevated-sm transition-transform duration-150 ease-spring outline-none disabled:cursor-not-allowed disabled:opacity-50 data-invalid:border-destructive data-placeholder:text-muted-foreground md:text-sm",
            "focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/20 active:scale-[.97]",
            className
          )}
        >
          <span className="truncate tabular-nums">{formatted || placeholder}</span>
          <CalendarIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <Calendar
          mode="single"
          locale={ptBR}
          defaultMonth={selected}
          selected={selected}
          onSelect={(day) => {
            if (day) {
              onChange(toDateInput(day));
              setOpen(false);
            } else if (!required) {
              onChange("");
              setOpen(false);
            } else {
              setOpen(false);
            }
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
