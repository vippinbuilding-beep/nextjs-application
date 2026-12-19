import {
  isValidBrPhone,
  isValidBrState,
  isValidCep,
  isValidCpfOrCnpj,
  onlyDigits,
} from "@vippin/core/domain/br-documents";

export interface AddressFormValue {
  name: string;
  document: string;
  phone: string;
  postalCode: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
}

export interface AddressPayload {
  name: string;
  document: string;
  phone: string;
  postalCode: string;
  street: string;
  number: string;
  complement?: string;
  district: string;
  city: string;
  state: string;
}

export const EMPTY_ADDRESS: AddressFormValue = {
  name: "",
  document: "",
  phone: "",
  postalCode: "",
  street: "",
  number: "",
  complement: "",
  district: "",
  city: "",
  state: "",
};

export function formatDocument(value: string): string {
  const d = onlyDigits(value).slice(0, 14);
  if (d.length <= 11) {
    return d
      .replace(/^(\d{3})(\d)/, "$1.$2")
      .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
      .replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
  }
  return d
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d{1,2})$/, "$1-$2");
}

export function formatPhone(value: string): string {
  const d = onlyDigits(value).slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** Client-side validation (UX only — the server validates again). */
export function validateAddressForm(
  value: AddressFormValue,
  options: { address?: boolean } = {},
): string | null {
  if (value.name.trim().length < 3) return "Informe o nome completo.";
  if (!isValidCpfOrCnpj(value.document)) return "CPF ou CNPJ inválido.";
  if (!isValidBrPhone(value.phone)) return "Telefone inválido (DDD + número).";
  if (options.address === false) return null;
  if (!isValidCep(value.postalCode)) return "CEP inválido.";
  if (value.street.trim().length < 2) return "Informe a rua.";
  if (!value.number.trim()) return "Informe o número (ou S/N).";
  if (value.district.trim().length < 2) return "Informe o bairro.";
  if (value.city.trim().length < 2) return "Informe a cidade.";
  if (!isValidBrState(value.state)) return "Informe a UF.";
  return null;
}

/** Payload with digits-only document/phone/CEP. */
export function toAddressPayload(value: AddressFormValue): AddressPayload {
  return {
    name: value.name.trim(),
    document: onlyDigits(value.document),
    phone: onlyDigits(value.phone),
    postalCode: onlyDigits(value.postalCode),
    street: value.street.trim(),
    number: value.number.trim(),
    complement: value.complement.trim() || undefined,
    district: value.district.trim(),
    city: value.city.trim(),
    state: value.state.trim().toUpperCase(),
  };
}
