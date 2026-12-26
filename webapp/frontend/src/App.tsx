import { lazy, Suspense } from 'react'
import { createBrowserRouter, createRoutesFromElements, Outlet, Route, RouterProvider, useLocation } from 'react-router-dom'

import AppShell from './components/AppShell'
import { ErrorBoundary, FeedbackProvider } from './components/Feedback'
import { AuthProvider } from './lib/auth'
import { I18nProvider } from './lib/i18n'
import AdminAuditPage from './pages/AdminAuditPage'
import AdminEvaluationPage from './pages/AdminEvaluationPage'
import AdminMonitorPage from './pages/AdminMonitorPage'
import AdminOverviewPage from './pages/AdminOverviewPage'
import AdminSettingsPage from './pages/AdminSettingsPage'
import AdminUsersPage from './pages/AdminUsersPage'
import ChangePasswordPage from './pages/ChangePasswordPage'
import LoginPage from './pages/LoginPage'
import { Message } from './pages/SimplePages'
import CasePage from './pages/doctor/CasePage'
import { DoctorGuide, DoctorProfile } from './pages/doctor/AccountPages'
import CasesPage from './pages/doctor/CasesPage'
import PatientPage from './pages/doctor/PatientPage'
import PatientsPage from './pages/doctor/PatientsPage'
import ReviewPage from './pages/doctor/ReviewPage'
import { PatientHome, PatientProfile, PatientResult } from './pages/patient/PatientPages'
import { Guard, HomeRedirect, SignedIn } from './routes'

const LearnPage = lazy(() => import('./pages/patient/LearnPage'))  // patients only; keeps the brain outline out of everyone else's bundle

// A data router: only this kind can hold back a navigation (useBlocker in Viewer.tsx).
const router = createBrowserRouter(createRoutesFromElements(
  <Route element={<PageBoundary />}>
    <Route path="/" element={<HomeRedirect />} />
    <Route path="/login" element={<LoginPage />} />
    <Route path="/change-password" element={<SignedIn><ChangePasswordPage /></SignedIn>} />
    <Route element={<Guard><AppShell /></Guard>}>
      <Route path="/admin/overview" element={<Guard roles={['admin']}><AdminOverviewPage /></Guard>} />
      <Route path="/admin/settings" element={<Guard roles={['admin']}><AdminSettingsPage /></Guard>} />
      <Route path="/admin/users" element={<Guard roles={['admin']}><AdminUsersPage /></Guard>} />
      <Route path="/admin/audit" element={<Guard roles={['admin']}><AdminAuditPage /></Guard>} />
      <Route path="/admin/evaluation" element={<Guard roles={['admin']}><AdminEvaluationPage /></Guard>} />
      <Route path="/admin/monitor" element={<Guard roles={['admin']}><AdminMonitorPage /></Guard>} />
      <Route path="/doctor" element={<Guard roles={['doctor']}><PatientsPage /></Guard>} />
      <Route path="/doctor/patients/:id" element={<Guard roles={['doctor']}><PatientPage /></Guard>} />
      <Route path="/doctor/cases" element={<Guard roles={['doctor']}><CasesPage /></Guard>} />
      <Route path="/doctor/cases/:id" element={<Guard roles={['doctor']}><CasePage /></Guard>} />
      <Route path="/doctor/review" element={<Guard roles={['doctor']}><ReviewPage /></Guard>} />
      <Route path="/doctor/profile" element={<Guard roles={['doctor']}><DoctorProfile /></Guard>} />
      <Route path="/doctor/guide" element={<Guard roles={['doctor']}><DoctorGuide /></Guard>} />
      <Route path="/patient" element={<Guard roles={['patient']}><PatientHome /></Guard>} />
      <Route path="/patient/learn" element={<Guard roles={['patient']}><Suspense fallback={null}><LearnPage /></Suspense></Guard>} />
      <Route path="/patient/profile" element={<Guard roles={['patient']}><PatientProfile /></Guard>} />
      <Route path="/patient/results/:id" element={<Guard roles={['patient']}><PatientResult /></Guard>} />
    </Route>
    <Route path="/403" element={<Message text="forbidden" />} />
    <Route path="*" element={<Message text="notFound" />} />
  </Route>,
))

export default function App() {
  return (
    <I18nProvider>
      <FeedbackProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </FeedbackProvider>
    </I18nProvider>
  )
}

/** A crash on one page shows a message instead of a blank app; going to another page clears it. */
function PageBoundary() {
  return <ErrorBoundary key={useLocation().pathname}><Outlet /></ErrorBoundary>
}
