export type UserRole =
  | "super_admin"
  | "management"
  | "admission_manager"
  | "counsellor"
  | "marketing"
  | "staff_viewer";

export type LeadStatus =
  | "inquiry_received"
  | "counselling_in_progress"
  | "counselling_completed"
  | "no_response"
  | "not_interested"
  | "invalid"
  | "course_not_started"
  | "registration_unpaid"
  | "registered_paid_reg_fee"
  | "withdrawn"
  | "dropped"
  // Legacy statuses kept for backward compatibility with existing data.
  | "unable_to_reach"
  | "contacted_info_shared"
  | "need_time_follow_up"
  | "refer_to_management"
  | "on_discussions"
  | "registered_closed"
  | "registered_dropped_out";

export type HighestQualification =
  | "o_level"
  | "a_level"
  | "30_year_above"
  | "other";

export type NotInterestedReason =
  | "financial_issues"
  | "employer_issues"
  | "class_schedule_issues"
  | "other";

export type CounsellingCheckKey =
  | "website_details"
  | "mer"
  | "policies"
  | "fee_structure"
  | "attendance";

export type CounsellingChecks = Partial<Record<CounsellingCheckKey, boolean>>;

export type LeadSource =
  | "tiktok_dm"
  | "print_media"
  | "tiktok_ads"
  | "meta_ads"
  | "refer_by_student"
  | "refer_by_assignees_friend"
  | "refer_by_agent"
  | "owwa"
  | "facebook_organic"
  | "website"
  | "direct_calls_whatsapp"
  | "walk_in"
  | "alumni";

export const DEFAULT_LEAD_SOURCE: LeadSource = "website";

export type FollowUpType =
  | "call"
  | "meeting"
  | "whatsapp"
  | "email"
  | "sms"
  | "task";

export type FollowUpStatus = "pending" | "completed" | "missed" | "cancelled";

export type FollowUpPriority = "low" | "normal" | "high" | "urgent";

export type AdmissionStage =
  | "inquiry_received"
  | "contacted"
  | "counselling_done"
  | "registration_submitted"
  | "reg_fees_paid";

export type AdmissionGoalStatus = "draft" | "active" | "completed" | "cancelled";

export type AdmissionGoalEventType =
  | "lead_qualified"
  | "application_submitted"
  | "admission_confirmed"
  | "visa_approved";

export type ActivityType =
  | "note"
  | "status_change"
  | "assignment"
  | "follow_up"
  | "communication"
  | "document"
  | "system";

// Note: "reports" is intentionally NOT a module. Admin Reports are gated purely
// by role (super_admin only) and are not controllable via module permissions.
export type AppModule =
  | "dashboard"
  | "leads"
  | "follow_ups"
  | "message_centre"
  | "admission_goals"
  | "colleges"
  | "marketing"
  | "forms"
  | "users"
  | "settings"
  | "whatsapp"
  | "events"
  | "class_recordings"
  | "certificates";

export const APP_MODULE_LABELS: Record<AppModule, string> = {
  dashboard: "Dashboard",
  leads: "Leads",
  follow_ups: "Follow-ups",
  message_centre: "Message Centre",
  admission_goals: "Admission Goals",
  colleges: "Colleges",
  marketing: "Marketing",
  forms: "Forms",
  users: "Users",
  settings: "Settings",
  whatsapp: "WhatsApp",
  events: "Events & News",
  class_recordings: "Class recordings",
  certificates: "Certificates",
};

export const ALL_MODULES: AppModule[] = Object.keys(APP_MODULE_LABELS) as AppModule[];

export const DEFAULT_MODULES: AppModule[] = [
  "dashboard",
  "leads",
  "follow_ups",
  "colleges",
  "settings",
];

export interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
  module_permissions: AppModule[] | null;
  created_at: string;
  updated_at: string;
}

export function getUserModules(profile: Profile): AppModule[] {
  if (isAdminRole(profile.role)) return ALL_MODULES;
  return profile.module_permissions ?? DEFAULT_MODULES;
}

export interface College {
  id: string;
  name: string;
  code: string | null;
  logo_url: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  website: string | null;
  courses: string[];
  admission_capacity: number | null;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Lead {
  id: string;
  college_id: string | null;
  full_name: string;
  first_name: string | null;
  last_name: string | null;
  phone: string;
  phone_key: string | null;
  email: string | null;
  city: string | null;
  nationality: string | null;
  nationality_other: string | null;
  highest_qualification: HighestQualification | null;
  highest_qualification_other: string | null;
  interested_course: string | null;
  source: LeadSource;
  status: LeadStatus;
  admission_stage: AdmissionStage | null;
  assigned_counsellor: string | null;
  description: string | null;
  follow_up_date: string | null;
  lead_score: number;
  campaign: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  source_platform: string | null;
  meta_campaign_id: string | null;
  meta_campaign_name: string | null;
  meta_adset_id: string | null;
  meta_adset_name: string | null;
  meta_ad_id: string | null;
  meta_ad_name: string | null;
  meta_ctwa_clid: string | null;
  /** Twilio ReferralSourceId */
  meta_referral_source_id: string | null;
  /** Twilio ReferralSourceType */
  meta_referral_source_type: string | null;
  /** Twilio ReferralSourceUrl */
  meta_referral_source_url: string | null;
  /** Twilio ReferralHeadline */
  meta_referral_headline: string | null;
  /** Twilio ReferralBody */
  meta_referral_body: string | null;
  /** Twilio ReferralMediaId */
  meta_referral_media_id: string | null;
  /** Twilio ReferralMediaUrl */
  meta_referral_media_url: string | null;
  attribution_captured_at: string | null;
  is_duplicate: boolean;
  do_not_contact: boolean;
  do_not_contact_at: string | null;
  do_not_contact_reason: string | null;
  counselling_checks: CounsellingChecks;
  counselling_completed_at: string | null;
  registration_completed_at: string | null;
  not_interested_reason: NotInterestedReason | null;
  not_interested_notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FollowUp {
  id: string;
  lead_id: string;
  assigned_to: string | null;
  assigned_user_id: string | null;
  type: FollowUpType;
  followup_type: FollowUpType;
  status: FollowUpStatus;
  scheduled_at: string;
  due_date: string;
  due_time: string;
  priority: FollowUpPriority;
  sequence: number | null;
  completed_at: string | null;
  notes: string | null;
  remarks: string | null;
  outcome: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeadActivity {
  id: string;
  lead_id: string;
  user_id: string | null;
  type: ActivityType;
  title: string;
  description: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export type CallbackRequestStatus =
  | "new"
  | "contacted"
  | "confirmed"
  | "completed"
  | "cancelled";

export type CallbackRequestType = "callback" | "appointment";

export type AppointmentMode = "phone" | "video" | "campus";

export interface CallbackRequest {
  id: string;
  lead_id: string;
  conversation_id: string | null;
  agent_id: string | null;
  full_name: string;
  email: string;
  phone: string;
  course: string;
  preferred_date: string;
  preferred_time: string;
  preferred_timezone: string;
  status: CallbackRequestStatus;
  assigned_counsellor: string | null;
  notes: string | null;
  source_url: string | null;
  referrer: string | null;
  utm: Record<string, string>;
  request_type: CallbackRequestType;
  appointment_mode: AppointmentMode | null;
  duration_minutes: number | null;
  created_at: string;
  updated_at: string;
}

export const CALLBACK_REQUEST_STATUS_LABELS: Record<CallbackRequestStatus, string> = {
  new: "New",
  contacted: "Contacted",
  confirmed: "Confirmed",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const CALLBACK_REQUEST_TYPE_LABELS: Record<CallbackRequestType, string> = {
  callback: "Callback",
  appointment: "Appointment",
};

export const APPOINTMENT_MODE_LABELS: Record<AppointmentMode, string> = {
  phone: "Phone counselling",
  video: "Video call",
  campus: "Campus visit",
};

export type ClassroomType = "classroom_1" | "classroom_2" | "classroom_3";

export type ClassroomRentalStatus = "new" | "confirmed" | "completed" | "cancelled";

export interface ClassroomRental {
  id: string;
  booking_group_id: string;
  classroom: ClassroomType;
  booking_date: string;
  start_time: string;
  end_time: string;
  full_name: string;
  email: string;
  phone: string;
  company: string | null;
  purpose: string | null;
  status: ClassroomRentalStatus;
  notes: string | null;
  internal_notes: string | null;
  source_url: string | null;
  referrer: string | null;
  utm: Record<string, string>;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export const CLASSROOM_LABELS: Record<ClassroomType, string> = {
  classroom_1: "Classroom 1",
  classroom_2: "Classroom 2",
  classroom_3: "Classroom 3",
};

export const CLASSROOM_RENTAL_STATUS_LABELS: Record<ClassroomRentalStatus, string> = {
  new: "New",
  confirmed: "Confirmed",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const ACTIVE_CLASSROOM_RENTAL_STATUSES: ClassroomRentalStatus[] = [
  "new",
  "confirmed",
  "completed",
];

export interface AdmissionGoal {
  id: string;
  title: string;
  target_count: number;
  achieved_count: number;
  start_date: string;
  end_date: string;
  course_name: string | null;
  college_id: string | null;
  intake: string | null;
  assigned_users: string[];
  status: AdmissionGoalStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdmissionGoalLink {
  id: string;
  goal_id: string;
  lead_id: string;
  matched_by: "auto" | "manual";
  linked_at: string;
}

export interface AdmissionGoalEvent {
  id: string;
  goal_id: string;
  lead_id: string;
  event_type: AdmissionGoalEventType;
  event_at: string;
  created_by: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export const ADMIN_ROLES: UserRole[] = [
  "super_admin",
  "management",
  "admission_manager",
];

export const ASSIGNABLE_COUNSELLOR_ROLES: UserRole[] = [
  "counsellor",
  "admission_manager",
  "management",
  "super_admin",
];

export function isAssignableCounsellor(profile: {
  is_active?: boolean | null;
  role?: UserRole | null;
}) {
  return Boolean(
    profile.is_active &&
      profile.role &&
      ASSIGNABLE_COUNSELLOR_ROLES.includes(profile.role),
  );
}

export function isAdminRole(role: UserRole | null | undefined) {
  if (!role) return false;
  return ADMIN_ROLES.includes(role);
}

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  super_admin: "Super Admin",
  management: "Management",
  admission_manager: "Admission Manager",
  counsellor: "Counsellor",
  marketing: "Marketing",
  staff_viewer: "Staff Viewer",
};

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  inquiry_received: "Inquiry Received",
  counselling_in_progress: "Counselling In-Progress",
  counselling_completed: "Counselling Completed",
  no_response: "No Response",
  not_interested: "Not Interested",
  invalid: "Invalid Contact",
  course_not_started: "Inactive Courses",
  registration_unpaid: "Registration (Unpaid)",
  registered_paid_reg_fee: "Registration (Paid)",
  withdrawn: "Withdrawn",
  dropped: "Dropped",
  // Legacy labels kept for historical rows.
  unable_to_reach: "Unable to Reach (legacy)",
  contacted_info_shared: "Contacted & Info Shared (legacy)",
  need_time_follow_up: "Need Time: Follow Up (legacy)",
  refer_to_management: "Refer to Management (legacy)",
  on_discussions: "On Discussions (legacy)",
  registered_closed: "Registered Closed (legacy)",
  registered_dropped_out: "Registered & Dropped-out (legacy)",
};

/** Pipeline statuses surfaced in the UI, in pipeline order. Legacy statuses are excluded. */
export const PIPELINE_LEAD_STATUSES: LeadStatus[] = [
  "inquiry_received",
  "counselling_in_progress",
  "counselling_completed",
  "no_response",
  "not_interested",
  "invalid",
  "course_not_started",
  "registration_unpaid",
  "registered_paid_reg_fee",
  "withdrawn",
  "dropped",
];

/** Statuses where the lead is considered to have entered counselling at least once. */
export const COUNSELLING_STATUSES: LeadStatus[] = [
  "counselling_in_progress",
  "counselling_completed",
];

/** Status moves where pending follow-ups must be deleted. */
export const STATUSES_THAT_CLEAR_PENDING_FOLLOWUPS: LeadStatus[] = [
  "no_response",
  "not_interested",
  "invalid",
  "course_not_started",
  "registration_unpaid",
  "registered_paid_reg_fee",
  "withdrawn",
  "dropped",
];

/** Statuses that do not require an ongoing pending follow-up. */
export const TERMINAL_LEAD_STATUSES: LeadStatus[] = [
  "no_response",
  "not_interested",
  "invalid",
  "unable_to_reach",
  "course_not_started",
  "registration_unpaid",
  "registered_paid_reg_fee",
  "withdrawn",
  "dropped",
  "registered_closed",
  "registered_dropped_out",
];

export function isTerminalLeadStatus(status: LeadStatus) {
  return TERMINAL_LEAD_STATUSES.includes(status);
}

export const HIGHEST_QUALIFICATION_LABELS: Record<HighestQualification, string> = {
  o_level: "'O' Level",
  a_level: "'A' Level",
  "30_year_above": "30 Years & Above",
  other: "Other",
};

export const NOT_INTERESTED_REASON_LABELS: Record<NotInterestedReason, string> = {
  financial_issues: "Financial Issues",
  employer_issues: "Employer Issues",
  class_schedule_issues: "Class Schedule Issues",
  other: "Other",
};

export const COUNSELLING_CHECK_LABELS: Record<CounsellingCheckKey, string> = {
  website_details: "Website Details",
  mer: "MER (Minimum Eligibility Requirements)",
  policies: "Policies",
  fee_structure: "Fee Structure",
  attendance: "Attendance Requirements",
};

export const COUNSELLING_CHECK_KEYS: CounsellingCheckKey[] = [
  "website_details",
  "mer",
  "policies",
  "fee_structure",
  "attendance",
];

export const LEAD_SOURCE_LABELS: Record<LeadSource, string> = {
  tiktok_dm: "TikTok DM",
  print_media: "Print Media",
  tiktok_ads: "TikTok Ads",
  meta_ads: "META ads",
  refer_by_student: "Refer by Student",
  refer_by_assignees_friend: "Refer by Assignee's Friend",
  refer_by_agent: "Refer by Agent",
  owwa: "OWWA",
  facebook_organic: "Facebook Organic",
  website: "Website",
  direct_calls_whatsapp: "Direct - Calls/ WhatsApp",
  walk_in: "Walk-In",
  alumni: "Alumni",
};

export const FOLLOW_UP_TYPE_LABELS: Record<FollowUpType, string> = {
  call: "Call",
  meeting: "Meeting",
  whatsapp: "WhatsApp",
  email: "Email",
  sms: "SMS",
  task: "Task",
};

export const FOLLOW_UP_STATUS_LABELS: Record<FollowUpStatus, string> = {
  pending: "Pending",
  completed: "Completed",
  missed: "Missed",
  cancelled: "Cancelled",
};

export const FOLLOW_UP_PRIORITY_LABELS: Record<FollowUpPriority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};

export const ADMISSION_STAGE_LABELS: Record<AdmissionStage, string> = {
  inquiry_received: "Inquiry Received",
  contacted: "Contacted",
  counselling_done: "Counselling Done",
  registration_submitted: "Registration Submitted",
  reg_fees_paid: "Registration Fees Paid",
};

export const ADMISSION_GOAL_STATUS_LABELS: Record<AdmissionGoalStatus, string> = {
  draft: "Draft",
  active: "Active",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const ADMISSION_GOAL_EVENT_LABELS: Record<AdmissionGoalEventType, string> = {
  lead_qualified: "Lead Qualified",
  application_submitted: "Application Submitted",
  admission_confirmed: "Admission Confirmed",
  visa_approved: "Visa Approved",
};

export type EventPostType = "event" | "news";
export type EventPostStatus = "draft" | "published";

export interface EventPostPhoto {
  id: string;
  post_id: string;
  storage_path: string;
  url: string;
  display_order: number;
  caption: string | null;
  created_at: string;
}

export interface EventPost {
  id: string;
  title: string;
  description: string | null;
  type: EventPostType;
  event_date: string | null;
  location: string | null;
  college_id: string | null;
  status: EventPostStatus;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  photos?: EventPostPhoto[];
  college?: Pick<College, "id" | "name" | "city" | "country"> | null;
}

export const EVENT_POST_TYPE_LABELS: Record<EventPostType, string> = {
  event: "Event",
  news: "News",
};

export const EVENT_POST_STATUS_LABELS: Record<EventPostStatus, string> = {
  draft: "Draft",
  published: "Published",
};
