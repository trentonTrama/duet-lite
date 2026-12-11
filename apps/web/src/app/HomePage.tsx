import { getHealthOptions } from '@duet-lite/contract/react-query';
import { useQuery } from '@tanstack/react-query';

// A stand-in until the layout lands: it shows the app reaches the API. Unstyled until the design
// system's type is loaded, since Tailwind's own scale isn't one of its tokens.
export function HomePage() {
  const health = useQuery(getHealthOptions());
  return (
    <main className="p-8">
      <h1>duet-lite</h1>
      <p role="status" className="mt-2">
        {health.isPending && 'Connecting…'}
        {health.isError && 'Can’t reach the API.'}
        {health.isSuccess && `Connected, API ${health.data.version}`}
      </p>
    </main>
  );
}
