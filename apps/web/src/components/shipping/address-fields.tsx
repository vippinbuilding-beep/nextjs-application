"use client";

import { useState } from "react";

import {
  BR_STATES,
  formatCep,
  onlyDigits,
} from "@vippin/core/domain/br-documents";
import { Input } from "@vippin/ui/input";
import { Label } from "@vippin/ui/label";
import { cn } from "@vippin/ui/lib/utils";
import { Loading } from "@vippin/ui/loading";

import {
  EMPTY_ADDRESS,
  formatDocument,
  formatPhone,
  toAddressPayload,
  validateAddressForm,
  type AddressFormValue,
  type AddressPayload,
} from "@/lib/shipping/address-form";

export {
  EMPTY_ADDRESS,
  formatDocument,
  formatPhone,
  toAddressPayload,
  validateAddressForm,
  type AddressFormValue,
  type AddressPayload,
};

interface ViaCepResponse {
  erro?: boolean;
  logradouro?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
}

interface AddressFieldsProps {
  idPrefix: string;
  value: AddressFormValue;
  onChange: (value: AddressFormValue) => void;
  disabled?: boolean;
  /** Labels the person field ("Nome do destinatário", "Nome do remetente"). */
  nameLabel?: string;
  /** Called after a successful CEP lookup (e.g. to re-quote freight). */
  onPostalCodeResolved?: (postalCode: string) => void;
  /** Optional class names to adapt the fields to dark/modal surfaces. */
  className?: string;
  labelClassName?: string;
  inputClassName?: string;
  /** Hide CEP and address (only name, document and phone). Default: shown. */
  showAddress?: boolean;
}

/**
 * Brazilian address + document fields with CEP auto-fill (ViaCEP, browser
 * side). Reused by the creator's sender form, physical checkout, and member
 * subscription checkout.
 */
export function AddressFields({
  idPrefix,
  value,
  onChange,
  disabled,
  nameLabel = "Nome completo",
  onPostalCodeResolved,
  className,
  labelClassName,
  inputClassName,
  showAddress = true,
}: AddressFieldsProps) {
  const [lookingUp, setLookingUp] = useState(false);

  function set<K extends keyof AddressFormValue>(key: K, next: AddressFormValue[K]) {
    onChange({ ...value, [key]: next });
  }

  async function handleCepChange(raw: string) {
    const formatted = formatCep(raw);
    const next = { ...value, postalCode: formatted };
    onChange(next);

    const digits = onlyDigits(formatted);
    if (digits.length !== 8) return;
    setLookingUp(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const data = (await res.json()) as ViaCepResponse;
      if (!data.erro) {
        onChange({
          ...next,
          street: data.logradouro || next.street,
          district: data.bairro || next.district,
          city: data.localidade || next.city,
          state: data.uf || next.state,
        });
      }
      onPostalCodeResolved?.(digits);
    } catch {
      onPostalCodeResolved?.(digits);
    } finally {
      setLookingUp(false);
    }
  }

  const id = (key: string) => `${idPrefix}-${key}`;

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-col gap-2">
        <Label htmlFor={id("name")} className={labelClassName}>
          {nameLabel}
        </Label>
        <Input
          id={id("name")}
          value={value.name}
          onChange={(e) => set("name", e.target.value.slice(0, 80))}
          autoComplete="name"
          disabled={disabled}
          className={inputClassName}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-2">
          <Label htmlFor={id("document")} className={labelClassName}>
            CPF ou CNPJ
          </Label>
          <Input
            id={id("document")}
            inputMode="numeric"
            value={formatDocument(value.document)}
            onChange={(e) => set("document", e.target.value)}
            placeholder="000.000.000-00"
            disabled={disabled}
            className={inputClassName}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={id("phone")} className={labelClassName}>
            Telefone
          </Label>
          <Input
            id={id("phone")}
            inputMode="tel"
            value={formatPhone(value.phone)}
            onChange={(e) => set("phone", e.target.value)}
            placeholder="(11) 91234-5678"
            autoComplete="tel"
            disabled={disabled}
            className={inputClassName}
          />
        </div>
      </div>

      {showAddress && (
        <>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor={id("cep")} className={labelClassName}>
            CEP
          </Label>
          <Input
            id={id("cep")}
            inputMode="numeric"
            value={formatCep(value.postalCode)}
            onChange={(e) => void handleCepChange(e.target.value)}
            placeholder="00000-000"
            autoComplete="postal-code"
            disabled={disabled}
            className={inputClassName}
          />
        </div>
        {lookingUp && (
          <span className="text-muted-foreground flex h-10 items-center gap-2 text-sm">
            <Loading /> Buscando...
          </span>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor={id("street")} className={labelClassName}>
          Rua
        </Label>
        <Input
          id={id("street")}
          value={value.street}
          onChange={(e) => set("street", e.target.value.slice(0, 120))}
          autoComplete="address-line1"
          disabled={disabled}
          className={inputClassName}
        />
      </div>

      <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor={id("number")} className={labelClassName}>
            Número
          </Label>
          <Input
            id={id("number")}
            value={value.number}
            onChange={(e) => set("number", e.target.value.slice(0, 10))}
            disabled={disabled}
            className={inputClassName}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={id("complement")} className={labelClassName}>
            Complemento (opcional)
          </Label>
          <Input
            id={id("complement")}
            value={value.complement}
            onChange={(e) => set("complement", e.target.value.slice(0, 60))}
            autoComplete="address-line2"
            disabled={disabled}
            className={inputClassName}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem]">
        <div className="flex flex-col gap-2">
          <Label htmlFor={id("district")} className={labelClassName}>
            Bairro
          </Label>
          <Input
            id={id("district")}
            value={value.district}
            onChange={(e) => set("district", e.target.value.slice(0, 60))}
            disabled={disabled}
            className={inputClassName}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={id("city")} className={labelClassName}>
            Cidade
          </Label>
          <Input
            id={id("city")}
            value={value.city}
            onChange={(e) => set("city", e.target.value.slice(0, 60))}
            autoComplete="address-level2"
            disabled={disabled}
            className={inputClassName}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={id("state")} className={labelClassName}>
            UF
          </Label>
          <Input
            id={id("state")}
            list={id("states")}
            value={value.state}
            onChange={(e) =>
              set("state", e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2))
            }
            autoComplete="address-level1"
            disabled={disabled}
            className={inputClassName}
          />
          <datalist id={id("states")}>
            {BR_STATES.map((uf) => (
              <option key={uf} value={uf} />
            ))}
          </datalist>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
