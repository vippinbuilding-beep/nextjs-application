"use client";

import { useMemo } from "react";

import { timeOptions } from "@/lib/forms/date-time";
import { cn } from "@vippin/ui/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@vippin/ui/select";

export interface TimeFieldProps {
  id?: string;
  /** Time value in 24 h `HH:mm` format. */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * 24-hour time selector in 15-minute steps (`00:00` to `23:45`), keeping any off-grid
 * value already set. The Select opens aligned on the selected time.
 */
export function TimeField({
  id,
  value,
  onChange,
  placeholder = "Selecione um horário",
  required,
  disabled,
  className,
}: TimeFieldProps) {
  const options = useMemo(() => timeOptions(value), [value]);

  return (
    <Select
      value={value}
      onValueChange={onChange}
      required={required}
      disabled={disabled}
    >
      <SelectTrigger id={id} className={cn("tabular-nums", className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent className="max-h-[min(16rem,var(--radix-select-content-available-height))]">
        {options.map((option) => (
          <SelectItem
            key={option}
            value={option}
            className="tabular-nums"
          >
            {option}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
