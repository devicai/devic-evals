import { UsageSummary } from '../components/evaluation/UsageSummary';
import { Alert, Card, Result, Space, Tabs, Typography } from 'antd';
import { Link, useParams } from 'react-router';
import { getDataset } from '../api';
import { JsonView, ObjectView } from '../components/evaluation/JsonView';
import { PageHeader } from '../components/evaluation/PageHeader';
import { ResultVersions } from '../components/evaluation/ResultVersions';
import { StatusTag } from '../components/evaluation/Tags';
import { Timeline } from '../components/evaluation/Timeline';
import { useResource } from '../hooks/useResource';
import { runUsage } from '../lib/evaluation';
import { formatCost, formatDuration, formatNumber } from '../lib/format';
import { useExperiment } from './ExperimentLayout';

function RunPage() {
  const { runId } = useParams();
  const { experiment, resource } = useExperiment();
  const dataset = useResource(`dataset:${experiment.datasetId}`, (signal) =>
    getDataset(experiment.datasetId, signal),
  );
  const experimentPath = `/experiments/${encodeURIComponent(experiment.id)}`;
  const run = experiment.runs.find((item) => item.id === runId);
  if (!run) {
    return (
      <Result
        status="404"
        title="This run does not exist"
        extra={
          <Link className="link" to={`${experimentPath}?tab=runs`}>
            See the runs of this experiment
          </Link>
        }
      />
    );
  }
  const usage = runUsage(run);
  const item = dataset.data?.cases.find(({ id }) => id === run.caseId);
  const references = dataset.data?.references.filter(({ id }) =>
    item?.referenceIds.includes(id),
  );

  return (
    <>
      <PageHeader
        resource={resource}
        trail={[
          { label: 'Experiments', to: '/experiments' },
          { label: experiment.name, to: `${experimentPath}?tab=runs` },
        ]}
        title={run.caseId}
        tag={<StatusTag status={run.status} />}
        details={[
          `${run.model}, repetition ${run.repetition}.`,
          usage.measured > 0 &&
            `${formatNumber(usage.inputTokens + usage.outputTokens)} tokens, ${formatCost(usage.costUsd)}, ${formatDuration(usage.latencyMs)}.`,
          usage.measured < usage.turns &&
            `${usage.measured} of ${usage.turns} turns reported usage.`,
        ]
          .filter(Boolean)
          .join(' ')}
      />
      {dataset.error && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message="The case and its evidence could not be loaded"
          description={dataset.error}
        />
      )}
      <UsageSummary billing={experiment.billing?.runs[run.id]} />
      <Tabs
        key={run.id}
        items={[
          {
            key: 'timeline',
            label: 'Timeline',
            children: (
              <Timeline run={run} input={item?.input} dataset={dataset.data} />
            ),
          },
          {
            key: 'result',
            label: 'Result',
            children: (
              <ResultVersions
                results={experiment.results}
                scope={run.id}
                empty="The supervisor writes this result after the final answer"
              />
            ),
          },
          {
            key: 'state',
            label: 'Simulated state',
            children: <ObjectView value={run.state} label="Simulated state" />,
          },
          {
            key: 'case',
            label: 'Case and evidence',
            children: (
              <Space direction="vertical" size={12} style={{ width: '100%' }}>
                <Card title="Plan for the supervisor">
                  <JsonView value={item?.plan} label="Plan" />
                </Card>
                {references?.map((reference) => (
                  <Card key={reference.id} title={`Reference ${reference.id}`}>
                    <Space direction="vertical" style={{ width: '100%' }}>
                      {reference.steps.map((step, index) => (
                        <div key={index}>
                          <Typography.Text strong>
                            {reference.id}:{index + 1}
                          </Typography.Text>{' '}
                          <Typography.Text code>{step.tool}</Typography.Text>
                          <JsonView
                            value={{ args: step.args, output: step.output }}
                            label={`Step ${index + 1}`}
                            maxHeight={200}
                          />
                        </div>
                      ))}
                    </Space>
                  </Card>
                ))}
              </Space>
            ),
          },
        ]}
      />
    </>
  );
}

export default RunPage;
