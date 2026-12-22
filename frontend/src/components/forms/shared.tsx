import type { ReactNode } from 'react';
import { Alert, Button, Card, Result, Tooltip } from 'antd';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faTrash } from '@fortawesome/free-solid-svg-icons';
import { Link } from '../../navigation';
import { useSession } from '../../context/SessionContext';
import type { ApiError } from '../../api';

export const nameRules = [
  { required: true, whitespace: true, message: 'Enter a name' },
  { max: 256, message: 'Use 256 characters or fewer' },
];

/** One element of a list that the form can grow and shrink. */
export function ItemCard({
  title,
  onRemove,
  children,
}: {
  title: string;
  onRemove?: () => void;
  children: ReactNode;
}) {
  return (
    <Card
      size="small"
      type="inner"
      title={title}
      style={{ marginBottom: 12 }}
      extra={
        onRemove && (
          <Tooltip title="Remove">
            <Button
              type="text"
              size="small"
              danger
              aria-label={`Remove ${title.toLowerCase()}`}
              icon={<FontAwesomeIcon icon={faTrash} />}
              onClick={onRemove}
            />
          </Tooltip>
        )
      }
    >
      {children}
    </Card>
  );
}

/** Why a form was not sent, and what to do when the outcome is unknown. */
export function SubmitError({
  title,
  error,
  problems,
  uncertain,
}: {
  title: string;
  error?: ApiError;
  problems?: string[];
  /** Advice for a write that may have been applied. */
  uncertain: ReactNode;
}) {
  const { hosted } = useSession();
  if (!error && !problems?.length) return null;
  return (
    <Alert
      type="error"
      showIcon
      style={{ marginBottom: 12 }}
      message={title}
      description={
        problems?.length ? (
          <ul style={{ margin: 0, paddingLeft: 16 }}>
            {problems.slice(0, 20).map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
            {problems.length > 20 && <li>{problems.length - 20} more problems</li>}
          </ul>
        ) : (
          <>
            {error.message} {error.uncertain && uncertain}
            {!hosted && error.status === 401 && (
              <Link className="link" to="/settings">
                Open settings
              </Link>
            )}
          </>
        )
      }
    />
  );
}

/** Shows its content only to keys that can change things. */
export function AuthorOnly({ children }: { children: ReactNode }) {
  const { canWrite, session } = useSession();
  if (canWrite) return <>{children}</>;
  return (
    <Result
      status="403"
      title="You cannot make changes here"
      subTitle={
        session?.readOnlyProxy
          ? 'This page is served in read-only mode.'
          : 'This action needs an API key with the author role.'
      }
      extra={
        <Link className="link" to="/experiments">
          See the experiments
        </Link>
      }
    />
  );
}
