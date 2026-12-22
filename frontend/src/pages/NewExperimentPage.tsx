import { assessmentSchema } from '../lib/runBrief';
import { ContextFields, validateVariants } from '../components/forms/ContextFields';
import { ProjectSelect, useProjects } from '../components/evaluation/Organization';
import { GoalList, GoalFields } from '../components/evaluation/Goals';
import {
  configurationLabel,
  configurations,
  effortLevels,
  effortName,
} from '../lib/configurations';
import { useRef, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Checkbox,
  Form,
  Input,
  InputNumber,
  Radio,
  Select,
  Space,
  Typography,
} from 'antd';
import { useSearchParams } from 'react-router';
import { Link, useNavigate } from '../navigation';
import {
  createExperiment,
  getDataset,
  listDatasets,
  type ApiError,
  type Goals,
  type Criterion,
  type ContextVariant,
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
  isObject,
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
  contextVariants?: ContextVariant[];
  name: string;
  datasetId?: string;
  catalogJson?: string;
  toolSubsets?: ExperimentInput['toolSubsets'];
  catalogMode?: 'dynamic' | 'replay';
  models: string[];
  reasoningEfforts?: string[];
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
  ...(draft.catalogJson?.trim()
    ? {
        catalog: { ...JSON.parse(draft.catalogJson), mode: draft.catalogMode ?? 'dynamic' },
        toolSubsets: (draft.toolSubsets ?? []).map((rule) => ({
          ...rule,
          tools: rule.tools ?? [],
        })),
      }
    : {}),
  mode: draft.mode,
  models: orderModels(draft.models, draft.baseline),
  ...(draft.contextVariants?.length ? { contextVariants: draft.contextVariants } : {}),
  ...(draft.reasoningEfforts?.length ? { reasoningEfforts: draft.reasoningEfforts } : {}),
  repetitions: draft.repetitions,
  runSchema: JSON.parse(draft.runSchema),
  experimentSchema: JSON.parse(draft.experimentSchema),
  criteria: (draft.criteria ?? []).map((rule) => {
    const criterion = toCriterion(rule);
    const selected = configurations(
      draft.models,
      draft.reasoningEfforts,
      draft.contextVariants,
    ).find((item) => configurationLabel(item) === criterion.model);
    return selected ? { ...criterion, ...selected } : criterion;
  }),
  ...(draft.instructions?.trim() ? { instructions: draft.instructions } : {}),
});

function ExperimentForm() {
  const { message } = App.useApp();
  const { session } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const wanted = params.get('dataset') ?? undefined;
  const projects = useProjects();
  const [chosenProject, setProject] = useState(params.get('projectId') ?? undefined);
  const [manualGoals, setManualGoals] = useState<Goals>();
  const [form] = Form.useForm<Draft>();
  const datasetId = Form.useWatch('datasetId', form);
  const catalogJson = Form.useWatch('catalogJson', form);
  let names: string[] = [];
  try {
    names = JSON.parse(catalogJson || '{}').tools.map((t: { name: string }) => t.name);
  } catch {
    /* form validation below */
  }
  const models = Form.useWatch('models', form) ?? [];
  const variants = Form.useWatch('contextVariants', form);
  const efforts = Form.useWatch('reasoningEfforts', form);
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
  const addAssessments = () => {
    if (schemaProblem(runSchema)) {
      message.warning('Enter a valid object schema first.');
      return;
    }
    const schema = JSON.parse(runSchema);
    if (!isObject(schema.properties) || 'assessments' in schema.properties ||
        (schema.required !== undefined && !Array.isArray(schema.required))) {
      message.warning('Define assessments manually for this schema. Existing fields are preserved.');
      return;
    }
    schema.properties.assessments = assessmentSchema;
    schema.required = [...new Set([...(schema.required ?? []), 'assessments'])];
    form.setFieldValue('runSchema', JSON.stringify(schema, null, 2));
  };
  const projectId = dataset?.projectId ?? chosenProject;
  const defaults = projects.data?.find((p) => p.id === projectId)?.goals ?? {};
  const ordered = configurations(orderModels(models, baseline), efforts, variants).map(
    configurationLabel,
  );
  const runs = (dataset?.cases.length ?? 0) * ordered.length * repetitions;
  const options = (datasets.data?.data ?? [])
    .filter((item) => !chosenProject || !item.projectId || item.projectId === chosenProject)
    .map((item) => ({
      value: item.id,
      label: `${item.name} (${item.cases} ${item.cases === 1 ? 'case' : 'cases'}, ${formatDate(item.createdAt)})`,
    }));
  if (dataset && !options.some(({ value }) => value === dataset.id)) {
    options.unshift({ value: dataset.id, label: dataset.name });
  }

  const submit = async (draft: Draft) => {
    setError(undefined);
    const input = toInput(draft);
    if (projectId) input.projectId = projectId;
    if (manualGoals !== undefined) input.goals = manualGoals;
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
          label="Project"
          extra={
            dataset?.projectId
              ? 'From the selected dataset. Choose a different dataset to change project.'
              : undefined
          }
        >
          <ProjectSelect
            projects={projects.data}
            value={projectId}
            disabled={!!dataset?.projectId}
            onChange={(v) => {
              setProject(v);
              setManualGoals(undefined);
            }}
          />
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
            onChange={(id) => {
              const nextProject =
                datasets.data?.data.find((item) => item.id === id)?.projectId ?? chosenProject;
              if (nextProject !== projectId) setManualGoals(undefined);
            }}
            options={options}
          />
        </Form.Item>
        <Card title="Smart Tools" size="small" style={{ marginBottom: 20 }}>
          <Form.Item
            name="catalogJson"
            label="Experiment catalog (JSON)"
            extra="Leave blank for the host to capture this agent’s Smart Tools. A supplied catalog belongs only to this experiment."
            rules={[
              {
                validator: async (_, raw?: string) => {
                  if (!raw?.trim()) return;
                  try {
                    const c = JSON.parse(raw);
                    if (
                      c.name &&
                      c.version &&
                      Array.isArray(c.initiallyLoaded) &&
                      Array.isArray(c.tools) &&
                      c.tools.every((t: { name: string }) => typeof t.name === 'string')
                    )
                      return;
                  } catch {
                    /* show the required shape below */
                  }
                  throw new Error('Provide name, version, initiallyLoaded and tools with a name.');
                },
              },
            ]}
          >
            <Input.TextArea
              rows={3}
              className="code-input"
              placeholder={
                '{"name":"Agent","version":"1","initiallyLoaded":[],"tools":[{"name":"lookup"}]}'
              }
            />
          </Form.Item>
          {catalogJson?.trim() && (
            <>
              <Form.Item name="catalogMode" label="Discovery" initialValue="dynamic">
                <Radio.Group
                  options={[
                    { value: 'dynamic', label: 'Dynamic' },
                    { value: 'replay', label: 'Replay recorded searches' },
                  ]}
                />
              </Form.Item>
              <Typography.Text strong>Run subsets</Typography.Text>
              <Typography.Paragraph type="secondary">
                Runs inherit all {names.length} tools. Each rule limits matching runs. Leave the
                tool list empty to disable Smart Tools for those runs. Use one matching rule per
                run.
              </Typography.Paragraph>
              <Form.List name="toolSubsets">
                {(rows, { add, remove }) => (
                  <>
                    {rows.map(({ key, name }) => (
                      <Card size="small" key={key} style={{ marginBottom: 12 }}>
                        <Space wrap align="start">
                          <Form.Item
                            name={[name, 'caseId']}
                            label="Case"
                            rules={[{ required: true }]}
                          >
                            <Select
                              style={{ minWidth: 190 }}
                              showSearch
                              options={dataset?.cases.map((c) => ({ value: c.id }))}
                            />
                          </Form.Item>
                          <Form.Item name={[name, 'model']} label="Model">
                            <Select
                              style={{ minWidth: 160 }}
                              allowClear
                              placeholder="All models"
                              options={models.map((m: string) => ({ value: m }))}
                            />
                          </Form.Item>
                          <Form.Item
                            name={[name, 'repetition']}
                            label="Repetition"
                            getValueFromEvent={(v) => v ?? undefined}
                          >
                            <InputNumber
                              min={1}
                              max={repetitions || 1}
                              precision={0}
                              placeholder="All"
                            />
                          </Form.Item>
                        </Space>
                        <Form.Item name={[name, 'tools']} label="Allowed tools">
                          <Select
                            mode="multiple"
                            showSearch
                            allowClear
                            options={names.map((value) => ({ value }))}
                            placeholder="No Smart Tools"
                          />
                        </Form.Item>
                        <Button type="link" onClick={() => remove(name)}>
                          Remove rule
                        </Button>
                      </Card>
                    ))}
                    <Button onClick={() => add({ tools: [] })}>Add run subset</Button>
                  </>
                )}
              </Form.List>
            </>
          )}
        </Card>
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
          extra="Enter original to use the configured Devic model, or a model ID. Press Enter after each."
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
            placeholder="original"
          />
        </Form.Item>
        <Form.Item
          label="Reasoning effort"
          name="reasoningEfforts"
          extra="Each model runs at every selected level, in order. Include Agent default to compare against the original setting. Choose levels supported by all selected models."
        >
          <Select
            mode="multiple"
            allowClear
            placeholder="Agent default"
            options={effortLevels.map((value) => ({ value, label: effortName(value) }))}
          />
        </Form.Item>
        {models.length > 1 && (
          <Form.Item
            label="Baseline model"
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
          name="contextVariants"
          rules={[{ validator: (_, value) => validateVariants(value) }]}
        >
          <ContextFields />
        </Form.Item>
        {ordered.length > 1 && (
          <Typography.Paragraph>
            Baseline <Typography.Text strong>{ordered[0]}</Typography.Text>
            {' · '}
            {ordered.length} configurations per case
          </Typography.Paragraph>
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

      <Card title="Experiment goals" style={{ marginBottom: 12 }}>
        <Typography.Paragraph type="secondary">
          Evaluate the entire experiment when it finishes. Goals do not stop execution.
        </Typography.Paragraph>
        {projectId && (
          <Checkbox
            style={{ marginBottom: 12 }}
            checked={manualGoals !== undefined}
            onChange={(event) => setManualGoals(event.target.checked ? { ...defaults } : undefined)}
          >
            Override project goals for this experiment
          </Checkbox>
        )}
        {projectId && manualGoals === undefined ? (
          <GoalList goals={defaults} />
        ) : (
          <GoalFields value={manualGoals} onChange={setManualGoals} />
        )}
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
        {dataset?.cases.some((item) => item.expectations?.length) && (
          <p>
            This dataset has individual expectations.{' '}
            <Button type="link" onClick={addAssessments}>
              Add required assessments to the run schema
            </Button>
          </p>
        )}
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
