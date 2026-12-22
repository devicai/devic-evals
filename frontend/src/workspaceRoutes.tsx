import { Route } from 'react-router';
import ProjectsPage from './pages/ProjectsPage';
import DatasetPage from './pages/DatasetPage';
import DatasetsPage from './pages/DatasetsPage';
import ExperimentLayout from './pages/ExperimentLayout';
import ExperimentPage from './pages/ExperimentPage';
import ExperimentsPage from './pages/ExperimentsPage';
import NewDatasetPage from './pages/NewDatasetPage';
import NewExperimentPage from './pages/NewExperimentPage';
import RunPage from './pages/RunPage';

export const workspaceRoutes = (
  <>
    <Route path="experiments" element={<ExperimentsPage />} />
    <Route path="experiments/new" element={<NewExperimentPage />} />
    <Route path="experiments/:experimentId" element={<ExperimentLayout />}>
      <Route index element={<ExperimentPage />} />
      <Route path="runs/:runId" element={<RunPage />} />
    </Route>
    <Route path="projects" element={<ProjectsPage />} />
    <Route path="datasets" element={<DatasetsPage />} />
    <Route path="datasets/new" element={<NewDatasetPage />} />
    <Route path="datasets/:datasetId" element={<DatasetPage />} />
  </>
);
