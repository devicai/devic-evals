import { AutoComplete, Button, Col, Form, Input, InputNumber, Row, Select } from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faPlus } from '@fortawesome/free-solid-svg-icons';
import { comparesModels } from '../../lib/drafts';
import { METRIC_LABELS } from '../../lib/format';
import { ItemCard, nameRules } from './shared';

const UNITS: Record<string, string> = {
  passRate: '%',
  resultRate: '%',
  savingsPct: '%',
  costUsd: 'USD',
  latencyP95Ms: 'ms',
};

const HELP: Record<string, string> = {
  passRate: 'Runs in which every turn passed.',
  resultRate: 'Runs whose result has "true" in the chosen field.',
  compactions: 'Completed model checkpoints, excluding degraded summaries.',
  offloadTurns: 'Inferences with older messages replaced or omitted.',
  regressions: 'Runs that the baseline passed and this model did not.',
  savingsPct: 'How much less it costs than the baseline.',
  costUsd: 'Total cost of the model, without the supervisor.',
  tokens: 'Input and output tokens of the model.',
  latencyP95Ms: '95% of the runs are at least this fast.',
};

const OPERATORS = [
  { value: '>=', label: 'At least (≥)' },
  { value: '<=', label: 'At most (≤)' },
  { value: '==', label: 'Exactly (=)' },
  { value: '!=', label: 'Different from (≠)' },
  { value: '>', label: 'More than (>)' },
  { value: '<', label: 'Less than (<)' },
];

function Criterion({
  name,
  models,
  cases,
  paths,
}: {
  name: number;
  models: string[];
  cases: string[];
  paths: string[];
}) {
  const variants = Form.useWatch('contextVariants');
  const metric: string = Form.useWatch(['criteria', name, 'metric']);
  const last = models[models.length - 1];
  return (
    <Row gutter={12}>
      <Col span={12}>
        <Form.Item label="Name" name={[name, 'name']} rules={nameRules}>
          <Input placeholder="Solves most cases" />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item
          label="Metric"
          name={[name, 'metric']}
          extra={HELP[metric]}
          dependencies={['models', 'reasoningEfforts']}
          rules={[
            { required: true, message: 'Choose a metric' },
            {
              validator: (_, value) =>
                comparesModels(value) && models.length < 2
                  ? Promise.reject(new Error('This metric needs at least two configurations'))
                  : Promise.resolve(),
            },
          ]}
        >
          <Select
            options={Object.entries(METRIC_LABELS)
              .filter(
                ([name]) => variants?.length || !['compactions', 'offloadTurns'].includes(name),
              )
              .map(([value, label]) => ({
                value,
                label,
              }))}
          />
        </Form.Item>
      </Col>
      {metric === 'resultRate' && (
        <Col span={24}>
          <Form.Item
            label="Result field"
            name={[name, 'path']}
            extra="JSON Pointer of a yes/no field of the run result, such as /correct."
            rules={[
              { required: true, message: 'Choose a field of the run result' },
              { pattern: /^\//, message: 'Start with /' },
              { max: 256, message: 'Use 256 characters or fewer' },
            ]}
          >
            <AutoComplete placeholder="/correct" options={paths.map((value) => ({ value }))} />
          </Form.Item>
        </Col>
      )}
      <Col span={8}>
        <Form.Item
          label="Condition"
          name={[name, 'op']}
          rules={[{ required: true, message: 'Choose a condition' }]}
        >
          <Select options={OPERATORS} />
        </Form.Item>
      </Col>
      <Col span={8}>
        <Form.Item
          label="Value"
          name={[name, 'value']}
          rules={[{ required: true, message: 'Enter a number' }]}
        >
          <InputNumber style={{ width: '100%' }} suffix={UNITS[metric]} />
        </Form.Item>
      </Col>
      <Col span={8}>
        <Form.Item label="If it is not met" name={[name, 'severity']}>
          <Select
            options={[
              { value: 'block', label: 'Reject the model' },
              { value: 'warn', label: 'Only warn' },
            ]}
          />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item
          label="Configuration"
          name={[name, 'model']}
          dependencies={[
            'models',
            'reasoningEfforts',
            'contextVariants',
            'baseline',
            ['criteria', name, 'metric'],
          ]}
          rules={[
            {
              validator: (_, value) => {
                if (!value) return Promise.resolve();
                if (!models.includes(value)) {
                  return Promise.reject(new Error('This configuration is not in the experiment'));
                }
                return comparesModels(metric) && value === models[0]
                  ? Promise.reject(new Error('Choose a configuration other than the baseline'))
                  : Promise.resolve();
              },
            },
          ]}
        >
          <Select
            allowClear
            placeholder={last ? `${last} (the last one)` : 'The last one'}
            options={models.map((value) => ({ value, label: value }))}
          />
        </Form.Item>
      </Col>
      <Col span={12}>
        <Form.Item
          label="Case"
          name={[name, 'caseId']}
          dependencies={['datasetId']}
          rules={[
            {
              validator: (_, value) =>
                value && !cases.includes(value)
                  ? Promise.reject(new Error('This case is not in the dataset'))
                  : Promise.resolve(),
            },
          ]}
        >
          <Select
            allowClear
            showSearch
            placeholder="All cases"
            options={cases.map((value) => ({ value, label: value }))}
          />
        </Form.Item>
      </Col>
    </Row>
  );
}

export function CriteriaFields(props: {
  /** In the order that the service receives: the baseline goes first. */
  models: string[];
  cases: string[];
  paths: string[];
}) {
  return (
    <Form.List name="criteria">
      {(fields, { add, remove }) => (
        <>
          {fields.map((field, index) => (
            <ItemCard
              key={field.key}
              title={`Criterion ${index + 1}`}
              onRemove={() => remove(field.name)}
            >
              <Criterion name={field.name} {...props} />
            </ItemCard>
          ))}
          <Button
            type="dashed"
            icon={<FontAwesomeIcon icon={faPlus} />}
            onClick={() => add({ metric: 'passRate', op: '>=', value: 90, severity: 'block' })}
          >
            Add criterion
          </Button>
        </>
      )}
    </Form.List>
  );
}
