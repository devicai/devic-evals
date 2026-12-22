import type { ReactNode } from 'react';
import { Alert, Button, Skeleton } from 'antd';
import { Link } from '../../navigation';
import {useSession} from '../../context/SessionContext';
import type { Resource } from '../../hooks/useResource';

/** Loading, error and stale states shared by every view that reads from the API. */
export function ResourceState<T>({
  resource,
  children,
}: {
  resource: Resource<T>;
  children: (data: T) => ReactNode;
}) {
  const {hosted}=useSession();
  const { data, error, loading, reload } = resource;
  return (
    <>
      {error && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 12 }}
          message={data === undefined ? 'Could not load the data' : 'Could not refresh the data'}
          description={error.message}
          action={
            !hosted && error.status === 401 ? (
              <Link className="link" to="/settings">
                Open settings
              </Link>
            ) : (
              <Button size="small" onClick={reload} loading={loading}>
                Retry
              </Button>
            )
          }
        />
      )}
      {data !== undefined ? (
        children(data)
      ) : (
        !error && <Skeleton active paragraph={{ rows: 6 }} />
      )}
    </>
  );
}
