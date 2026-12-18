import { useRef, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Radio,
  Select,
  Space,
  Typography,
} from 'antd';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  createExperiment,
  getDataset,
  listDatasets,
  listCatalogs,
  type ApiError,
  type Criterion,
  type ExperimentInput,
} from '../api';
import { CriteriaFields } from '../components/forms/CriteriaFields';
import { AuthorOnly, nameRules, SubmitError } from '../components/forms/shared';
import { PageHeader } from '../components/PageHeader';
import { useSession } from '../context/SessionContext';
import { useResource } from '../hooks/useResource';
import {
  bodySize,
  booleanPaths,
  MAX_BODY_BYTES,
  MAX_RUNS,
  newToken,
  orderModels,
  schemaProblem,
  toCriterion,
} from '../lib/drafts';
import { formatDate } from '../lib/format';

const DATASET_LIMIT = 100;

const RUN_SCHEMA = {
  type: 'object',
  properties: {
    correct: {
      type: 'boolean',
      description: 'The assistant reached the goal of the plan',
    },
    summary: { type: 'string', description: 'What happened and why' },
  },
  required: ['correct', 'summary'],
  additionalProperties: false,
};

const EXPERIMENT_SCHEMA = {
  type: 'object',
  properties: {
    recommendation: {
      type: 'string',
      description: 'Which model to use, and for what',
    },
    findings: {
      type: 'array',
      items: { type: 'string' },
      description: 'Facts that support the recommendation',
    },
  },
  required: ['recommendation', 'findings'],
  additionalProperties: false,
};

interface Draft {
  name: string;
  datasetId?: string;
  catalogId?: string;
  catalogMode?: 'dynamic' | 'replay';
  models: string[];
  baseline?: string;
  repetitions: number;
  mode: 'external' | 'internal';
  instructions?: string;
  runSchema: string;
  experimentSchema: string;
  criteria: Criterion[];
}

const schemaRule = {
  validator: (_: unknown, value?: string) => {
    const problem = schemaProblem(value);
    return problem ? Promise.reject(new Error(problem)) : Promise.resolve();
  },
};

const toInput = (draft: Draft): ExperimentInput => ({
  name: draft.name,
  datasetId: draft.datasetId,
  ...(draft.catalogId
    ? { catalog: { id: draft.catalogId, mode: draft.catalogMode ?? 'dynamic' } }
    : {}),
  mode: draft.mode,
  models: orderModels(draft.models, draft.baseline),
  repetitions: draft.repetitions,
  runSchema: JSON.parse(draft.runSchema),
  experimentSchema: JSON.parse(draft.experimentSchema),
  criteria: (draft.criteria ?? []).map(toCriterion),
  ...(draft.instructions?.trim() ? { instructions: draft.instructions } : {}),
});

function ExperimentForm() {
  const { message } = App.useApp();
  const { session } = useSession();
  const navigate = useNavigate();
  const wanted = useSearchParams()[0].get('dataset') ?? undefined;
  const [form] = Form.useForm<Draft>();
  const datasetId = Form.useWatch('datasetId', form);
  const [catalogPage, setCatalogPage] = useState(1);
  const catalogs = useResource('catalogs' + catalogPage, (signal) =>
    listCatalogs(signal, (catalogPage - 1) * 100),
  );
  const catalogId = Form.useWatch('catalogId', form);
  const models = Form.useWatch('models', form) ?? [];
  const baseline = Form.useWatch('baseline', form);
  const repetitions = Form.useWatch('repetitions', form) ?? 0;
  const runSchema = Form.useWatch('runSchema', form);
  const mode = Form.useWatch('mode', form);

  const datasets = useResource('dataset-options', (signal) =>
    listDatasets(DATASET_LIMIT, 0, signal),
  );
  const chosen = useResource(`dataset:${datasetId ?? ''}`, (signal) =>
    datasetId ? getDataset(datasetId, signal) : Promise.resolve(null),
  );
  const [error, setError] = useState<ApiError>();
  const [problems, setProblems] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  /** Sending the same content again must not create a second experiment. */
  const attempt = useRef({ content: '', token: '' });

  const dataset = chosen.data ?? undefined;
  const ordered = orderModels(models, baseline);
  const runs = (dataset?.cases.length ?? 0) * models.length * repetitions;
  const options = (datasets.data?.data ?? []).map((item) => ({
    value: item.id,
    label: `${item.name} (${item.cases} ${item.cases === 1 ? 'case' : 'cases'}, ${formatDate(item.createdAt)})`,
  }));
  if (dataset && !options.some(({ value }) => value === dataset.id)) {
    options.unshift({ value: dataset.id, label: dataset.name });
  }

  const submit = async (draft: Draft) => {
    setError(undefined);
    const input = toInput(draft);
    const found = [
      !dataset && 'The dataset has not been loaded yet.',
      runs > MAX_RUNS &&
        `This would create ${runs} runs. The limit is ${MAX_RUNS}: use fewer models or repetitions, or a smaller dataset.`,
      bodySize(input) > MAX_BODY_BYTES && 'The experiment is larger than 2 MiB.',
    ].filter((problem): problem is string => Boolean(problem));
    setProblems(found);
    if (found.length) return;

    const content = JSON.stringify(input);
    if (attempt.current.content !== content) {
      attempt.current = { content, token: newToken() };
    }
    setSaving(true);
    try {
      const created = await createExperiment(input, attempt.current.token);
      message.success('Experiment created');
      navigate(`/experiments/${encodeURIComponent(created.id)}`);
    } catch (reason) {
      setError(reason as ApiError);
      setSaving(false);
    }
  };

  return (
    <Form<Draft>
      form={form}
      layout="vertical"
      scrollToFirstError
      style={{ maxWidth: 860 }}
      onFinish={submit}
      onFinishFailed={() => {
        setError(undefined);
        setProblems(['Complete the fields marked in the form.']);
      }}
      initialValues={{
        datasetId: wanted,
        models: [],
        repetitions: 1,
        mode: 'external',
        runSchema: JSON.stringify(RUN_SCHEMA, null, 2),
        experimentSchema: JSON.stringify(EXPERIMENT_SCHEMA, null, 2),
        criteria: [],
      }}
    >
      <Card title="What to test" style={{ marginBottom: 12 }}>
        <Form.Item label="Name" name="name" rules={nameRules}>
          <Input placeholder="Order support: large against small" />
        </Form.Item>
        <Form.Item
          label="Dataset"
          name="datasetId"
          rules={[{ required: true, message: 'Choose a dataset' }]}
          extra={
            datasets.data?.pagination.hasMore ? (
              `These are the latest ${DATASET_LIMIT}. For an older one, open it and choose New experiment.`
            ) : datasets.data && !options.length ? (
              <Link className="link" to="/datasets/new">
                Create the first dataset
              </Link>
            ) : undefined
          }
        >
          <Select
            showSearch
            optionFilterProp="label"
            loading={datasets.loading || (Boolean(datasetId) && chosen.loading)}
            options={options}
          />
        </Form.Item>
        <Form.Item
          name="catalogId"
          label="Tool catalog"
          extra={
            <>
              Leave empty to use the host's available tools.
              {catalogs.error && <Alert type="warning" message={catalogs.error.message} />}
              {(catalogPage > 1 || catalogs.data?.pagination.hasMore) && (
                <div>
                  <Button
                    type="link"
                    disabled={catalogPage === 1}
                    onClick={() => setCatalogPage((p) => p - 1)}
                  >
                    Previous catalogs
                  </Button>
                  <Button
                    type="link"
                    disabled={!catalogs.data?.pagination.hasMore}
                    onClick={() => setCatalogPage((p) => p + 1)}
                  >
                    More catalogs
                  </Button>
                </div>
              )}
            </>
          }
        >
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Host default"
            loading={catalogs.loading}
            options={catalogs.data?.data.map((c) => ({
              value: c.id,
              label: c.name + ' · ' + c.version.slice(0, 14) + ' · ' + c.totalTools + ' tools',
            }))}
          />
        </Form.Item>
        {catalogId && (
          <Form.Item
            name="catalogMode"
            label="Discovery"
            initialValue="dynamic"
            extra="Replay uses matching recorded searches. A new search is recomputed from the frozen catalog."
          >
            <Radio.Group
              options={[
                { value: 'dynamic', label: 'Dynamic' },
                { value: 'replay', label: 'Replay' },
              ]}
            />
          </Form.Item>
        )}
        {(datasets.error ?? chosen.error) && (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 12 }}
            message="Could not load the dataset"
            description={(datasets.error ?? chosen.error).message}
            action={
              <Button size="small" onClick={datasets.error ? datasets.reload : chosen.reload}>
                Retry
              </Button>
            }
          />
        )}
        <Form.Item
          label="Models"
          name="models"
          extra="Write each name as your host knows it and press Enter."
          rules={[
            {
              required: true,
              type: 'array',
              min: 1,
              message: 'Add at least one model',
            },
            {
              validator: (_, value: string[] = []) =>
                value.some((name) => !name.trim() || name.length > 256)
                  ? Promise.reject(new Error('Use names of 1 to 256 characters'))
                  : Promise.resolve(),
            },
          ]}
        >
          <Select
            mode="tags"
            open={false}
            suffixIcon={null}
            tokenSeparators={[',']}
            placeholder="example-large"
          />
        </Form.Item>
        {models.length > 1 && (
          <Form.Item
            label="Baseline"
            name="baseline"
            extra="The other models are compared with this one."
          >
            <Select
              allowClear
              placeholder={`${models[0]} (the first one)`}
              options={models.map((value) => ({ value, label: value }))}
            />
          </Form.Item>
        )}
        <Form.Item
          label="Repetitions of each case"
          name="repetitions"
          rules={[{ required: true, message: 'Enter a number' }]}
        >
          <InputNumber min={1} max={MAX_RUNS} precision={0} />
        </Form.Item>
        <Typography.Text type={runs > MAX_RUNS ? 'danger' : 'secondary'}>
          {runs
            ? `${runs} ${runs === 1 ? 'run' : 'runs'} in total, of ${MAX_RUNS} allowed.`
            : 'Choose a dataset and a model to see the number of runs.'}
        </Typography.Text>
      </Card>

      <Card title="Who supervises" style={{ marginBottom: 12 }}>
        <Form.Item
          label="Supervisor"
          name="mode"
          extra={
            mode === 'internal'
              ? 'The service sends the content of the experiment to its configured model, which can have a cost.'
              : 'A coding agent judges the runs through the command line client or MCP.'
          }
        >
          <Radio.Group
            options={[
              { value: 'external', label: 'External agent' },
              {
                value: 'internal',
                label:
                  session.internalEnabled === false
                    ? 'Internal model (not configured in this service)'
                    : 'Internal model',
                disabled: session.internalEnabled === false,
              },
            ]}
          />
        </Form.Item>
        <Form.Item
          label="Instructions for the supervisor"
          name="instructions"
          style={{ marginBottom: 0 }}
        >
          <Input.TextArea
            autoSize={{ minRows: 3, maxRows: 12 }}
            placeholder="Be strict with actions that the assistant claims but did not do."
          />
        </Form.Item>
      </Card>

      <Card title="Acceptance criteria" style={{ marginBottom: 12 }}>
        <p style={{ marginTop: 0 }}>
          Conditions that are checked with the measured data when every run is completed.
        </p>
        <CriteriaFields
          models={ordered}
          cases={dataset?.cases.map(({ id }) => id) ?? []}
          paths={booleanPaths(runSchema)}
        />
      </Card>

      <Card title="Format of the results" style={{ marginBottom: 12 }}>
        <p style={{ marginTop: 0 }}>
          The supervisor fills in these fields. They are JSON Schemas, and the ones suggested here
          are enough to start.
        </p>
        <Form.Item label="Result of each run" name="runSchema" rules={[schemaRule]} required>
          <Input.TextArea
            className="code-input"
            spellCheck={false}
            autoSize={{ minRows: 6, maxRows: 24 }}
          />
        </Form.Item>
        <Form.Item
          label="Result of the experiment"
          name="experimentSchema"
          rules={[schemaRule]}
          required
          style={{ marginBottom: 0 }}
        >
          <Input.TextArea
            className="code-input"
            spellCheck={false}
            autoSize={{ minRows: 6, maxRows: 24 }}
          />
        </Form.Item>
      </Card>

      <SubmitError
        title="The experiment was not created"
        error={error}
        problems={problems}
        uncertain="Try again without changing the form: if it was already created, it opens the same experiment."
      />
      <Space>
        <Button type="primary" htmlType="submit" loading={saving}>
          Create experiment
        </Button>
        <Button onClick={() => navigate('/experiments')}>Cancel</Button>
      </Space>
    </Form>
  );
}

function NewExperimentPage() {
  return (
    <AuthorOnly>
      <div style={{ padding: 10 }}>
        <PageHeader
          trail={[{ label: 'Experiments', to: '/experiments' }]}
          title="New experiment"
          details="Your host runs each case with each model. The tools are simulated."
        />
        <ExperimentForm />
      </div>
    </AuthorOnly>
  );
}

export default NewExperimentPage;
