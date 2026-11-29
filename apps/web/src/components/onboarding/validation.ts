import { cpf, cnpj } from "cpf-cnpj-validator";

import type { PixKeyType, UserSocials } from "@vippin/core/models/user";

import type { OnboardingFormData } from "./types";
import {
  PROFILE_MIN_AGE_YEARS,
  validateBirthDateAge,
} from "@/lib/profile/birth-date";

export const ONBOARDING_LIMITS = {
  name: { min: 3, max: 80 },
  consumerName: { min: 3, max: 80 },
  creatorName: { min: 2, max: 40 },
  bio: { max: 120 },
  // CPF formatado tem 14 caracteres, CNPJ formatado tem 18.
  pixKey: { min: 14, max: 18 },
  social: { min: 3, max: 120 },
  minAgeYears: PROFILE_MIN_AGE_YEARS,
} as const;

const SOCIAL_LABELS: Record<keyof UserSocials, string> = {
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  x: "X (Twitter)",
  twitch: "Twitch",
};

interface SocialConfig {
  // Hosts aceitos quando o usuário cola uma URL (sem o "www.").
  hosts: string[];
  // Host usado para montar a URL canônica a partir de um @usuário.
  canonicalHost: string;
  // Prefixo de caminho usado ao montar a URL a partir de um @usuário.
  // Ex.: TikTok/YouTube usam "@" no caminho; LinkedIn usa "in/".
  handlePrefix: string;
  // Caracteres válidos para o @usuário (já sem o "@" inicial).
  handlePattern: RegExp;
}

const SOCIAL_CONFIG: Record<keyof UserSocials, SocialConfig> = {
  instagram: {
    hosts: ["instagram.com"],
    canonicalHost: "instagram.com",
    handlePrefix: "",
    handlePattern: /^[a-zA-Z0-9._]{2,30}$/,
  },
  tiktok: {
    hosts: ["tiktok.com"],
    canonicalHost: "tiktok.com",
    handlePrefix: "@",
    handlePattern: /^[a-zA-Z0-9._]{2,24}$/,
  },
  youtube: {
    hosts: ["youtube.com"],
    canonicalHost: "youtube.com",
    handlePrefix: "@",
    handlePattern: /^[a-zA-Z0-9._-]{3,30}$/,
  },
  linkedin: {
    hosts: ["linkedin.com"],
    canonicalHost: "linkedin.com",
    handlePrefix: "in/",
    handlePattern: /^[a-zA-Z0-9-]{3,100}$/,
  },
  x: {
    hosts: ["x.com", "twitter.com"],
    canonicalHost: "x.com",
    handlePrefix: "",
    handlePattern: /^[a-zA-Z0-9_]{1,15}$/,
  },
  twitch: {
    hosts: ["twitch.tv"],
    canonicalHost: "twitch.tv",
    handlePrefix: "",
    handlePattern: /^[a-zA-Z0-9_]{3,25}$/,
  },
};

const KNOWN_SOCIAL_HOSTS = new Set(
  Object.values(SOCIAL_CONFIG).flatMap((config) => config.hosts)
);

function isBetween(value: string, min: number, max: number): boolean {
  return value.length >= min && value.length <= max;
}

export const ONBOARDING_AT_SIGN_ERROR = "O caractere @ não é permitido";

export function stripAtSign(value: string): string {
  return value.replace(/@/g, "");
}

function validateNoAtSign(value: string): string | null {
  if (value.includes("@")) {
    return ONBOARDING_AT_SIGN_ERROR;
  }
  return null;
}

/** Insere separadores nas posições indicadas (0-indexed pelos caracteres crus). */
function applyMask(chars: string, separators: Record<number, string>): string {
  let output = "";
  for (let i = 0; i < chars.length; i += 1) {
    if (separators[i]) output += separators[i];
    output += chars[i];
  }
  return output;
}

/**
 * Aplica a máscara de CPF (000.000.000-00) ou CNPJ (00.000.000/0000-00)
 * conforme o usuário digita.
 *
 * O CPF é sempre numérico (até 11 dígitos). O CNPJ segue o formato da Nota
 * Técnica RFB 49/2024: as 12 primeiras posições podem ser letras (A-Z) ou
 * dígitos e os 2 últimos (DVs) são sempre numéricos. Qualquer letra digitada
 * faz o valor ser tratado como CNPJ.
 */
export function formatPixKey(value: string): string {
  const raw = value.toUpperCase().replace(/[^0-9A-Z]/g, "");
  const hasLetters = /[A-Z]/.test(raw);

  if (!hasLetters && raw.length <= 11) {
    return applyMask(raw.slice(0, 11), { 3: ".", 6: ".", 9: "-" });
  }

  const base = raw.slice(0, 12);
  const verifierDigits = raw.slice(12, 14).replace(/\D/g, "");
  return applyMask(base + verifierDigits, { 2: ".", 5: ".", 8: "/", 12: "-" });
}

function isValidCpf(value: string): boolean {
  return cpf.isValid(value);
}

function isValidCnpj(value: string): boolean {
  return cnpj.isValid(value);
}

export function inferPixKeyType(value: string): PixKeyType | "" {
  const normalizedValue = value.trim();
  if (isValidCpf(normalizedValue)) return "CPF";
  if (isValidCnpj(normalizedValue)) return "CNPJ";
  return "";
}

function parseSocialUrl(value: string): URL | null {
  try {
    return new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
}

function baseHost(hostname: string): string {
  return hostname.replace(/^www\./, "").toLowerCase();
}

function isAllowedSocialHost(key: keyof UserSocials, hostname: string): boolean {
  const host = baseHost(hostname);
  return SOCIAL_CONFIG[key].hosts.some(
    (allowedHost) => host === allowedHost || host.endsWith(`.${allowedHost}`)
  );
}

function isKnownSocialHost(hostname: string): boolean {
  const host = baseHost(hostname);
  return [...KNOWN_SOCIAL_HOSTS].some(
    (knownHost) => host === knownHost || host.endsWith(`.${knownHost}`)
  );
}

/**
 * Converte o que o usuário digitou (um @usuário, um slug, ou uma URL completa,
 * com ou sem protocolo/www/tracking) na URL canônica da rede social.
 *
 * - URL de outra plataforma (ex.: link do Instagram no campo do YouTube): rejeita.
 * - URL da própria plataforma: preserva o caminho do perfil/canal e descarta
 *   protocolo, "www", querystring e barra final.
 * - @usuário ou slug: monta a URL canônica da plataforma.
 *
 * Retorna `null` quando o valor não é um perfil válido para a rede informada.
 */
export function normalizeSocialValue(key: keyof UserSocials, value: string): string | null {
  const trimmed = value.trim();
  if (!isBetween(trimmed, ONBOARDING_LIMITS.social.min, ONBOARDING_LIMITS.social.max)) {
    return null;
  }

  const config = SOCIAL_CONFIG[key];
  const url = parseSocialUrl(trimmed);

  if (url && isKnownSocialHost(url.hostname)) {
    if (!isAllowedSocialHost(key, url.hostname)) return null;
    const path = url.pathname.replace(/^\/+|\/+$/g, "");
    if (!path) return null;
    return `https://${config.canonicalHost}/${path}`;
  }

  const handle = trimmed.replace(/^@+/, "");
  if (!config.handlePattern.test(handle)) return null;
  return `https://${config.canonicalHost}/${config.handlePrefix}${handle}`;
}

export function normalizeOnboardingForm(form: OnboardingFormData): OnboardingFormData {
  const socials = Object.entries(form.socials).reduce<Partial<UserSocials>>((acc, [key, value]) => {
    const socialKey = key as keyof UserSocials;
    const trimmedValue = value?.trim();
    if (trimmedValue) {
      // Salva a URL canônica quando válida; caso contrário mantém o que foi
      // digitado para a etapa de validação sinalizar o erro ao usuário.
      acc[socialKey] = normalizeSocialValue(socialKey, trimmedValue) ?? trimmedValue;
    }
    return acc;
  }, {});

  return {
    name: form.name.trim(),
    birthDate: form.birthDate,
    pixKey: form.pixKey.trim(),
    pixKeyType: form.pixKeyType,
    creatorName: form.creatorName.trim(),
    bio: form.bio.trim(),
    socials,
  };
}

export function validateConsumerName(name: string): string | null {
  const trimmed = name.trim();

  const atSignError = validateNoAtSign(trimmed);
  if (atSignError) return atSignError;

  if (trimmed.length < ONBOARDING_LIMITS.consumerName.min) {
    return `O nome precisa ter pelo menos ${ONBOARDING_LIMITS.consumerName.min} caracteres`;
  }
  if (trimmed.length > ONBOARDING_LIMITS.consumerName.max) {
    return `O nome pode ter no máximo ${ONBOARDING_LIMITS.consumerName.max} caracteres`;
  }
  return null;
}

/**
 * Valida o perfil do criador. Só o nome público é obrigatório; nome legal,
 * data de nascimento e chave PIX são opcionais aqui (o criador preenche aos
 * poucos), mas quando preenchidos precisam estar no formato certo. Eles são
 * exigidos na hora de vender: veja `validateCreatorPayoutDetails`.
 */
export function validateCreatorProfileStep(form: OnboardingFormData): string | null {
  const normalizedForm = normalizeOnboardingForm(form);

  const nameAtSignError = validateNoAtSign(normalizedForm.name);
  if (nameAtSignError) return nameAtSignError;

  const creatorNameAtSignError = validateNoAtSign(normalizedForm.creatorName);
  if (creatorNameAtSignError) return creatorNameAtSignError;

  if (
    !isBetween(
      normalizedForm.creatorName,
      ONBOARDING_LIMITS.creatorName.min,
      ONBOARDING_LIMITS.creatorName.max
    )
  ) {
    return `O nome público precisa ter entre ${ONBOARDING_LIMITS.creatorName.min} e ${ONBOARDING_LIMITS.creatorName.max} caracteres`;
  }

  if (
    normalizedForm.name &&
    !isBetween(normalizedForm.name, ONBOARDING_LIMITS.name.min, ONBOARDING_LIMITS.name.max)
  ) {
    return `O nome precisa ter entre ${ONBOARDING_LIMITS.name.min} e ${ONBOARDING_LIMITS.name.max} caracteres`;
  }

  if (normalizedForm.bio.length > ONBOARDING_LIMITS.bio.max) {
    return `A bio pode ter no máximo ${ONBOARDING_LIMITS.bio.max} caracteres`;
  }

  if (normalizedForm.birthDate) {
    const birthDateError = validateBirthDateAge(normalizedForm.birthDate);
    if (birthDateError) return birthDateError;
  }

  if (normalizedForm.pixKey && !inferPixKeyType(normalizedForm.pixKey)) {
    return "Informe um CPF ou CNPJ válido";
  }

  return null;
}

/**
 * Dados para receber: obrigatórios só para vender (publicar produto, ligar o
 * "Me pergunte") e sacar. Retorna a mensagem do primeiro que falta.
 */
export function validateCreatorPayoutDetails(
  form: Pick<OnboardingFormData, "name" | "birthDate" | "pixKey">
): string | null {
  if (!form.name.trim()) return "Informe seu nome completo";
  if (!form.birthDate) return "Informe sua data de nascimento";
  if (!inferPixKeyType(form.pixKey.trim())) return "Informe sua chave PIX (CPF ou CNPJ)";
  return null;
}

/** @deprecated Use validateCreatorProfileStep */
export const validateProfileStep = validateCreatorProfileStep;

/** Redes sociais são opcionais; as preenchidas precisam ser válidas. */
export function validateSocialsStep(socials: Partial<UserSocials>): string | null {
  const entries = Object.entries(socials).filter(([, value]) => value?.trim());

  const invalidSocial = entries.find(
    ([key, value]) => normalizeSocialValue(key as keyof UserSocials, value?.trim() ?? "") === null
  );

  if (invalidSocial) {
    const label = SOCIAL_LABELS[invalidSocial[0] as keyof UserSocials];
    return `Informe um usuário ou link válido para ${label}`;
  }

  return null;
}
