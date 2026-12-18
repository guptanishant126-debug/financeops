import { Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { EmptyState, LoadingSkeleton } from '../components/EmptyState';
import { listUsersApi, updateUserRoleApi, User, UserRole } from '../services/api';

export function UserManagementPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      try {
        const res = await listUsersApi();
        setUsers(res.users);
      } catch {
        toast.error('Failed to load users');
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, []);

  async function handleRoleChange(userId: string, role: UserRole) {
    try {
      const res = await updateUserRoleApi(userId, role);
      setUsers((prev) => prev.map((u) => (u.id === userId ? res.user : u)));
      toast.success(`Updated ${res.user.name} to ${role}`);
    } catch {
      toast.error('Failed to update user role');
    }
  }

  if (loading) {
    return <LoadingSkeleton rows={4} />;
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-[#F8FAFC] tracking-tight">User Management</h1>
        <p className="text-sm text-[#94A3B8] mt-0.5">
          Manage Requester, Approver, and Administrator RBAC roles enforced by backend middleware.
        </p>
      </div>

      {users.length === 0 ? (
        <EmptyState
          icon={<Users className="w-5 h-5" />}
          title="No users found"
          description="Registered users will appear here."
        />
      ) : (
        <div className="fintech-card overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#111C30] text-[11px] uppercase tracking-wider text-[#94A3B8] border-b border-[#29384F]">
              <tr>
                <th className="px-5 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#29384F]">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-[#111C30]/60">
                  <td className="px-5 py-3.5 font-medium text-[#F8FAFC]">{u.name}</td>
                  <td className="px-4 py-3.5 text-[#94A3B8]">{u.email}</td>
                  <td className="px-4 py-3.5">
                    <select
                      value={u.role}
                      aria-label={`Role for ${u.email}`}
                      onChange={(e) => void handleRoleChange(u.id, e.target.value as UserRole)}
                      className="fintech-input px-2.5 py-1.5 text-xs font-semibold"
                    >
                      <option value="requester">requester</option>
                      <option value="approver">approver</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[#94A3B8] tabular-nums">
                    {new Date(u.created_at).toLocaleDateString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
