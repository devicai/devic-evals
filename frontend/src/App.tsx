import { App as AntApp, ConfigProvider, theme } from 'antd';
import { Navigate, Routes, Route } from 'react-router';
import AppLayout from './components/Layout/AppLayout';
import { SessionProvider } from './context/SessionContext';
import CatalogsPage from './pages/CatalogsPage';
import DatasetPage from './pages/DatasetPage';
import DatasetsPage from './pages/DatasetsPage';
import ExperimentLayout from './pages/ExperimentLayout';
import ExperimentPage from './pages/ExperimentPage';
import ExperimentsPage from './pages/ExperimentsPage';
import McpPage from './pages/McpPage';
import NewDatasetPage from './pages/NewDatasetPage';
import NewExperimentPage from './pages/NewExperimentPage';
import RunPage from './pages/RunPage';
import SettingsPage from './pages/SettingsPage';

/**
 * Theme tokens — shared with the Devic frontend design system.
 *
 * Primary color: #4661B1 (Devic default)
 * Text color:    #b3b3b3 (dark) / #3F3F46 (light)
 */
const THEME_TOKENS = {
  colorPrimary: '#4661B1',
  colorInfo: '#4661B1',
  colorText: '#b3b3b3',
};

function App() {
  // Dark mode is the default. Extend with a toggle via context if needed.
  const isDark = true;

  return (
    <ConfigProvider
      theme={{
        algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: THEME_TOKENS,
        components: {
          Card: {
            bodyPadding: 10,
          },
          Button: {
            colorPrimaryBorderHover: THEME_TOKENS.colorPrimary,
            defaultHoverBorderColor: THEME_TOKENS.colorPrimary,
          },
        },
      }}
    >
      <div
        data-theme={isDark ? 'dark' : 'light'}
        style={
          {
            '--theme-primary-color': THEME_TOKENS.colorPrimary,
            '--theme-info-color': THEME_TOKENS.colorInfo,
            '--theme-text-color': THEME_TOKENS.colorText,
            '--theme-info-shadow': 'rgba(70, 97, 177, 0.2)',
            height: '100%',
          } as React.CSSProperties
        }
      >
        <AntApp style={{ height: '100%' }}>
          <SessionProvider>
            <Routes>
              <Route element={<AppLayout />}>
                <Route index element={<Navigate to="/experiments" replace />} />
                <Route path="experiments" element={<ExperimentsPage />} />
                <Route path="experiments/new" element={<NewExperimentPage />} />
                <Route path="experiments/:experimentId" element={<ExperimentLayout />}>
                  <Route index element={<ExperimentPage />} />
                  <Route path="runs/:runId" element={<RunPage />} />
                </Route>
                <Route path="catalogs/:catalogId?" element={<CatalogsPage />} />
                <Route path="datasets" element={<DatasetsPage />} />
                <Route path="datasets/new" element={<NewDatasetPage />} />
                <Route path="datasets/:datasetId" element={<DatasetPage />} />
                <Route path="mcp" element={<McpPage />} />
                <Route path="settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/experiments" replace />} />
              </Route>
            </Routes>
          </SessionProvider>
        </AntApp>
      </div>
    </ConfigProvider>
  );
}

export default App;
