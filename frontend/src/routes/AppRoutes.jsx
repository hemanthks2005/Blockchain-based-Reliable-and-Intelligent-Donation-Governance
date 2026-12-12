import React from 'react';
import { Routes, Route, Navigate, Outlet, useParams } from 'react-router-dom';
import { AppLayout } from '../components/layouts/AppLayout';
import { LandingPage } from '../pages/LandingPage';
import { CampaignsListPage } from '../pages/CampaignsListPage';
import { CampaignDetailsPage } from '../pages/CampaignDetailsPage';
import { LoginPage } from '../pages/LoginPage';
import { RegisterPage } from '../pages/RegisterPage';
import { DonorDashboard } from '../pages/DonorDashboard';
import { BeneficiaryDashboard } from '../pages/BeneficiaryDashboard';
import { AdminDashboard } from '../pages/AdminDashboard';
import { ProtectedRoute } from '../components/common/ProtectedRoute';
import { ROLES, useAuth } from '../context/AuthContext';
import { VotingPage } from '../pages/VotingPage';
import { DashboardLayout } from '../components/layouts/DashboardLayout';
import { votingPath } from './votingPaths';

function VotingRedirect() {
  const { role } = useAuth();
  const { id } = useParams();
  return <Navigate to={votingPath(role, id)} replace />;
}

function CampaignDetailsRoute() {
  const { role } = useAuth();
  const { id } = useParams();
  return role === ROLES.DONOR
    ? <Navigate to={`/donor/campaigns/${id}`} replace />
    : <CampaignDetailsPage />;
}

export function AppRoutes() {
  return (
    <Routes>
      {/* Standard Public & Informational Pages */}
      <Route element={<AppLayout />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/campaigns" element={<CampaignsListPage />} />
        <Route
          path="/campaigns/:id"
          element={
            <ProtectedRoute>
              <CampaignDetailsRoute />
            </ProtectedRoute>
          }
        />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>

      {/* Voting lives only in authenticated role-specific dashboards. */}
      {Object.values(ROLES).map(role => (
        <Route key={role} path={votingPath(role)} element={
          <ProtectedRoute allowedRoles={[role]}>
            <DashboardLayout activeTab="voting"><Outlet /></DashboardLayout>
          </ProtectedRoute>
        }>
          <Route index element={<VotingPage />} />
          <Route path=":id" element={<VotingPage />} />
        </Route>
      ))}
      <Route path="/voting/:id?" element={<ProtectedRoute><VotingRedirect /></ProtectedRoute>} />

      {/* Dedicated Dashboard Routes (Screens 3, 4, 5) with custom sidebar layout */}
      <Route path="/donor/campaigns/:id" element={
        <ProtectedRoute allowedRoles={[ROLES.DONOR, ROLES.ADMIN]}>
          <DashboardLayout activeTab="browse"><CampaignDetailsPage dashboard /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route
        path="/donor"
        element={
          <ProtectedRoute allowedRoles={[ROLES.DONOR, ROLES.ADMIN]}>
            <DonorDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/beneficiary"
        element={
          <ProtectedRoute allowedRoles={[ROLES.BENEFICIARY, ROLES.ADMIN]}>
            <BeneficiaryDashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin"
        element={
          <ProtectedRoute allowedRoles={[ROLES.ADMIN]}>
            <AdminDashboard />
          </ProtectedRoute>
        }
      />

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
