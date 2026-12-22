// Enums as union types matching the SQL schema exactly

export type PlanType = "starter" | "solo" | "pro";
export type ActivityType = "freelance_bnc" | "artisan_bic" | "commerce" | "liberal";
export type VatRegime = "franchise" | "vat";
export type VatOption = "encaissements" | "debits" | "non_renseigne";
export type UrssafFreq = "monthly" | "quarterly";
export type ClientType = "b2b" | "b2c";
export type ItemNature = "goods" | "service";
export type LineType = "item" | "section" | "comment";
export type DiscountType = "percent" | "amount";
export type QuoteStatus = "draft" | "sent" | "accepted" | "refused";
export type InvoiceStatus = "draft" | "pending" | "late" | "paid" | "partially_paid" | "rejected";
export type InvoiceType = "invoice" | "credit_note" | "purchase";
export type PaStatus = "none" | "submitting" | "submitted" | "delivered" | "received" | "accepted" | "rejected" | "litigation" | "suspended";
export type PaymentMethod = "transfer" | "stripe" | "cash" | "check";
export type PaymentSource = "manual" | "stripe_webhook";
export type EreportingStatus = "pending" | "submitted" | "confirmed" | "error";
export type PaymentTerms = "on_receipt" | "30d" | "60d";
export type TicketCategory = "bug" | "question" | "billing" | "feature";
export type TicketPriority = "high" | "normal" | "low";
export type TicketStatus = "open" | "in_progress" | "resolved";

export type AdminRole = "super_admin" | "admin" | null;
export type CompanyStructure = "micro" | "sasu" | "sas" | "eurl" | "sarl";
export type FactPulseConnectionStatus =
  | "not_started"
  | "client_created"
  | "pa_connected"
  | "directory_active"
  | "error";

// Table row interfaces

export interface Profile {
  id: string;
  email: string;
  plan: PlanType;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  trial_ends_at: string | null;
  trial_used: boolean;
  accountant_email: string | null;
  tmi: number | null;
  is_admin: boolean;
  admin_role: AdminRole;
  suspended_at: string | null;
  created_at: string;
}

export interface Company {
  id: string;
  user_id: string;
  siret: string;
  siren: string;
  legal_name: string;
  commercial_name: string | null;
  address: string;
  postal_code?: string | null;
  city?: string | null;
  naf_code: string | null;
  activity_type: ActivityType;
  vat_regime: VatRegime;
  vat_option?: VatOption;
  structure: CompanyStructure;
  urssaf_frequency: UrssafFreq;
  logo_url: string | null;
  accent_color: string;
  invoice_footer: string | null;
  iban?: string | null;
  bic?: string | null;
  bank_account_holder?: string | null;
  default_payment_terms: PaymentTerms;
  stripe_connect_account_id: string | null;
  previous_ca: number;
  auto_reminders_enabled?: boolean;
  phone?: string | null;
  factpulse_client_uid?: string | null;
  factpulse_connection_status?: FactPulseConnectionStatus | null;
  factpulse_platform?: string | null;
  factpulse_last_checked_at?: string | null;
  factpulse_last_error?: string | null;
  factpulse_last_inbound_sync_at?: string | null;
  created_at: string;
}

export interface Client {
  id: string;
  company_id: string;
  name: string;
  type: ClientType;
  siren: string | null;
  siret: string | null;
  vat_number: string | null;
  email: string | null;
  phone?: string | null;
  address: string | null;
  postal_code?: string | null;
  city?: string | null;
  archived_at: string | null;
  created_at: string;
}

export interface CatalogItem {
  id: string;
  company_id: string;
  description: string;
  unit_price: number;
  vat_rate?: number;
  nature: ItemNature;
  created_at: string;
}

export interface SignatureData {
  signer_name: string;
  signer_email: string;
  signed_at: string;
  ip_address: string | null;
  signature_image: string | null;
}

export interface Quote {
  id: string;
  company_id: string;
  client_id: string;
  number: string;
  status: QuoteStatus;
  issue_date: string;
  validity_date: string | null;
  payment_terms: PaymentTerms;
  note: string | null;
  footer_note?: string | null;
  total_ht: number;
  total_vat: number;
  total_ttc: number;
  discount_type?: DiscountType | null;
  discount_value?: number | null;
  public_token?: string | null;
  signature_data?: SignatureData | null;
  created_at: string;
}

export interface QuoteLine {
  id: string;
  quote_id: string;
  catalog_item_id: string | null;
  line_type?: LineType;
  description: string;
  quantity: number;
  unit_price: number;
  vat_rate?: number;
  discount_type?: DiscountType | null;
  discount_value?: number | null;
  nature: ItemNature;
  position: number;
}

export interface Invoice {
  id: string;
  company_id: string;
  client_id: string | null;
  quote_id: string | null;
  credited_invoice_id: string | null;
  number: string;
  type: InvoiceType;
  status: InvoiceStatus;
  pa_status: PaStatus;
  pa_status_updated_at?: string | null;
  pa_lifecycle_code?: number | null;
  pa_rejection_reason: string | null;
  factpulse_ref?: string | null;
  pa_submission_choice?: boolean;
  supplier_name?: string | null;
  supplier_siren?: string | null;
  supplier_siret?: string | null;
  supplier_vat_number?: string | null;
  source_format?: string | null;
  issue_date: string;
  due_date: string;
  payment_terms: PaymentTerms;
  total_ht: number;
  total_vat: number;
  total_ttc: number;
  discount_type?: DiscountType | null;
  discount_value?: number | null;
  paid_at: string | null;
  paid_amount: number | null;
  payment_method: PaymentMethod | null;
  stripe_payment_link: string | null;
  facturx_pdf_url: string | null;
  facturx_xml_url?: string | null;
  ereporting_status: EreportingStatus | null;
  note: string | null;
  footer_note?: string | null;
  public_token?: string | null;
  signature_data?: SignatureData | null;
  auto_reminders_disabled?: boolean;
  next_auto_reminder_at?: string | null;
  created_at: string;
}

export interface InvoiceLine {
  id: string;
  invoice_id: string;
  catalog_item_id: string | null;
  line_type?: LineType;
  description: string;
  quantity: number;
  unit_price: number;
  vat_rate?: number;
  discount_type?: DiscountType | null;
  discount_value?: number | null;
  nature: ItemNature;
  position: number;
}

export interface Payment {
  id: string;
  invoice_id: string;
  amount: number;
  method: PaymentMethod;
  paid_at: string;
  source: PaymentSource;
  bank_transaction_id?: string | null;
  is_reversal?: boolean;
  reversed_payment_id?: string | null;
  note?: string | null;
}

export interface EreportingBatch {
  id: string;
  company_id: string;
  period_start: string;
  period_end: string;
  total_ht: number;
  total_vat: number;
  transaction_count: number;
  nature: ItemNature;
  status: EreportingStatus;
  factpulse_ref: string | null;
  retry_count: number;
  submitted_at: string | null;
  created_at: string;
}

export interface UrssafDeclaration {
  id: string;
  company_id: string;
  period_start: string;
  period_end: string;
  revenue: number;
  estimated_amount: number;
  due_date: string;
  declared_at: string | null;
  created_at: string;
}

export interface SupportTicket {
  id: string;
  user_id: string;
  subject: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  created_at: string;
}

export interface TicketMessage {
  id: string;
  ticket_id: string;
  author_id: string;
  body: string;
  created_at: string;
}

export type ReminderTone = "friendly" | "firm" | "formal";
export type ReminderSource = "manual" | "automatic" | "skipped_no_email";

export interface ReminderRule {
  id: string;
  company_id: string;
  enabled: boolean;
  delay_days: number;
  tone: ReminderTone;
  custom_subject: string | null;
  custom_body: string | null;
  created_at: string;
}

export interface InvoiceReminder {
  id: string;
  invoice_id: string;
  sent_at: string;
  days_late: number;
  source?: ReminderSource;
  rule_id?: string | null;
  tone?: ReminderTone | null;
  recipient_email?: string | null;
}

export interface AuditLog {
  id: string;
  admin_id: string;
  action: string;
  target_user_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

export type EmailStatus = "sent" | "delivered" | "failed" | "pending";

export interface EmailLog {
  id: string;
  recipient: string;
  subject: string;
  email_type: string;
  status: EmailStatus;
  resend_id: string | null;
  error_message: string | null;
  metadata?: Record<string, any> | null;
  created_at: string;
}

export interface SystemSetting {
  key: string;
  value: any;
  updated_at: string;
}

export interface Plan {
  id: string;
  key: PlanType;
  name: string;
  price_cents: number;
  stripe_price_id: string | null;
  features: Record<string, boolean>;
  invoice_limit: number | null;
  client_limit: number | null;
  is_active: boolean;
  updated_at: string;
}

export interface AdminImpersonationSession {
  id: string;
  admin_id: string;
  target_user_id: string;
  started_at: string;
  ended_at: string | null;
  expires_at: string;
}

export interface FactpulseStatus {
  id: string;
  access_token?: string | null;
  token_valid: boolean;
  mode?: "sandbox" | "production";
  stripe_mode?: "test" | "live";
  last_checked_at: string;
  last_error: string | null;
}

export interface PaSubmissionError {
  id: string;
  invoice_id: string;
  error: string;
  error_code: string | null;
  retried_at: string | null;
  created_at: string;
}

export interface PaWebhookEvent {
  id: string;
  event_id: string | null;
  invoice_id: string | null;
  event_type: string;
  payload: Record<string, unknown>;
  received_at: string;
}

export type BlogPostStatus = "draft" | "published";

export interface BlogPost {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  category: string;
  read_time: string;
  author: string;
  author_role?: string | null;
  official_sources?: { label: string; url: string }[] | null;
  cover_image_url?: string | null;
  status: BlogPostStatus;
  keywords?: string[];
  meta_description?: string | null;
  seo_score?: number;
  views?: number;
  published_at?: string | null;
  created_at: string;
  updated_at: string;
}

export type BlogPostInput = Omit<BlogPost, "id" | "created_at" | "updated_at" | "views">;

export type BankConnectionStatus = "active" | "error" | "reauth_required";
export type BankMatchStatus = "unmatched" | "auto_matched" | "manual_matched" | "ignored";

export interface BankConnection {
  id: string;
  company_id: string;
  provider_item_id: string;
  bank_name: string;
  status: BankConnectionStatus;
  connected_at: string;
  last_synced_at: string | null;
}

export interface BankTransaction {
  id: string;
  bank_connection_id: string;
  external_id: string;
  amount: number;
  currency: string;
  transaction_date: string;
  label: string;
  counterparty_name: string | null;
  matched_invoice_id: string | null;
  match_status: BankMatchStatus;
  confidence_score?: number | null;
  created_at: string;
}

export interface InvoiceModelLead {
  id: string;
  email: string;
  name: string | null;
  company: string | null;
  template_type: string | null;
  total_amount: number | null;
  source_url: string | null;
  user_agent?: string | null;
  metadata?: Record<string, unknown>;
  created_at: string;
}


