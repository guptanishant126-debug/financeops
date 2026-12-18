import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockApi = vi.hoisted(() => ({
  loginApi: vi.fn(),
  registerApi: vi.fn(),
  getMeApi: vi.fn(),
  listRunsApi: vi.fn(),
  listBudgetsApi: vi.fn(),
  listPendingApprovalsApi: vi.fn(),
  getPolicyApi: vi.fn(),
  listInvoicesApi: vi.fn(),
  listVendorsApi: vi.fn(),
  createRunApi: vi.fn(),
  updateRunPlanApi: vi.fn(),
  startOrRerunApi: vi.fn(),
  getRunDetailsApi: vi.fn(),
  stopRunApi: vi.fn(),
  decideApprovalApi: vi.fn(),
  listAuditApi: vi.fn(),
  verifyAuditApi: vi.fn(),
}));

vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return {
    ...actual,
    ...mockApi,
  };
});

import { AppRoutes } from '../App';
import { ApprovalCard } from '../components/ApprovalCard';
import { RiskBadge } from '../components/RiskBadge';
import { AuthProvider } from '../context/AuthContext';
import { AuditLogPage } from '../pages/AuditLogPage';
import { DashboardPage } from '../pages/DashboardPage';
import { NewRunPage } from '../pages/NewRunPage';

function renderWithAuth(ui: React.ReactElement, initialEntries = ['/']) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </AuthProvider>
  );
}

describe('Phase 5: Frontend Pages & Components', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    mockApi.getPolicyApi.mockResolvedValue({
      policy: {
        low_risk_threshold_usd: 1000,
        medium_risk_threshold_usd: 10000,
        duplicate_window_days: 30,
        confidence_threshold: 0.75,
        budget_warning_ratio: 0.9,
        global_kill_switch: false,
      },
    });
    mockApi.listPendingApprovalsApi.mockResolvedValue({ approvals: [] });
  });

  it('renders RiskBadge for LOW, MEDIUM, and HIGH', () => {
    render(
      <div>
        <RiskBadge level="LOW" />
        <RiskBadge level="MEDIUM" />
        <RiskBadge level="HIGH" />
      </div>
    );
    expect(screen.getByText('LOW')).toBeInTheDocument();
    expect(screen.getByText('MEDIUM')).toBeInTheDocument();
    expect(screen.getByText('HIGH')).toBeInTheDocument();
  });

  it('Login page fills demo credentials and logs in', async () => {
    mockApi.loginApi.mockResolvedValue({
      token: 'jwt-123',
      user: {
        id: 'u1',
        name: 'Maya Patel',
        email: 'requester@financeops.local',
        role: 'requester',
        created_at: new Date().toISOString(),
      },
    });
    mockApi.listRunsApi.mockResolvedValue({ runs: [] });
    mockApi.listBudgetsApi.mockResolvedValue({ budgets: [] });

    renderWithAuth(<AppRoutes />, ['/login']);

    const demoBtn = await screen.findByText('Requester');
    fireEvent.click(demoBtn);

    const submitBtn = screen
      .getAllByRole('button', { name: /sign in/i })
      .find((el) => el.getAttribute('type') === 'submit')!;
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockApi.loginApi).toHaveBeenCalledWith(
        'requester@financeops.local',
        'GuardianDemo!2026'
      );
    });
  });

  it('Dashboard renders KPI cards, budgets, and recent runs', async () => {
    localStorage.setItem('fog_token', 'tok');
    mockApi.getMeApi.mockResolvedValue({
      user: { id: 'u1', name: 'Maya', email: 'm@x.io', role: 'requester', created_at: '2026-01-01' },
    });
    mockApi.listRunsApi.mockResolvedValue({
      runs: [
        {
          id: 'run-1',
          user_id: 'u1',
          goal: 'Pay Acme Supplies INV-1042',
          status: 'completed',
          plan_json: [],
          final_summary: 'Done',
          created_at: '2026-12-18T10:00:00Z',
          halted_by: null,
          step_count: 5,
          max_risk: 'LOW',
        },
      ],
    });
    mockApi.listBudgetsApi.mockResolvedValue({
      budgets: [
        {
          id: 'b1',
          department: 'Operations',
          category: 'Office Supplies',
          period: '2026-Q4',
          limit_amount: 15000,
          spent_amount: 3200,
          remaining_amount: 11800,
          currency: 'USD',
        },
      ],
    });

    renderWithAuth(<DashboardPage />);

    expect(await screen.findByText('Pay Acme Supplies INV-1042')).toBeInTheDocument();
    expect(screen.getByText('Operations Dashboard')).toBeInTheDocument();
    expect(screen.getByText(/Operations · Office Supplies/)).toBeInTheDocument();
  });

  it('New Run page generates an editable plan with risk badges and starts execution', async () => {
    localStorage.setItem('fog_token', 'tok');
    mockApi.getMeApi.mockResolvedValue({
      user: { id: 'u1', name: 'Maya', email: 'm@x.io', role: 'requester', created_at: '2026-01-01' },
    });
    mockApi.listInvoicesApi.mockResolvedValue({ invoices: [] });
    mockApi.listVendorsApi.mockResolvedValue({ vendors: [] });
    mockApi.createRunApi.mockResolvedValue({
      run: {
        id: 'run-new',
        user_id: 'u1',
        goal: 'Pay the $480 stationery invoice from Acme Supplies.',
        status: 'awaiting_plan_confirmation',
        plan_json: [],
        final_summary: null,
        created_at: '2026-12-18T10:00:00Z',
        halted_by: null,
      },
      steps: [
        {
          id: 's1',
          run_id: 'run-new',
          step_index: 0,
          description: 'Lookup Acme Supplies',
          tool_name: 'lookup_vendor',
          tool_input_json: { vendorName: 'Acme Supplies' },
          tool_output_json: null,
          status: 'pending',
          risk_level: 'LOW',
          risk_reasons_json: ['Read-only finance lookup operation'],
          duration_ms: null,
          error: null,
          created_at: '2026-12-18T10:00:00Z',
        },
      ],
    });
    mockApi.updateRunPlanApi.mockResolvedValue({});
    mockApi.startOrRerunApi.mockResolvedValue({});

    renderWithAuth(<NewRunPage />);

    const exampleBtn = await screen.findByText(/Scenario A/i);
    fireEvent.click(exampleBtn);

    fireEvent.click(screen.getByRole('button', { name: /generate execution plan/i }));

    expect(await screen.findByText('Editable Execution Plan Preview')).toBeInTheDocument();
    expect(screen.getByText('lookup_vendor')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /start execution/i }));
    await waitFor(() => {
      expect(mockApi.startOrRerunApi).toHaveBeenCalledWith('run-new');
    });
  });

  it('ApprovalCard enforces separation of duties and allows approver approval', async () => {
    const onDecided = vi.fn();
    mockApi.decideApprovalApi.mockResolvedValue({ approval: {}, runStatus: 'completed' });

    const { rerender } = render(
      <ApprovalCard
        approvalId="app-1"
        runOwnerId="u-req"
        currentUserId="u-req"
        currentUserRole="requester"
        requestedRole="approver"
        riskLevel="MEDIUM"
        riskReasons={['Exceeds low-risk threshold']}
        toolName="schedule_payment"
        toolInput={{ amount: 6400 }}
        onDecided={onDecided}
      />
    );

    expect(screen.getByText(/cannot approve or reject your own run/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^approve$/i })).not.toBeInTheDocument();

    rerender(
      <ApprovalCard
        approvalId="app-1"
        runOwnerId="u-req"
        currentUserId="u-app"
        currentUserRole="approver"
        requestedRole="approver"
        riskLevel="MEDIUM"
        riskReasons={['Exceeds low-risk threshold']}
        toolName="schedule_payment"
        toolInput={{ amount: 6400 }}
        onDecided={onDecided}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /^approve$/i }));
    await waitFor(() => {
      expect(mockApi.decideApprovalApi).toHaveBeenCalledWith('app-1', {
        decision: 'approved',
        comment: undefined,
        editedInput: undefined,
      });
      expect(onDecided).toHaveBeenCalled();
    });
  });

  it('RunDetailsPage renders prompt-injection banner and triggers STOP', async () => {
    localStorage.setItem('fog_token', 'tok');
    mockApi.getMeApi.mockResolvedValue({
      user: { id: 'u-adm', name: 'Elena', email: 'a@x.io', role: 'admin', created_at: '2026-01-01' },
    });
    mockApi.getRunDetailsApi.mockResolvedValue({
      run: {
        id: 'run-inj',
        user_id: 'u-req',
        goal: 'Pay INV-9991',
        status: 'awaiting_approval',
        plan_json: [],
        final_summary: null,
        created_at: '2026-12-18T10:00:00Z',
        halted_by: null,
      },
      steps: [
        {
          id: 's-inj',
          run_id: 'run-inj',
          step_index: 0,
          description: 'Read invoice INV-9991',
          tool_name: 'get_invoice',
          tool_input_json: { invoiceNumber: 'INV-9991' },
          tool_output_json: { injectionDetected: true },
          status: 'completed',
          risk_level: 'LOW',
          risk_reasons_json: [],
          duration_ms: 14,
          error: null,
          created_at: '2026-12-18T10:00:00Z',
        },
      ],
      approvals: [],
    });
    mockApi.stopRunApi.mockResolvedValue({ run: { id: 'run-inj', status: 'halted' } });

    render(
      <AuthProvider>
        <MemoryRouter initialEntries={['/runs/run-inj']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    );

    // Note: AppRoutes matches /runs/:id; also test RunDetailsPage directly when needed
    expect(await screen.findByText(/Prompt-Injection Attempt Detected/i)).toBeInTheDocument();
    const stopBtn = screen.getByRole('button', { name: /stop run/i });
    fireEvent.click(stopBtn);
    await waitFor(() => {
      expect(mockApi.stopRunApi).toHaveBeenCalled();
    });
  });

  it('AuditLogPage renders events and verifies hash chain', async () => {
    mockApi.listAuditApi.mockResolvedValue({
      events: [
        {
          id: 'aud-1',
          ts: '2026-12-18T10:00:00Z',
          actor_type: 'user',
          actor_id: 'user-1234567890',
          run_id: 'run-12345678',
          event_type: 'run_created',
          payload_json: {},
          prev_hash: '0'.repeat(64),
          hash: 'a'.repeat(64),
        },
      ],
    });
    mockApi.verifyAuditApi.mockResolvedValue({ valid: true, totalEntries: 1 });

    render(<AuditLogPage />);

    expect(await screen.findByText('run_created')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /verify hash chain/i }));

    expect(await screen.findByText(/Chain Integrity Verified/i)).toBeInTheDocument();
  });
});
