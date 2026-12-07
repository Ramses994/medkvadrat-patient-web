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
  /** `pilot` | `email` | `max`. */
  delivery?: string;
};

export type PatientCandidate = {
  patient_id: number;
  full_name: string;
  masked_email: string;
};

export type TokenPair = {
  access: string;
  access_expires_in: number;
  session?: string;
  refresh?: string;
  refresh_expires_in?: number;
};

export type OtpVerifyResult = TokenPair & {
  patient_candidates?: PatientCandidate[];
};

export type Profile = {
  patient_id: number;
  full_name: string;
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

export type VisitResult = {
  planning_id: number;
  starts_at: string;
  arrived: boolean;
  has_protocol: boolean;
  protocol_label?: string;
  summary_text?: string;
  sections?: VisitSection[];
  empty_message?: string;
  branch?: Branch | null;
  doctor?: Doctor | null;
  exam_name?: string | null;
};

export type StudyKind = 'ecg' | 'lab' | 'study';

export type StudyItem = {
  study_id: number;
  kind: StudyKind;
  title: string;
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
};
