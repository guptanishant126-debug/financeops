import React from 'react';
import { Toaster } from 'react-hot-toast';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppLayout } from './layouts/AppLayout';
import { ApprovalsQueuePage } from './pages/ApprovalsQueuePage';
import { AuditLogPage } from './pages/AuditLogPage';
import { BudgetsPage } from './pages/BudgetsPage';
import { DashboardPage } from './pages/DashboardPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { LoginPage } from './pages/LoginPage';
import { NewRunPage } from './pages/NewRunPage';
import { OverviewPage } from './pages/OverviewPage';
import { PolicySettingsPage } from './pages/PolicySettingsPage';
import { RunDetailsPage } from './pages/RunDetailsPage';
import { UserManagementPage } from './pages/UserManagementPage';
import { VendorsPage } from './pages/VendorsPage';
import { UserRole } from './services/api';

function ProtectedRoute({
  children,
  roles,
}: {
  children: React.ReactNode;
  roles?: UserRole[];
}) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B1220] flex items-center justify-center text-sm text-[#94A3B8]">
        Loading secure session...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="overview" element={<OverviewPage />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="runs/new" element={<NewRunPage />} />
        <Route path="runs/:id" element={<RunDetailsPage />} />
        <Route path="invoices" element={<InvoicesPage />} />
        <Route path="vendors" element={<VendorsPage />} />
        <Route path="budgets" element={<BudgetsPage />} />
        <Route
          path="approvals"
          element={
            <ProtectedRoute roles={['approver', 'admin']}>
              <ApprovalsQueuePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="audit"
          element={
            <ProtectedRoute roles={['admin']}>
              <AuditLogPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="policy"
          element={
            <ProtectedRoute roles={['admin']}>
              <PolicySettingsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="users"
          element={
            <ProtectedRoute roles={['admin']}>
              <UserManagementPage />
            </ProtectedRoute>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <Toaster
            position="top-right"
            toastOptions={{
              style: {
                background: '#17243A',
                color: '#F8FAFC',
                border: '1px solid #29384F',
              },
            }}
          />
          <AppRoutes />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
