import { startInfo } from '../../lib/initialContext';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button, Checkbox, Modal, Segmented, Select, Space, Tag, Typography, theme } from 'antd';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { getDataset, type Experiment, type Run, type Turn } from '../../api';
import { useResource } from '../../hooks/useResource';
import type { Pair } from '../../lib/comparison';
import { versionsOf } from '../../lib/evaluation';
import { responseAt, resultRows, sameResponse } from '../../lib/responseComparison';
import { runPath } from '../../lib/visual';
import { InitialInput } from './InitialInput';
import { JsonView } from './JsonView';
import { RunLink } from './PairDetail';
import { VerdictTag } from './Tags';

const { Text } = Typography;

function SharedInput({ datasetId, caseId }: { datasetId: string; caseId: string }) {
  const [opened, setOpened] = useState(false);

  return (
    <details className="shared-input" onToggle={(e) => setOpened(e.currentTarget.open)}>
      <summary>Initial input</summary>
      {opened && <InputContent datasetId={datasetId} caseId={caseId} />}
    </details>
  );
}
function InputContent({ datasetId, caseId }: { datasetId: string; caseId: string }) {
  const { data, loading } = useResource(datasetId, (signal) => getDataset(datasetId, signal));
  const item = data?.cases.find((c) => c.id === caseId);
  return item ? (
    <InitialInput key={caseId} item={item} datasetId={datasetId} maxHeight={165} />
  ) : (
    <Text type="secondary">{loading ? 'Loading…' : 'Input unavailable'}</Text>
  );
}

function Response({ id, run, turn }: { id: string; run: Run; turn?: Turn }) {
  if (!turn)
    return <Text type="secondary">This run ended after turn {run.turns.at(-1)?.seq}.</Text>;
  return (
    <>
      <div className="comparison-line">
        <Link className="link" to={runPath(id, run.id, { turn: turn.seq })}>
          Turn {turn.seq} of {run.turns.length} ↗
        </Link>
        <VerdictTag verdict={turn.decision?.verdict ?? 'pending'} />
      </div>
      {turn.text && <div className="response-message">{turn.text}</div>}
      {!turn.text && !turn.calls.length && <Text type="secondary">Empty response</Text>}
      {turn.calls.map((call) => {
        const reply = turn.decision?.replies.find((r) => r.id === call.id);
        return (
          <div key={call.id} className="response-call">
            <Link className="link" to={runPath(id, run.id, { turn: turn.seq, call: call.id })}>
              <code>{call.tool}</code> ↗
            </Link>
            <JsonView label={call.tool + ' arguments'} value={call.args} maxHeight={360} />
            {(call.control || reply) && (
              <details>
                <summary>
                  {call.control ? 'Host output' : 'Simulated reply from supervisor'}
                  {!call.control && reply?.source === 'reference' && ' · Based on references'}
                  {!call.control && reply?.source === 'synthetic' && ' · Synthetic'}
                </summary>
                <JsonView
                  label={call.tool + ' output'}
                  value={call.control ? call.control.output : reply.output}
                />
              </details>
            )}
          </div>
        );
      })}
      {turn.decision?.observation && (
        <div className="response-note">
          <Text type="secondary">Supervisor</Text>
          <div>{turn.decision.observation}</div>
        </div>
      )}
    </>
  );
}

function Results({ experiment, runs }: { experiment: Experiment; runs: Run[] }) {
  const [onlyChanges, setOnlyChanges] = useState(false);
  const versions = runs.map((run) => versionsOf(experiment.results, run.id)[0]);
  const rows = resultRows(versions[0]?.value, versions[1]?.value);
  const changed = rows.filter((row) => row.changed);
  return (
    <>
      <div className="comparison-line result-toggle">
        <Text type="secondary">
          {changed.length} of {rows.length} fields differ
        </Text>
        <Checkbox checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)}>
          Differences only
        </Checkbox>
      </div>
      {(!rows.length || (onlyChanges && !changed.length)) && (
        <Text type="secondary">
          {rows.length ? 'The two results match.' : 'No result fields available.'}
        </Text>
      )}
      {(onlyChanges ? changed : rows).map((row) => (
        <section className="compared-field" key={row.key}>
          <Space wrap>
            <Text strong>{row.key}</Text>
            {row.changed && <Tag color="gold">Different</Tag>}
          </Space>
          <div className="response-columns">
            {row.values.map((value, i) => (
              <div key={runs[i].id}>
                <div className="pair-mini">{runs[i].model}</div>
                {value === undefined ? (
                  <Text type="secondary">Not present</Text>
                ) : (
                  <JsonView label={runs[i].model + ' ' + row.key} value={value} />
                )}
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function PairContent({
  experiment,
  pair,
  results,
}: {
  experiment: Experiment;
  pair: Pair;
  results: boolean;
}) {
  const [seq, setSeq] = useState<number>();
  const { token } = theme.useToken();
  const sides = [pair.baseline, pair.candidate];
  const runs = sides.map((s) => s.run);
  const turns = runs.map((r) => responseAt(r, seq));
  const numbers = Array.from(new Set(runs.flatMap((r) => r.turns.map((t) => t.seq)))).sort(
    (a, b) => a - b,
  );
  const options = [
    ...numbers.map((n) => ({ value: n, label: 'Turn ' + n })),
    { value: 0, label: 'Last response' },
  ];
  const pos = options.findIndex((o) => o.value === (seq ?? 0));
  return (
    <>
      {!results && (
        <div className="comparison-line response-nav">
          {numbers.length > 1 ? (
            <Space.Compact>
              <Button
                aria-label="Previous turn"
                disabled={pos <= 0}
                icon={<LeftOutlined />}
                onClick={() => setSeq(options[pos - 1].value)}
              />
              <Select
                aria-label="Compare turns"
                style={{ width: 155 }}
                options={options}
                value={seq ?? 0}
                onChange={(v) => setSeq(v || undefined)}
              />
              <Button
                aria-label={pos === options.length - 2 ? 'Last response' : 'Next turn'}
                disabled={pos === options.length - 1}
                icon={<RightOutlined />}
                onClick={() => setSeq(options[pos + 1].value || undefined)}
              />
            </Space.Compact>
          ) : (
            <Text strong>Last response</Text>
          )}
          <Text type="secondary">
            {turns.some((t) => !t)
              ? 'Only one run reached this turn'
              : sameResponse(turns[0], turns[1])
                ? 'Identical text and tool calls'
                : 'Text or tool calls differ'}
          </Text>
        </div>
      )}
      <div className="response-columns">
        {sides.map((item, i) => {
          const result = results && versionsOf(experiment.results, item.run.id)[0];
          return (
            <section
              className="response-side"
              aria-label={(i ? 'Candidate' : 'Baseline') + ' ' + item.run.model}
              key={item.run.id}
              style={{
                borderColor: token.colorBorderSecondary,
                borderTopColor: i ? token.purple : token.blue,
              }}
            >
              <div className="comparison-line response-heading">
                <div>
                  <Text type="secondary">{i ? 'Candidate' : 'Baseline'}</Text>
                  <div>
                    <Text strong>{item.run.model}</Text>
                  </div>
                </div>
                <RunLink id={experiment.id} item={item} />
              </div>
              <Link
                className="link"
                to={
                  runPath(experiment.id, item.run.id) +
                  (item.run.host?.initialContext?.length ? '?history=1' : '?turn=1')
                }
              >
                {startInfo(item.run).label} ↗
              </Link>
              {results ? (
                <Text type="secondary">
                  {result
                    ? 'Version ' + result.version + ' · ' + result.author
                    : 'Result unavailable'}
                </Text>
              ) : (
                <Response id={experiment.id} run={item.run} key={turns[i]?.id} turn={turns[i]} />
              )}
            </section>
          );
        })}
      </div>
      {results && <Results experiment={experiment} runs={runs} />}
    </>
  );
}

export function ResponseComparison({
  experiment,
  pairs,
  index,
  select,
}: {
  experiment: Experiment;
  pairs: Pair[];
  index: number;
  select: (index: number) => void;
}) {
  const [view, setView] = useState('Responses');
  const { caseId, repetition } = pairs[index].baseline.run;
  return (
    <Modal
      open
      width="min(1180px, 96vw)"
      centered
      footer={null}
      onCancel={() => select(-1)}
      title={'Compare · ' + caseId + ' #' + repetition}
      className="compare-dialog"
    >
      <div className="response-toolbar comparison-line">
        <Segmented options={['Responses', 'Supervisor results']} value={view} onChange={setView} />
        <Space>
          <Button
            size="small"
            aria-label="Previous pair"
            disabled={!index}
            icon={<LeftOutlined />}
            onClick={() => select(index - 1)}
          />
          <Text type="secondary">
            {index + 1} of {pairs.length}
          </Text>
          <Button
            size="small"
            aria-label="Next pair"
            disabled={index === pairs.length - 1}
            icon={<RightOutlined />}
            onClick={() => select(index + 1)}
          />
        </Space>
      </div>
      <div className="response-body" key={pairs[index].candidate.run.id + view}>
        <SharedInput datasetId={experiment.datasetId} caseId={caseId} />
        <PairContent
          experiment={experiment}
          pair={pairs[index]}
          results={view === 'Supervisor results'}
        />
      </div>
    </Modal>
  );
}
