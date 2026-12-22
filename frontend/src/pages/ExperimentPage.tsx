import {ArchiveAction, ProjectLabel} from '../components/evaluation/Organization';
import { AgentSetup } from '../components/evaluation/AgentSetup';
import { comparisonView } from '../lib/configurations';
import { ExperimentCatalog } from './ExperimentCatalog';
import { useState } from 'react';
import { Alert, App, Button, Card, Space, Tabs, Typography } from 'antd';
import { useSearchParams } from 'react-router';
import { Link } from '../navigation';
import { cancelExperiment, retryExperiment, type ApiError, type Experiment } from '../api';
import { JsonView } from '../components/evaluation/JsonView';
import { PageHeader } from '../components/PageHeader';
import { RunsTable } from '../components/evaluation/RunsTable';
import { Summary } from '../components/evaluation/Summary';
import { StatusTag } from '../components/evaluation/Tags';
import { useSession } from '../context/SessionContext';
import { formatDate } from '../lib/format';
import { useExperiment } from './ExperimentLayout';

function Setup({ experiment }: { experiment: Experiment }) {
  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <Card title="Instructions for the supervisor">
        {experiment.instructions ? (
          <JsonView value={experiment.instructions} label="Instructions" />
        ) : (
          <Typography.Text type="secondary">
            This experiment has no extra instructions
          </Typography.Text>
        )}
      </Card>
      <Card title="Schema of each run result">
        <JsonView value={experiment.runSchema} label="Run result schema" />
      </Card>
      <Card title="Schema of the experiment result">
        <JsonView value={experiment.experimentSchema} label="Experiment result schema" />
      </Card>
    </Space>
  );
}

/** Runs a change and reloads, also after an error: the state may be another one. */
function useChange(reload: () => void) {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const change = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      message.success(done);
    } catch (reason) {
      message.error((reason as ApiError).message);
    } finally {
      setBusy(false);
      reload();
    }
  };
  return { busy, change };
}

function ExperimentPage() {
  const { experiment, resource } = useExperiment();
  const { canWrite, canRead } = useSession();
  const { modal } = App.useApp();
  const { busy, change } = useChange(resource.reload);
  const open = experiment.status === 'running' || experiment.status === 'grading';
  // The service stops calling its model after three failures in a row.
  const stopped = open && experiment.mode === 'internal' && experiment.failures >= 3;

  const confirmCancel = () =>
    modal.confirm({
      title: 'Cancel this experiment?',
      content:
        'The runs that are not completed stop and cannot be resumed. What is already recorded stays.',
      okText: 'Cancel experiment',
      okButtonProps: { danger: true },
      cancelText: 'Keep it running',
      onOk: () => change(() => cancelExperiment(experiment.id), 'Experiment cancelled'),
    });

  const [params, setParams] = useSearchParams();
  const comparison = comparisonView(experiment);
  const tabs = [
    {
      key: 'summary',
      label: 'Summary',
      children: <Summary experiment={comparison} />,
    },
    {
      key: 'runs',
      label: `Runs (${experiment.runs.length})`,
      children: <RunsTable experiment={comparison} reload={resource.reload} />,
    },
    {
      key: 'agent',
      label: 'Agent setup',
      children: <AgentSetup experiment={experiment} />,
    },
    ...(canRead && experiment.catalog
      ? [
          {
            key: 'catalog',
            label: 'Smart Tools',
            children: (
              <ExperimentCatalog id={experiment.id} target={experiment.catalogTarget?.target} />
            ),
          },
        ]
      : []),
    {
      key: 'setup',
      label: 'Supervisor setup',
      children: <Setup experiment={experiment} />,
    },
  ];
  const tab = params.get('tab');

  return (
    <>
      <PageHeader
        resource={resource}
        trail={[{ label: 'Experiments', to: '/experiments' }]}
        title={experiment.name}
        tag={<Space wrap><StatusTag status={experiment.status} /><ProjectLabel projectId={experiment.projectId} kind="experiments"/><ArchiveAction kind="experiments" item={experiment} reload={resource.reload}/></Space>}
        details={
          <>
            Created {formatDate(experiment.createdAt)}.{' '}
            {experiment.mode === 'internal' ? 'Internal' : 'External'} supervisor.{' '}
            {canRead && (
              <Link className="link" to={`/datasets/${encodeURIComponent(experiment.datasetId)}`}>
                See the dataset
              </Link>
            )}
          </>
        }
        extra={
          canWrite &&
          open && (
            <Button danger onClick={confirmCancel} disabled={busy}>
              Cancel experiment
            </Button>
          )
        }
      />
      {stopped && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          message="The internal supervisor stopped after several errors"
          description={experiment.internalError}
          action={
            canWrite && (
              <Button
                size="small"
                loading={busy}
                onClick={() => change(() => retryExperiment(experiment.id), 'Supervisor resumed')}
              >
                Resume
              </Button>
            )
          }
        />
      )}
      <Tabs
        activeKey={tabs.some(({ key }) => key === tab) ? tab : 'summary'}
        onChange={(key) => setParams(key === 'summary' ? {} : { tab: key }, { replace: true })}
        items={tabs}
      />
    </>
  );
}

export default ExperimentPage;
