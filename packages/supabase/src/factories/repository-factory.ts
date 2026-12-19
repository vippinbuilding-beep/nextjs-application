import type { MemberAreaReviewRepository } from "@vippin/core/repositories/member-area-review-repository";
import { SupabaseMemberAreaReviewRepository } from "../infrastructure/supabase/supabase-member-area-review-repository";
import type { MemberAreaMediaRepository } from "@vippin/core/repositories/member-area-media-repository";
import { SupabaseMemberAreaMediaRepository } from "../infrastructure/supabase/supabase-member-area-media-repository";
import type { RecordingRepository } from "@vippin/core/repositories/recording-repository";
import { SupabaseRecordingRepository } from "../infrastructure/supabase/supabase-recording-repository";
import type { CreatorRepository } from "@vippin/core/repositories/creator-repository";
import type { AskMeQuestionRepository } from "@vippin/core/repositories/ask-me-repository";
import type { AuthRepository } from "@vippin/core/repositories/auth-repository";
import type { CommunityRepository } from "@vippin/core/repositories/community-repository";
import type { JobBoardRepository } from "@vippin/core/repositories/job-board-repository";
import type { MemberAreaRepository } from "@vippin/core/repositories/member-area-repository";
import type { MemberEventRepository } from "@vippin/core/repositories/member-event-repository";
import type { NotificationRepository } from "@vippin/core/repositories/notification-repository";
import type { ProfileLinkRepository } from "@vippin/core/repositories/profile-link-repository";
import type { ProductProgressRepository } from "@vippin/core/repositories/product-progress-repository";
import type { ProductRepository } from "@vippin/core/repositories/product-repository";
import type { SellerTermsRepository } from "@vippin/core/repositories/seller-terms-repository";
import type { UserRepository } from "@vippin/core/repositories/user-repository";
import { SupabaseAskMeQuestionRepository } from "../infrastructure/supabase/supabase-ask-me-repository";
import { SupabaseAuthRepository } from "../infrastructure/supabase/supabase-auth-repository";
import { SupabaseCommunityRepository } from "../infrastructure/supabase/supabase-community-repository";
import { SupabaseCreatorRepository } from "../infrastructure/supabase/supabase-creator-repository";
import { SupabaseJobBoardRepository } from "../infrastructure/supabase/supabase-job-board-repository";
import { supabase } from "../client/client";
import { SupabaseMemberAreaRepository } from "../infrastructure/supabase/supabase-member-area-repository";
import { SupabaseMemberEventRepository } from "../infrastructure/supabase/supabase-member-event-repository";
import { SupabaseNotificationRepository } from "../infrastructure/supabase/supabase-notification-repository";
import { SupabaseProfileLinkRepository } from "../infrastructure/supabase/supabase-profile-link-repository";
import { SupabaseProductProgressRepository } from "../infrastructure/supabase/supabase-product-progress-repository";
import { SupabaseProductRepository } from "../infrastructure/supabase/supabase-product-repository";
import { SupabaseSellerTermsRepository } from "../infrastructure/supabase/supabase-seller-terms-repository";
import { SupabaseUserRepository } from "../infrastructure/supabase/supabase-user-repository";

/**
 * Single composition root for picking backend implementations.
 *
 * To migrate to a different backend later:
 *   1. Add a new implementation under `src/infrastructure/<backend>/` that
 *      satisfies the same repository interface.
 *   2. Swap the constructor calls below. Nothing else in the app changes.
 */
export const authRepository: AuthRepository = new SupabaseAuthRepository();
export const creatorRepository: CreatorRepository = new SupabaseCreatorRepository();
export const userRepository: UserRepository = new SupabaseUserRepository();
export const productRepository: ProductRepository = new SupabaseProductRepository();
export const productProgressRepository: ProductProgressRepository =
  new SupabaseProductProgressRepository();
export const profileLinkRepository: ProfileLinkRepository =
  new SupabaseProfileLinkRepository();
export const askMeQuestionRepository: AskMeQuestionRepository =
  new SupabaseAskMeQuestionRepository(supabase);
export const notificationRepository: NotificationRepository =
  new SupabaseNotificationRepository();
export const sellerTermsRepository: SellerTermsRepository =
  new SupabaseSellerTermsRepository(supabase);
export const memberAreaRepository: MemberAreaRepository =
  new SupabaseMemberAreaRepository();
export const communityRepository: CommunityRepository =
  new SupabaseCommunityRepository();
export const memberEventRepository: MemberEventRepository =
  new SupabaseMemberEventRepository();
export const recordingRepository: RecordingRepository = new SupabaseRecordingRepository(supabase);
export const jobBoardRepository: JobBoardRepository = new SupabaseJobBoardRepository();
export const memberAreaReviewRepository: MemberAreaReviewRepository = new SupabaseMemberAreaReviewRepository(supabase);
export const memberAreaMediaRepository: MemberAreaMediaRepository = new SupabaseMemberAreaMediaRepository(supabase);
