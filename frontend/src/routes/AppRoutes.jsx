import React from 'react';
import { Routes, Route, Navigate, useParams } from 'react-router-dom';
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
import { DashboardLayout } from '../components/layouts/DashboardLayout';

function VotingRedirect() {
  const { role } = useAuth();
  return <Navigate to={role === ROLES.ADMIN ? '/admin#release' : role === ROLES.BENEFICIARY ? '/beneficiary' : '/donor'} replace />;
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

      {/* Old voting links lead to the current campaign review workflow. */}
      {['/admin/voting/*', '/donor/voting/*', '/beneficiary/voting/*', '/voting/*'].map(path => (
        <Route key={path} path={path} element={<ProtectedRoute><VotingRedirect /></ProtectedRoute>} />
      ))}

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
