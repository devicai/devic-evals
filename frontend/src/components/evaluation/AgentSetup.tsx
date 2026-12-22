import { Policy } from './ContextComparison';
import { useState } from 'react';
import { Alert, Card, Collapse, Descriptions, Select, Space, Tag, Typography } from 'antd';
import { Link } from '../../navigation';
import type { Experiment, Run } from '../../api';
import { configurationLabel, effortName } from '../../lib/configurations';
import { useSession } from '../../context/SessionContext';
import { ExperimentCatalog } from '../../pages/ExperimentCatalog';
import { JsonView } from './JsonView';

const unknown = 'Not recorded';
const effort = (value?: string | null) =>
  value === null ? 'Provider default' : (value ?? unknown);

export function AgentSetup({ experiment, run }: { experiment: Experiment; run?: Run }) {
  const { canRead } = useSession();
  const [selected, setSelected] = useState<string>();
  const current =
    run ??
    experiment.runs.find((r) => r.id === selected) ??
    experiment.runs.find((r) => r.host?.setupId) ??
    experiment.runs[0];
  if (!current) return <Alert message="No runs yet" type="info" />;
  const host = current.host;
  const setup = host?.setupId ? experiment.agentSetups?.[host.setupId] : undefined;
  const target = host ?? experiment.catalogTarget;
  const path = '/experiments/' + encodeURIComponent(experiment.id);
  const title = current.caseId + ' · ' + configurationLabel(current) + ' · #' + current.repetition;
  const tools = setup?.fixedTools;
  const variant = experiment.contextVariants?.find((v) => v.id === current.contextVariantId);
  return (
    <Space direction="vertical" size={12} style={{ width: '100%', overflowWrap: 'anywhere' }}>
      <Card size="small" title="Agent configuration">
        {!run && (
          <div style={{ marginBottom: 16 }}>
            <Typography.Paragraph type="secondary">
              Inspect the first inference of each run. Its instructions and tools may vary by case.
            </Typography.Paragraph>
            <Space wrap>
              <Select
                showSearch
                optionFilterProp="label"
                aria-label="Inspect run setup"
                style={{ width: 'min(460px, 66vw)' }}
                value={current.id}
                onChange={setSelected}
                options={experiment.runs.map((r) => ({
                  value: r.id,
                  label: r.caseId + ' · ' + configurationLabel(r) + ' · #' + r.repetition,
                }))}
              />
              <Link
                className="link"
                to={path + '/runs/' + encodeURIComponent(current.id) + '?tab=agent'}
              >
                Open run →
              </Link>
            </Space>
          </div>
        )}
        {run && <Typography.Paragraph type="secondary">{title}</Typography.Paragraph>}
        <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 3 }} layout="vertical">
          <Descriptions.Item label="Base model">
            {setup?.baseModel ??
              (current.model === 'original' ? host?.model : undefined) ??
              unknown}
          </Descriptions.Item>
          <Descriptions.Item label="Requested model">
            {current.model === 'original' ? 'Agent default' : current.model}
          </Descriptions.Item>
          <Descriptions.Item label="Execution model">
            {host ? (
              <Space wrap>
                {host.model}
                <Tag>{host.provider}</Tag>
              </Space>
            ) : (
              unknown
            )}
          </Descriptions.Item>
          <Descriptions.Item label="Base reasoning effort">
            {effort(setup?.baseReasoningEffort)}
          </Descriptions.Item>
          <Descriptions.Item label="Requested effort">
            {effortName(current.reasoningEffort ?? 'inherit')}
          </Descriptions.Item>
          <Descriptions.Item label="Execution effort">
            {setup?.reasoningEffort ? (
              <Tag color="blue">{setup.reasoningEffort}</Tag>
            ) : (
              effort(setup?.reasoningEffort)
            )}
          </Descriptions.Item>
          {target && (
            <Descriptions.Item
              label={
                target.kind === 'agent'
                  ? 'Agent'
                  : target.kind === 'assistant'
                    ? 'Assistant'
                    : target.kind
              }
              span={3}
            >
              {target.target}
            </Descriptions.Item>
          )}
        </Descriptions>
        {!setup && (
          <Alert
            style={{ marginTop: 12 }}
            type="info"
            showIcon
            message={
              current.status === 'ready' && !host
                ? 'Waiting for the first inference'
                : 'The host did not record the agent setup for this run'
            }
            description="Reference prompts and tool calls belong to other executions. Only settings reported by this run are shown here."
          />
        )}
      </Card>
      {variant && (
        <Card size="small" title={'Context · ' + variant.id}>
          <Policy variant={variant} />
        </Card>
      )}
      {!setup && current.turns[0]?.visibleTools && (
        <Card title="Tools visible on turn 1" size="small">
          <Typography.Paragraph type="secondary">
            Recorded names only. This trace does not identify which tools were fixed.
          </Typography.Paragraph>
          <Space wrap>
            {current.turns[0].visibleTools.map((name) => (
              <Tag key={name}>{name}</Tag>
            ))}
          </Space>
        </Card>
      )}
      {setup && (
        <Card title="System prompt" size="small">
          {setup.systemPrompt ? (
            <JsonView label="System prompt" value={setup.systemPrompt} maxHeight={360} />
          ) : (
            'Empty prompt'
          )}
        </Card>
      )}
      {tools && (
        <Card title={'Fixed tools (' + tools.length + ')'} size="small">
          <Typography.Paragraph type="secondary">
            Available before any search or load, including pinned tools and controls.
          </Typography.Paragraph>
          {tools.length ? (
            <Collapse
              key={current.id}
              size="small"
              items={tools.map((t) => ({
                key: t.name,
                label: <Typography.Text code>{t.name}</Typography.Text>,
                children: (
                  <>
                    {t.description && <Typography.Paragraph>{t.description}</Typography.Paragraph>}
                    <JsonView label={t.name + ' input schema'} value={t.inputSchema} />
                  </>
                ),
              }))}
            />
          ) : (
            'No tools were provided initially.'
          )}
        </Card>
      )}
      {canRead && experiment.catalog && (
        <Card title="Smart Tools" size="small">
          <Typography.Paragraph>
            <Link className="link" to={path + '?tab=catalog'}>
              Full experiment catalog →
            </Link>
          </Typography.Paragraph>
          <ExperimentCatalog key={current.id} id={experiment.id} runId={current.id} />
        </Card>
      )}
    </Space>
  );
}
