import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import { AuthProvider } from './auth/AuthProvider'
import { RequireAuth } from './auth/RequireAuth'
import { RequireStaff } from './auth/RequireStaff'
import { AssistantPage } from './pages/AssistantPage'
import { DashboardPage } from './pages/DashboardPage'
import { LoginPage } from './pages/LoginPage'
import { ASSISTANT_PATH, DASHBOARD_PATH } from './routes'

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path={DASHBOARD_PATH}
            element={
              <RequireStaff>
                <DashboardPage />
              </RequireStaff>
            }
          />
          <Route
            path={ASSISTANT_PATH}
            element={
              <RequireAuth>
                <AssistantPage />
              </RequireAuth>
            }
          />
          <Route path="*" element={<Navigate to={DASHBOARD_PATH} replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
