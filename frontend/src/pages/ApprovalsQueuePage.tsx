import { CheckSquare } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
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
        <h1 className="text-2xl font-bold text-slate-900">Approvals Queue</h1>
        <LoadingSkeleton rows={3} />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Approvals Queue</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Review MEDIUM and HIGH risk operations paused by deterministic policy controls.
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
            <div key={item.id} className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500 px-1">
                <span>
                  Requested by <strong>{item.requester_name}</strong> ({item.requester_email})
                </span>
                <Link
                  to={`/runs/${item.run_id}`}
                  className="font-medium text-indigo-600 hover:underline"
                >
                  Open Run Timeline →
                </Link>
              </div>
              {user && (
                <ApprovalCard
                  approvalId={item.id}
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
