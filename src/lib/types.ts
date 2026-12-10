export type PostKind = 'ask' | 'give';
export type Audience = 'block' | 'nearby' | 'private';
export type PostStatus = 'open' | 'matched' | 'closed';
export type BlockKind = 'estate' | 'campus' | 'association' | 'squad' | 'workplace' | 'other';

export type Profile = {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  roles: string[];
  trades: string[];
  interests: string[];
  area_name: string | null;
  approx_lat: number | null;
  approx_lng: number | null;
  notify_push: boolean;
  notify_email: boolean;
  onboarded: boolean;
  current_streak: number;
  longest_streak: number;
  last_active_day: string | null;
  points: number;
  suspended_until: string | null;
  suspension_reason: string | null;
  display_currency: string | null;
};

export type Block = {
  id: string;
  name: string;
  kind: BlockKind;
  description: string | null;
  area_name: string | null;
  is_public: boolean;
  invite_code: string;
  created_by: string;
};

export type FeedPost = {
  id: string;
  author_id: string;
  author_name: string | null;
  kind: PostKind;
  category: string;
  title: string;
  body: string | null;
  photo_url: string | null;
  audience: Audience;
  block_id: string | null;
  block_name: string | null;
  area_name: string | null;
  distance_km: number | null;
  status: PostStatus;
  response_count: number;
  neebo_hour: boolean;
  visible_from: string;
  created_at: string;
};

export type Response = {
  id: string;
  post_id: string;
  responder_id: string;
  message: string | null;
  status: 'pending' | 'chosen' | 'declined';
  conversation_id: string | null;
  created_at: string;
  responder?: { display_name: string | null; area_name: string | null } | null;
};

export type Message = {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  body: string;
  created_at: string;
};
