import type { PixKeyType, UserSocials } from "@vippin/core/models/user";

export interface CreatorOnboardingFormData {
  name: string;
  birthDate: string;
  pixKey: string;
  pixKeyType: PixKeyType | "";
  creatorName: string;
  bio: string;
  socials: Partial<UserSocials>;
}

/** @deprecated Use CreatorOnboardingFormData */
export type OnboardingFormData = CreatorOnboardingFormData;

export const INITIAL_ONBOARDING_FORM: CreatorOnboardingFormData = {
  name: "",
  birthDate: "",
  pixKey: "",
  pixKeyType: "",
  creatorName: "",
  bio: "",
  socials: {},
};
