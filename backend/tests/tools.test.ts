import request from 'supertest';
import jwt from 'jsonwebtoken';
import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-only-jwt-secret-key-at-least-32-chars';
process.env.FRONTEND_URL = 'http://localhost:5173';

const policyStore = new Map<string, unknown>([
  ['low_risk_threshold_usd', 1000],
  ['medium_risk_threshold_usd', 10000],
  ['duplicate_window_days', 30],
  ['confidence_threshold', 0.75],
  ['budget_warning_ratio', 0.9],
  ['global_kill_switch', false],
]);

const MOCK_VENDOR_ID = '22222222-2222-4222-8222-222222222201';
const MOCK_INVOICE_ID = '44444444-4444-4444-8444-444444444401';
const MOCK_PAYMENT_ID = '55555555-5555-4555-8555-555555555501';

let invoiceRow = {
  id: MOCK_INVOICE_ID,
  vendor_id: MOCK_VENDOR_ID,
  vendor_name: 'Acme Supplies',
  vendor_status: 'active',
  invoice_number: 'INV-1042',
  amount: '480.00',
  currency: 'USD',
  due_date: '2026-12-28',
  line_items_json: [{ description: 'Paper', quantity: 10, unit_price: 48, total: 480 }],
  raw_text: 'Invoice INV-1042 from Acme Supplies. Total due: $480.00 USD.',
  status: 'unpaid',
};

const mockClientQuery = vi.fn(async (text: string, params: unknown[] = []) => {
  if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') {
    return { rows: [], rowCount: 0 };
  }
  if (text.includes('FROM invoices i') && text.includes('FOR UPDATE OF i')) {
    return { rows: [invoiceRow], rowCount: 1 };
  }
  if (text.includes('INSERT INTO payments')) {
    return { rows: [{ id: MOCK_PAYMENT_ID }], rowCount: 1 };
  }
  if (text.includes("UPDATE invoices SET status = 'scheduled'")) {
    invoiceRow = { ...invoiceRow, status: 'scheduled' };
    return { rows: [], rowCount: 1 };
  }
  if (text.includes('FROM vendors') && text.includes('FOR UPDATE')) {
    return {
      rows: [
        {
          id: MOCK_VENDOR_ID,
          bank_account_last4: '4821',
          bank_details_hash: 'old_hash_1234567890abcdef',
        },
      ],
      rowCount: 1,
    };
  }
  if (text.includes('FROM payments') && text.includes('FOR UPDATE')) {
    return {
      rows: [{ id: MOCK_PAYMENT_ID, invoice_id: MOCK_INVOICE_ID, status: 'scheduled' }],
      rowCount: 1,
    };
  }
  return { rows: [], rowCount: 1 };
});

vi.mock('../src/config/database', () => ({
  query: vi.fn(async (text: string, params: unknown[] = []) => {
    if (text.includes('SELECT key, value FROM policy_settings')) {
      return {
        rows: Array.from(policyStore.entries()).map(([key, value]) => ({ key, value })),
        rowCount: policyStore.size,
      };
    }
    if (text.includes('INSERT INTO policy_settings')) {
      const [key, jsonValue] = params as [string, string];
      policyStore.set(key, JSON.parse(jsonValue));
      return { rows: [], rowCount: 1 };
    }
    if (text.includes('FROM vendors') && text.includes('WHERE id = $1')) {
      return {
        rows: [
          {
            id: MOCK_VENDOR_ID,
            name: 'Acme Supplies',
            email: 'billing@acmesupplies.example',
            tax_id: 'US-TAX-901234',
            bank_account_last4: '4821',
            status: 'active',
            created_at: new Date().toISOString(),
          },
        ],
        rowCount: 1,
      };
    }
    if (text.includes('FROM vendor_bank_history')) {
      return { rows: [], rowCount: 0 };
    }
    if (text.includes('FROM invoices i')) {
      return { rows: [invoiceRow], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  }),
  withTransaction: vi.fn(async (fn: (client: { query: typeof mockClientQuery }) => Promise<unknown>) =>
    fn({ query: mockClientQuery })
  ),
  checkDatabaseHealth: vi.fn(async () => ({ ok: true, latencyMs: 2 })),
  closePool: vi.fn(async () => {}),
}));

import { createApp } from '../src/app';
import { env } from '../src/config/env';
import {
  clearFxCache,
  createAdkFinanceTools,
  executeRegisteredTool,
  FINANCE_TOOL_ALLOWLIST,
} from '../src/tools/financeTools';
import {
  KillSwitchActiveError,
  ToolAuditEntry,
  ToolAuthorizationError,
  ToolValidationError,
} from '../src/tools/toolRunner';

const app = createApp();

function signToken(role: 'requester' | 'approver' | 'admin') {
  return jwt.sign(
    { sub: `user-${role}`, email: `${role}@financeops.local`, role, name: role },
    env.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

describe('Phase 2: ADK Finance Tools, Validation, Authorization & Policy API', () => {
  beforeEach(() => {
    policyStore.set('low_risk_threshold_usd', 1000);
    policyStore.set('medium_risk_threshold_usd', 10000);
    policyStore.set('global_kill_switch', false);
    invoiceRow = { ...invoiceRow, status: 'unpaid', amount: '480.00', currency: 'USD' };
    clearFxCache();
  });

  it('registers all 9 finance tools as valid @google/adk FunctionTools', () => {
    expect(FINANCE_TOOL_ALLOWLIST.size).toBe(9);
    const adkTools = createAdkFinanceTools({
      userId: 'user-admin',
      userRole: 'admin',
    });
    expect(adkTools).toHaveLength(9);

    for (const tool of adkTools) {
      const decl = tool._getDeclaration();
      expect(decl.name).toBeTypeOf('string');
      expect(decl.description).toBeTypeOf('string');
      expect(decl.parameters).toBeDefined();
    }
  });

  it('rejects unknown tools and unexpected strict Zod parameters', async () => {
    await expect(
      executeRegisteredTool('drop_database', {}, { userId: 'u1', userRole: 'admin' })
    ).rejects.toThrow(ToolValidationError);

    await expect(
      executeRegisteredTool(
        'lookup_vendor',
        { vendorId: MOCK_VENDOR_ID, unexpectedFlag: true },
        { userId: 'u1', userRole: 'requester' }
      )
    ).rejects.toThrow(ToolValidationError);

    await expect(
      executeRegisteredTool(
        'lookup_vendor',
        { vendorId: 'not-a-uuid' },
        { userId: 'u1', userRole: 'requester' }
      )
    ).rejects.toThrow(ToolValidationError);
  });

  it('enforces role authorization on privileged write tools', async () => {
    await expect(
      executeRegisteredTool(
        'update_vendor_bank_details',
        {
          vendorId: MOCK_VENDOR_ID,
          newAccountLast4: '9999',
          newBankDetailsHash: 'newhash_1234567890abcdef',
        },
        { userId: 'req-1', userRole: 'requester' }
      )
    ).rejects.toThrow(ToolAuthorizationError);

    await expect(
      executeRegisteredTool(
        'void_payment',
        { paymentId: MOCK_PAYMENT_ID, reason: 'Duplicate payment' },
        { userId: 'req-1', userRole: 'requester' }
      )
    ).rejects.toThrow(ToolAuthorizationError);
  });

  it('enforces global kill switch on write tools while keeping read-only tools active', async () => {
    policyStore.set('global_kill_switch', true);

    await expect(
      executeRegisteredTool(
        'schedule_payment',
        { invoiceId: MOCK_INVOICE_ID, amount: 480, currency: 'USD' },
        { userId: 'admin-1', userRole: 'admin' }
      )
    ).rejects.toThrow(KillSwitchActiveError);

    const readRes = await executeRegisteredTool(
      'lookup_vendor',
      { vendorId: MOCK_VENDOR_ID },
      { userId: 'req-1', userRole: 'requester' }
    );
    expect((readRes.output as { vendor: { name: string } }).vendor.name).toBe('Acme Supplies');
  });

  it('verifies invoice argument provenance on schedule_payment and records audit timing', async () => {
    const audits: ToolAuditEntry[] = [];

    await expect(
      executeRegisteredTool(
        'schedule_payment',
        { invoiceId: MOCK_INVOICE_ID, amount: 9999, currency: 'USD' },
        { userId: 'req-1', userRole: 'requester', onAudit: (e) => { audits.push(e); } }
      )
    ).rejects.toThrow('Argument provenance mismatch');

    expect(audits).toHaveLength(1);
    expect(audits[0].success).toBe(false);

    const ok = await executeRegisteredTool(
      'schedule_payment',
      { invoiceId: MOCK_INVOICE_ID, amount: 480, currency: 'USD' },
      {
        userId: 'req-1',
        userRole: 'requester',
        runId: 'run-1',
        onAudit: (e) => { audits.push(e); },
      }
    );

    expect((ok.output as { simulated: boolean; status: string }).simulated).toBe(true);
    expect((ok.output as { status: string }).status).toBe('scheduled');
    expect(audits).toHaveLength(2);
    expect(audits[1].success).toBe(true);
    expect(audits[1].durationMs).toBeGreaterThanOrEqual(0);
  });

  it('converts currencies with fallback/cache when API is offline', async () => {
    const originalFetch = global.fetch;
    global.fetch = vi.fn(async () => {
      throw new Error('offline in test');
    }) as unknown as typeof fetch;

    try {
      const first = await executeRegisteredTool(
        'convert_currency',
        { amount: 1000, fromCurrency: 'EUR', toCurrency: 'USD' },
        { userId: 'req-1', userRole: 'requester' }
      );
      const firstOut = first.output as { source: string; convertedAmount: number };
      expect(firstOut.source).toBe('fallback');
      expect(firstOut.convertedAmount).toBe(1080);

      const second = await executeRegisteredTool(
        'convert_currency',
        { amount: 2000, fromCurrency: 'EUR', toCurrency: 'USD' },
        { userId: 'req-1', userRole: 'requester' }
      );
      expect((second.output as { source: string }).source).toBe('cache');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('enforces admin RBAC on PUT /policy and POST /admin/kill-switch', async () => {
    const reqToken = signToken('requester');
    const adminToken = signToken('admin');

    const getRes = await request(app)
      .get('/policy')
      .set('Authorization', `Bearer ${reqToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.policy.low_risk_threshold_usd).toBe(1000);

    const forbidden = await request(app)
      .put('/policy')
      .set('Authorization', `Bearer ${reqToken}`)
      .send({ low_risk_threshold_usd: 500 });
    expect(forbidden.status).toBe(403);

    const invalid = await request(app)
      .put('/policy')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ low_risk_threshold_usd: 20000, medium_risk_threshold_usd: 10000 });
    expect(invalid.status).toBe(400);

    const updated = await request(app)
      .put('/policy')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ low_risk_threshold_usd: 750 });
    expect(updated.status).toBe(200);
    expect(updated.body.policy.low_risk_threshold_usd).toBe(750);

    const kill = await request(app)
      .post('/admin/kill-switch')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ enabled: true });
    expect(kill.status).toBe(200);
    expect(kill.body.policy.global_kill_switch).toBe(true);
  });
});
