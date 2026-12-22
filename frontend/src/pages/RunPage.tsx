import { ContextSummary, ToolOrigin } from '../components/evaluation/InitialContext';
import { ArchiveAction } from '../components/evaluation/Organization';
import { AgentSetup } from '../components/evaluation/AgentSetup';
import { comparisonQuery } from '../lib/comparison';
import { configurationLabel, comparisonView } from '../lib/configurations';
import { useSession } from '../context/SessionContext';
import { ExperimentCatalog } from './ExperimentCatalog';
import { Alert, Card, Result, Space, Tabs } from 'antd';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { Link } from '../navigation';
import { getDataset } from '../api';
import { JsonView, ObjectView } from '../components/evaluation/JsonView';
import { PageHeader } from '../components/PageHeader';
import { ReferenceSteps } from '../components/evaluation/ReferenceSteps';
import { ResultVersions } from '../components/evaluation/ResultVersions';
import { RunOverview, type OpenTurn } from '../components/evaluation/RunOverview';
import { RunBrief, RunPicker } from '../components/evaluation/RunBrief';
import { useEffect, useRef, useState } from 'react';
import { Timeline } from '../components/evaluation/Timeline';
import { useResource } from '../hooks/useResource';
import { runUsage, versionsOf } from '../lib/evaluation';
import { formatCost, formatDuration, formatNumber } from '../lib/format';
import { runDetails } from '../lib/visual';
import { useExperiment } from './ExperimentLayout';

function RunPage() {
  const { canRead, runAction } = useSession();
  const { runId } = useParams();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const { experiment, resource } = useExperiment();
  const dataset = useResource(`dataset:${experiment.datasetId}`, (signal) =>
    getDataset(experiment.datasetId, signal),
  );
  const experimentPath = `/experiments/${encodeURIComponent(experiment.id)}`;
  const technical = useRef<HTMLDetailsElement>(null);
  const tab = params.get('tab');
  const details = !!tab && tab !== 'timeline';
  const [expanded, setExpanded] = useState(details);
  useEffect(() => {
    if (details && technical.current) {
      technical.current.open = true;
      technical.current.scrollIntoView({ block: 'start' });
    }
  }, [details, location.key, dataset.data]);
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
  const comparison = comparisonQuery(comparisonView(experiment), run.id);
  const usage = runUsage(run);
  const [result] = versionsOf(experiment.results, run.id);
  const turn = Number(params.get('turn')) || undefined;
  const open: OpenTurn = (seq, call) =>
    setParams({ turn: String(seq), ...(call ? { call } : {}) }, { replace: true });
  const showTab = (key: string) => setParams({ tab: key }, { replace: true });
  const tabs = ['usage', 'agent', 'result', 'state', 'case'];
  if (canRead && experiment.catalog) tabs.push('catalog');

  const item = dataset.data?.cases.find(({ id }) => id === run.caseId);
  const references = dataset.data?.references.filter(({ id }) => item?.referenceIds.includes(id));
  const tools = [...new Set(references?.flatMap((ref) => ref.steps.map((step) => step.tool)))];
  const origins = tools.length > 0 && (
    <Space direction="vertical">
      {tools.map((tool) => (
        <ToolOrigin key={tool} run={run} tool={tool} />
      ))}
    </Space>
  );

  return (
    <>
      <PageHeader
        resource={resource}
        trail={[
          { label: 'Experiments', to: '/experiments' },
          { label: experiment.name, to: `${experimentPath}?tab=runs` },
        ]}
        title={item?.title || run.caseId}
        tag={
          <Space wrap>
            {runAction &&
              !run.archivedAt &&
              !experiment.archivedAt &&
              experiment.status === 'running' &&
              run.status === 'ready' &&
              !run.turns.length &&
              !run.host &&
              runAction({
                experimentId: experiment.id,
                runId: run.id,
                projectId: experiment.projectId,
                target: experiment.catalogTarget,
                model: run.model,
                mode: experiment.mode,
                reload: resource.reload,
              })}
            {comparison && (
              <Link className="link" to={experimentPath + '?' + comparison}>
                Compare side by side →
              </Link>
            )}
            <ArchiveAction
              kind="runs"
              item={run}
              experimentId={experiment.id}
              reload={resource.reload}
            />
          </Space>
        }
        details={[
          item?.title && run.caseId + ' ·',
          run.status === 'completed' ? 'Run finished ·' : run.status.replaceAll('_', ' ') + ' ·',
          `${configurationLabel(run)}, ${runDetails(run)} · ${run.turns.length} ${run.turns.length === 1 ? 'turn' : 'turns'}`,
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
      <RunPicker id={experiment.id} runs={experiment.runs} run={run} dataset={dataset.data} />
      <RunBrief
        key={'brief-' + run.id}
        run={run}
        item={item}
        dataset={dataset.data}
        result={result}
        loading={dataset.loading}
      />
      <Timeline key={run.id} run={run} item={item} dataset={dataset.data} />
      <details
        className="run-technical"
        ref={technical}
        key={'details-' + run.id}
        onToggle={(event) => setExpanded(event.currentTarget.open)}
        open={details}
      >
        <summary>
          Technical details{' '}
          <span>
            {usage.measured > 0
              ? `${formatNumber(usage.inputTokens + usage.outputTokens)} tokens · ${formatCost(usage.costUsd)} · ${formatDuration(usage.latencyMs)} · ${usage.measured}/${usage.turns} turns measured`
              : 'Usage not reported'}{' '}
            · Agent setup · Results · Evidence
          </span>
        </summary>
        {(expanded || details) && (
          <Tabs
            activeKey={tabs.includes(tab) ? tab : 'usage'}
            onChange={showTab}
            items={[
              {
                key: 'usage',
                label: 'Usage and turn map',
                children: (
                  <RunOverview
                    run={run}
                    billing={experiment.billing?.runs[run.id]}
                    selected={turn}
                    onOpen={open}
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
                        'Smart Tools' +
                        (run.toolCount !== undefined ? ' (' + run.toolCount + ')' : ''),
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
                        <summary style={{ cursor: 'pointer', marginBottom: 6 }}>
                          Tools in the references · {tools.length}
                        </summary>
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
                    {references?.length > 0 && (
                      <Card size="small" title="Tools in the references">
                        <Space direction="vertical">
                          <span>
                            References are available to the supervisor. The timeline shows which
                            calls the model made.
                          </span>
                          {origins}
                        </Space>
                      </Card>
                    )}
                    <Card title="Plan for the supervisor">
                      {item?.expectations?.length > 0 && (
                        <JsonView label="Expectations" value={item.expectations} />
                      )}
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
        )}
      </details>
    </>
  );
}

export default RunPage;
