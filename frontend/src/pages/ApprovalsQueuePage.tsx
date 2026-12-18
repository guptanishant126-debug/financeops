import { CheckSquare } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ApprovalCard } from '../components/ApprovalCard';
import { EmptyState, LoadingSkeleton } from '../components/EmptyState';
import { useAuth } from '../context/AuthContext';
import { listPendingApprovalsApi, PendingApprovalItem } from '../services/api';

export function ApprovalsQueuePage() {
  const { user } = useAuth();
  const [approvals, setApprovals] = useState<PendingApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadApprovals = useCallback(async () => {
    try {
      const res = await listPendingApprovalsApi();
      setApprovals(res.approvals);
    } catch {
      toast.error('Failed to load pending approvals');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApprovals();
  }, [loadApprovals]);

  if (loading) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-[#F8FAFC]">Approval Center</h1>
        <LoadingSkeleton rows={3} />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-[#F8FAFC] tracking-tight">Approval Center</h1>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          Authorize, edit, or reject MEDIUM and HIGH risk financial operations paused by deterministic policy controls.
        </p>
      </div>

      {approvals.length === 0 ? (
        <EmptyState
          icon={<CheckSquare className="w-5 h-5" />}
          title="No pending approvals"
          description="All medium and high-risk operations have been reviewed. New requests requiring human sign-off will appear here."
        />
      ) : (
        <div className="space-y-5">
          {approvals.map((item) => (
            <div key={item.id}>
              {user && (
                <ApprovalCard
                  approvalId={item.id}
                  runId={item.run_id}
                  runOwnerId={item.run_user_id}
                  currentUserId={user.id}
                  currentUserRole={user.role}
                  requestedRole={item.requested_role}
                  riskLevel={item.risk_level}
                  riskReasons={item.risk_reasons_json}
                  toolName={item.tool_name}
                  toolInput={item.tool_input_json}
                  contextTitle={item.run_goal}
                  contextSubtitle={`Step ${item.step_index + 1}: ${item.step_description}`}
                  requesterName={`${item.requester_name} (${item.requester_email})`}
                  submittedAt={item.created_at}
                  onDecided={() => void loadApprovals()}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
