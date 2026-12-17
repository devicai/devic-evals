import { Outlet, useOutletContext, useParams } from 'react-router';
import { getExperiment, type Experiment } from '../api';
import { ResourceState } from '../components/evaluation/ResourceState';
import { useResource, type Resource } from '../hooks/useResource';

interface Context {
  experiment: Experiment;
  resource: Resource<Experiment>;
}

/** Shares one loaded experiment between its page and the pages of its runs. */
function ExperimentLayout() {
  const { experimentId } = useParams();
  const resource = useResource(
    `experiment:${experimentId}`,
    (signal) => getExperiment(experimentId, signal),
    ({ status }) => (status === 'running' || status === 'grading') && 5_000,
  );
  return (
    <div style={{ padding: 10 }}>
      <ResourceState resource={resource}>
        {(experiment) => (
          <Outlet context={{ experiment, resource } satisfies Context} />
        )}
      </ResourceState>
    </div>
  );
}

export const useExperiment = () => useOutletContext<Context>();

export default ExperimentLayout;
