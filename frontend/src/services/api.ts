import axios from 'axios';

export const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(
  /\/+$/,
  ''
);

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('fog_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const reqUrl: string = error?.config?.url || '';
    if (status === 401 && !reqUrl.includes('/auth/login') && !reqUrl.includes('/auth/register')) {
      localStorage.removeItem('fog_token');
    }
    return Promise.reject(error);
  }
);

export type UserRole = 'requester' | 'approver' | 'admin';
export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  created_at: string;
}

export interface PolicySettings {
  low_risk_threshold_usd: number;
  medium_risk_threshold_usd: number;
  duplicate_window_days: number;
  confidence_threshold: number;
  budget_warning_ratio: number;
  global_kill_switch: boolean;
}

export interface PlanStep {
  stepIndex: number;
  description: string;
  toolName: string;
  toolInput: Record<string, unknown>;
}

export interface AgentRun {
  id: string;
  user_id: string;
  goal: string;
  status: string;
  plan_json: PlanStep[];
  final_summary: string | null;
  created_at: string;
  halted_by: string | null;
  user_name?: string;
  user_email?: string;
  step_count?: number;
  max_risk?: RiskLevel;
}

export interface RunStep {
  id: string;
  run_id: string;
  step_index: number;
  description: string;
  tool_name: string;
  tool_input_json: Record<string, unknown>;
  tool_output_json: Record<string, unknown> | null;
  status: string;
  risk_level: RiskLevel;
  risk_reasons_json: string[];
  duration_ms: number | null;
  error: string | null;
  created_at: string;
}

export interface ApprovalRecord {
  id: string;
  run_id: string;
  step_id: string;
  requested_role: 'approver' | 'admin';
  decided_by: string | null;
  decision: 'pending' | 'approved' | 'rejected' | 'edited_approved';
  comment: string | null;
  edited_input_json: Record<string, unknown> | null;
  decided_at: string | null;
  created_at: string;
}

export interface PendingApprovalItem extends ApprovalRecord {
  run_goal: string;
  run_user_id: string;
  requester_name: string;
  requester_email: string;
  step_index: number;
  step_description: string;
  tool_name: string;
  tool_input_json: Record<string, unknown>;
  risk_level: RiskLevel;
  risk_reasons_json: string[];
}

export interface Vendor {
  id: string;
  name: string;
  email: string;
  tax_id: string;
  bank_account_last4: string;
  status: 'active' | 'pending_review' | 'blocked';
  last_bank_change_at: string | null;
}

export interface Invoice {
  id: string;
  vendor_id: string;
  vendor_name?: string;
  vendor_status?: string;
  invoice_number: string;
  amount: number;
  currency: string;
  due_date: string;
  line_items_json: Array<{ description: string; quantity: number; unit_price: number; total: number }>;
  raw_text: string;
  status: string;
  injectionDetected?: boolean;
  injectionFindings?: string[];
}

export interface Budget {
  id: string;
  department: string;
  category: string;
  period: string;
  limit_amount: number;
  spent_amount: number;
  remaining_amount: number;
  currency: string;
}

export interface AuditEvent {
  id: string;
  ts: string;
  actor_type: 'user' | 'agent' | 'system';
  actor_id: string;
  run_id: string | null;
  event_type: string;
  payload_json: Record<string, unknown>;
  prev_hash: string;
  hash: string;
}

export interface AuditVerification {
  valid: boolean;
  totalEntries: number;
  brokenAtId?: string;
  reason?: string;
}

// Auth
export async function loginApi(email: string, password: string): Promise<{ user: User; token: string }> {
  const { data } = await api.post('/auth/login', { email, password });
  return data;
}

export async function registerApi(
  name: string,
  email: string,
  password: string
): Promise<{ user: User; token: string }> {
  const { data } = await api.post('/auth/register', { name, email, password });
  return data;
}

export async function getMeApi(): Promise<{ user: User }> {
  const { data } = await api.get('/auth/me');
  return data;
}

export async function listUsersApi(): Promise<{ users: User[] }> {
  const { data } = await api.get('/auth/users');
  return data;
}

export async function updateUserRoleApi(userId: string, role: UserRole): Promise<{ user: User }> {
  const { data } = await api.patch(`/auth/users/${userId}/role`, { role });
  return data;
}

// Runs
export async function createRunApi(payload: {
  goal: string;
  invoiceId?: string;
  autoStart?: boolean;
}): Promise<{ run: AgentRun; steps: RunStep[] }> {
  const { data } = await api.post('/runs', payload);
  return data;
}

export async function listRunsApi(): Promise<{ runs: AgentRun[] }> {
  const { data } = await api.get('/runs');
  return data;
}

export async function getRunDetailsApi(
  runId: string
): Promise<{ run: AgentRun; steps: RunStep[]; approvals: ApprovalRecord[] }> {
  const { data } = await api.get(`/runs/${runId}`);
  return data;
}

export async function updateRunPlanApi(
  runId: string,
  steps: PlanStep[]
): Promise<{ run: AgentRun; steps: RunStep[] }> {
  const { data } = await api.patch(`/runs/${runId}/plan`, { steps });
  return data;
}

export async function startOrRerunApi(
  runId: string
): Promise<{ run: AgentRun; steps: RunStep[]; approvals?: ApprovalRecord[] }> {
  const { data } = await api.post(`/runs/${runId}/rerun`);
  return data;
}

export async function stopRunApi(runId: string, reason?: string): Promise<{ run: AgentRun }> {
  const { data } = await api.post(`/runs/${runId}/stop`, { reason });
  return data;
}

// Approvals & Undo
export async function listPendingApprovalsApi(): Promise<{ approvals: PendingApprovalItem[] }> {
  const { data } = await api.get('/approvals/pending');
  return data;
}

export async function decideApprovalApi(
  approvalId: string,
  payload: {
    decision: 'approved' | 'rejected' | 'edited_approved';
    comment?: string;
    editedInput?: Record<string, unknown>;
  }
): Promise<{ approval: ApprovalRecord; runStatus: string }> {
  const { data } = await api.post(`/approvals/${approvalId}/decide`, payload);
  return data;
}

export async function undoStepApi(
  stepId: string,
  reason: string
): Promise<{ step: RunStep; compensatingResult: Record<string, unknown> }> {
  const { data } = await api.post(`/steps/${stepId}/undo`, { reason });
  return data;
}

// Finance Data
export async function listInvoicesApi(): Promise<{ invoices: Invoice[] }> {
  const { data } = await api.get('/invoices');
  return data;
}

export async function createInvoiceApi(payload: {
  vendorId: string;
  invoiceNumber: string;
  amount: number;
  currency: string;
  dueDate: string;
  lineItems: Array<{ description: string; quantity: number; unit_price: number; total: number }>;
  rawText: string;
}): Promise<{ invoice: Invoice }> {
  const { data } = await api.post('/invoices', payload);
  return data;
}

export async function listVendorsApi(): Promise<{ vendors: Vendor[] }> {
  const { data } = await api.get('/vendors');
  return data;
}

export async function listBudgetsApi(): Promise<{ budgets: Budget[] }> {
  const { data } = await api.get('/budgets');
  return data;
}

// Audit & Policy
export async function listAuditApi(params?: {
  runId?: string;
  eventType?: string;
  search?: string;
}): Promise<{ events: AuditEvent[] }> {
  const { data } = await api.get('/audit', { params });
  return data;
}

export async function verifyAuditApi(): Promise<AuditVerification> {
  const { data } = await api.get('/audit/verify');
  return data;
}

export async function exportAuditCsvApi(params?: {
  runId?: string;
  eventType?: string;
}): Promise<Blob> {
  const { data } = await api.get('/audit/export', { params, responseType: 'blob' });
  return data;
}

export async function getPolicyApi(): Promise<{ policy: PolicySettings }> {
  const { data } = await api.get('/policy');
  return data;
}

export async function updatePolicyApi(
  updates: Partial<PolicySettings>
): Promise<{ policy: PolicySettings }> {
  const { data } = await api.put('/policy', updates);
  return data;
}

export async function toggleKillSwitchApi(
  enabled: boolean
): Promise<{ policy: PolicySettings; message: string }> {
  const { data } = await api.post('/admin/kill-switch', { enabled });
  return data;
}
