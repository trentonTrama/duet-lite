import { getHealthOptions } from '@duet-lite/contract/react-query';
import { useQuery } from '@tanstack/react-query';

// A stand-in until the layout lands: it shows the app reaches the API.
export function HomePage() {
  const health = useQuery(getHealthOptions());
  return (
    <main className="p-8">
      <h1 className="text-3xl">duet-lite</h1>
      <p role="status" className="mt-2 font-mono text-2xs tracking-caps text-muted uppercase">
        {health.isPending && 'Connecting…'}
        {health.isError && 'Can’t reach the API.'}
        {health.isSuccess && `Connected, API ${health.data.version}`}
      </p>
    </main>
  );
}
