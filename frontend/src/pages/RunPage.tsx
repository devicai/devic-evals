import { ContextSummary, ToolOrigin } from '../components/evaluation/InitialContext';
import {ArchiveAction} from '../components/evaluation/Organization';
import { AgentSetup } from '../components/evaluation/AgentSetup';
import { configurationLabel } from '../lib/configurations';
import { useSession } from '../context/SessionContext';
import { ExperimentCatalog } from './ExperimentCatalog';
import { Alert, Card, Result, Space, Tabs } from 'antd';
import { Link, useLocation, useParams, useSearchParams } from 'react-router';
import { getDataset } from '../api';
import { JsonView, ObjectView } from '../components/evaluation/JsonView';
import { PageHeader } from '../components/PageHeader';
import { ReferenceSteps } from '../components/evaluation/ReferenceSteps';
import { ResultVersions } from '../components/evaluation/ResultVersions';
import { focusTurnMap, RunOverview, type OpenTurn } from '../components/evaluation/RunOverview';
import { StatusTag } from '../components/evaluation/Tags';
import { Timeline } from '../components/evaluation/Timeline';
import { useResource } from '../hooks/useResource';
import { runUsage, versionsOf } from '../lib/evaluation';
import { formatCost, formatDuration, formatNumber } from '../lib/format';
import { runDetails } from '../lib/visual';
import { useExperiment } from './ExperimentLayout';

function RunPage() {
  const { canRead } = useSession();
  const { runId } = useParams();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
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
  const [result] = versionsOf(experiment.results, run.id);
  const turn = Number(params.get('turn')) || undefined;
  const open: OpenTurn = (seq, call) =>
    setParams({ turn: String(seq), ...(call ? { call } : {}) }, { replace: true });
  const showTab = (key: string) =>
    setParams(key === 'timeline' ? {} : { tab: key }, { replace: true });
  const tabs = ['timeline', 'agent', 'result', 'state', 'case'];
  if (canRead && experiment.catalog) tabs.push('catalog');
  const tab = params.get('tab');
  const item = dataset.data?.cases.find(({ id }) => id === run.caseId);
  const references = dataset.data?.references.filter(({ id }) => item?.referenceIds.includes(id));
  const tools = [...new Set(references?.flatMap(ref => ref.steps.map(step => step.tool)))];
  const origins = tools.length > 0 && (
    <Space direction="vertical">
      {tools.map(tool => <ToolOrigin key={tool} run={run} tool={tool}/>)}
    </Space>
  );

  return (
    <>
      <PageHeader
        resource={resource}
        extra={tab === 'agent' ? <Link className="link" to="?tab=timeline">Timeline →</Link> : <Link className="link" to="?tab=agent">Agent setup →</Link>}
        trail={[
          { label: 'Experiments', to: '/experiments' },
          { label: experiment.name, to: `${experimentPath}?tab=runs` },
        ]}
        title={run.caseId}
        tag={<Space><StatusTag status={run.status} /><ArchiveAction kind="runs" item={run} experimentId={experiment.id} reload={resource.reload}/></Space>}
        details={[
          `${configurationLabel(run)}, ${runDetails(run)}.`,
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
          description={dataset.error.message}
        />
      )}
      {tab !== 'agent' && (
        <RunOverview
          run={run}
          billing={experiment.billing?.runs[run.id]}
          resultVersion={result?.version}
          selected={turn}
          onOpen={open}
          onResult={() => showTab('result')}
        />
      )}
      <Tabs
        key={run.id}
        activeKey={tabs.includes(tab) ? tab : 'timeline'}
        onChange={showTab}
        items={[
          {
            key: 'timeline',
            label: 'Timeline',
            children: (
              <Timeline
                run={run}
                historyStep={Number(params.get('history'))||undefined}
                item={item}
                onBack={() => focusTurnMap(turn)}
                dataset={dataset.data}
                target={
                  turn && { turn, call: params.get('call') ?? undefined, request: location.key }
                }
              />
            ),
          },
          {
            key: 'agent',
            label: 'Agent setup',
            children: <AgentSetup experiment={experiment} run={run} />,
          },
          ...(canRead && experiment.catalog
            ? [
                {
                  key: 'catalog',
                  label:
                    'Smart Tools' + (run.toolCount !== undefined ? ' (' + run.toolCount + ')' : ''),
                  children: (
                    <>
                      <div style={{ marginBottom: 12 }}>
                        <Link className="link" to={experimentPath + '?tab=catalog'}>
                          View full experiment catalog →
                        </Link>
                      </div>
                      <ExperimentCatalog
                        id={experiment.id}
                        runId={run.id}
                        target={experiment.catalogTarget?.target}
                      />
                    </>
                  ),
                },
              ]
            : []),
          {
            key: 'result',
            label: 'Result',
            children: (
              <>
                <ContextSummary run={run} />
                {tools.length > 0 && (
                  <details open={tools.length <= 3} style={{ marginBottom: 16 }}>
                    <summary style={{ cursor: 'pointer', marginBottom: 6 }}>Tools in the references · {tools.length}</summary>
                    {origins}
                  </details>
                )}
                <ResultVersions
                  results={experiment.results}
                  scope={run.id}
                  empty="The supervisor writes this result after the final answer"
                />
              </>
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
                <ContextSummary run={run} />
                {references?.length > 0 && <Card size="small" title="Tools in the references">
                  <Space direction="vertical">
                    <span>References are available to the supervisor. The timeline shows which calls the model made.</span>
                    {origins}
                  </Space>
                </Card>}
                <Card title="Plan for the supervisor">
                  <JsonView value={item?.plan} label="Plan" />
                </Card>
                {references?.map((reference) => (
                  <ReferenceSteps key={reference.id} reference={reference} />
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
