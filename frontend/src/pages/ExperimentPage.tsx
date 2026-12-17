import { UsageSummary } from '../components/evaluation/UsageSummary';
import { Card, Space, Tabs, Typography } from 'antd';
import { useSearchParams } from 'react-router';
import type { Experiment } from '../api';
import { JsonView } from '../components/evaluation/JsonView';
import { PageHeader } from '../components/evaluation/PageHeader';
import { RunsTable } from '../components/evaluation/RunsTable';
import { Summary } from '../components/evaluation/Summary';
import { StatusTag } from '../components/evaluation/Tags';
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
        <JsonView
          value={experiment.experimentSchema}
          label="Experiment result schema"
        />
      </Card>
    </Space>
  );
}

function ExperimentPage() {
  const { experiment, resource } = useExperiment();
  const [params, setParams] = useSearchParams();
  const tabs = [
    {
      key: 'summary',
      label: 'Summary',
      children: <Summary experiment={experiment} />,
    },
    {
      key: 'runs',
      label: `Runs (${experiment.runs.length})`,
      children: <RunsTable experiment={experiment} />,
    },
    {
      key: 'setup',
      label: 'Setup',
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
        tag={<StatusTag status={experiment.status} />}
        details={`Created ${formatDate(experiment.createdAt)}. ${
          experiment.mode === 'internal' ? 'Internal' : 'External'
        } supervisor.`}
      />
      <UsageSummary billing={experiment.billing} />
      <Tabs
        activeKey={tabs.some(({ key }) => key === tab) ? tab : 'summary'}
        onChange={(key) =>
          setParams(key === 'summary' ? {} : { tab: key }, { replace: true })
        }
        items={tabs}
      />
    </>
  );
}

export default ExperimentPage;
