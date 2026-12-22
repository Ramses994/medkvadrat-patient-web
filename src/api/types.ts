export type ApiEnvelope<T> = {
  success: boolean;
  data?: T;
  error?: string;
  error_details?: { code: string; message: string };
};

export type OtpChannel = 'email' | 'max';

export type OtpRequestResult = {
  request_id: string;
  ttl: number;
  message: string;
  /** `pilot` | `email` | `max` | `none`. */
  delivery?: string;
};

/** Safe profile label from OTP verify — no PII / masked email. */
export type PatientCandidate = {
  patient_id: number;
  label: string;
};

export type TokenPair = {
  access: string;
  access_expires_in: number;
  session?: string;
  refresh?: string;
  refresh_expires_in?: number;
};

export type OtpVerifyResult = TokenPair & {
  select_token?: string;
  patient_candidates?: PatientCandidate[];
};

export type Profile = {
  patient_id: number;
  full_name: string;
  /** Compact chrome label «Имя Отчество Ф.» — display only, never log/store. */
  select_label?: string;
  phone: string;
  email: string;
  birth_date?: string;
  birth_year?: number;
};

export type Branch = {
  id: number;
  name: string;
  address?: string | null;
};

export type Doctor = {
  id: number;
  name: string;
};

export type Appointment = {
  planning_id: number;
  motconsu_id?: number;
  starts_at: string;
  duration_min: number;
  state: string;
  is_waitlist: boolean;
  branch?: Branch | null;
  doctor?: Doctor | null;
  exam_name?: string | null;
  confirmation?: string | null;
};

export type VisitSection = {
  key: string;
  title: string;
  text: string;
};

export type VisitPaymentStatus = 'paid' | 'unpaid' | 'free' | 'cancelled' | 'unknown';

export type VisitService = {
  fm_billdet_id: number;
  fm_bill_id: number;
  name: string;
  quantity: number;
  total_price?: number;
  price_to_pay?: number;
  payment_status: VisitPaymentStatus | string;
  is_paid: boolean;
  payment_label: string;
};

export type VisitReferral = {
  patdirec_id: number;
  text: string;
  status_label: string;
  created_at?: string;
  ready_at?: string;
  result_text?: string;
};

export type VisitResult = {
  planning_id: number;
  motconsu_id?: number;
  starts_at: string;
  arrived: boolean;
  has_protocol: boolean;
  protocol_label?: string;
  summary_text?: string;
  sections?: VisitSection[];
  services?: VisitService[];
  referrals?: VisitReferral[];
  empty_message?: string;
  branch?: Branch | null;
  doctor?: Doctor | null;
  exam_name?: string | null;
};

export type StudyKind =
  | 'ecg'
  | 'lab'
  | 'study'
  | 'uzi'
  | 'xray'
  | 'ct'
  | 'mri'
  | 'holter'
  | 'echo'
  | 'endo'
  | 'spiro'
  | 'mmg';

export type StudyAvailability = 'available' | 'unavailable' | 'unknown';

export type StudyItem = {
  study_id: number;
  kind: StudyKind;
  title: string;
  study_date?: string | null;
  description?: string;
  availability?: StudyAvailability;
};

export type LabTest = {
  result_id: number;
  name: string;
  value: string;
  unit?: string;
  norms?: string;
  in_range?: boolean;
};

export type LabPanel = {
  patdirec_id: number;
  panel_name: string;
  ready_at: string;
  tests_count: number;
  tests: LabTest[] | null;
};

export type RuntimeConfig = {
  clinic_phone: string;
  seasonal_ny?: boolean;
};

export type HistoryList<T> = {
  items: T[];
  available_years: number[];
};

export type CalendarDay = {
  date: string;
  types: Array<'appointment' | 'visit' | 'analysis' | 'study'>;
  count: number;
};

export type CalendarDateDetail = {
  date: string;
  appointments: Appointment[];
  visits: Appointment[];
  analyses: LabPanel[];
  studies: StudyItem[];
};
