import { BrowserRouter, Route, Routes } from 'react-router-dom'

import { AuthProvider } from './auth/AuthProvider'
import { RequireAuth } from './auth/RequireAuth'
import { RequireDashboardRole } from './auth/RequireDashboardRole'
import { ErrorBoundary } from './components/ErrorBoundary'
import { AssistantPage } from './pages/AssistantPage'
import { DashboardPage } from './pages/DashboardPage'
import { LoginPage } from './pages/LoginPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ASSISTANT_PATH, DASHBOARD_PATH } from './routes'
import { ThemeProvider } from './theme/ThemeProvider'

export default function App() {
  return (
    <BrowserRouter>
      <ThemeProvider>
        <ErrorBoundary>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                path={DASHBOARD_PATH}
                element={
                  <RequireDashboardRole>
                    <DashboardPage />
                  </RequireDashboardRole>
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
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </AuthProvider>
        </ErrorBoundary>
      </ThemeProvider>
    </BrowserRouter>
  )
}
