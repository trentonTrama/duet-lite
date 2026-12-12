import { getMemoryPreviewOptions, listProjectsOptions } from '@duet-lite/contract/react-query';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import { useState } from 'react';
import { Button, Dialog, LoadError, Select } from '../../../components/ui/index.ts';
import { approxTokens } from './AboutMe.tsx';

/**
 * Today's "See exactly what Claude gets": the text a run's system prompt gets from About me and
 * memory, for a TODO in any project or in none.
 */
export function MemoryPreview() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        <Eye aria-hidden /> See exactly what Claude gets
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        size="lg"
        title="What Claude gets on every run"
        description="Added to the system prompt, after the project brief."
        footer={
          <Button
            onClick={() => {
              setOpen(false);
            }}
          >
            Close
          </Button>
        }
      >
        {open && <PreviewText />}
      </Dialog>
    </>
  );
}

function PreviewText() {
  const [projectId, setProjectId] = useState('');
  const projects = useQuery(listProjectsOptions());
  const preview = useQuery({
    ...getMemoryPreviewOptions(projectId ? { query: { projectId: Number(projectId) } } : {}),
    // The last text stays while another project's loads.
    placeholderData: keepPreviousData,
  });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <div className="w-72">
          <Select
            size="sm"
            aria-label="For"
            value={projectId}
            onChange={(event) => {
              setProjectId(event.target.value);
            }}
          >
            <option value="">A TODO outside any project</option>
            {projects.data?.map((item) => (
              <option key={item.id} value={item.id}>
                A TODO in {item.key} · {item.title}
              </option>
            ))}
          </Select>
        </div>
        {preview.data && !preview.isError && (
          <span className="text-muted">
            {preview.data.memoryIds.length} of {preview.data.availableCount} memories ·{' '}
            {approxTokens(preview.data.length)}
          </span>
        )}
      </div>
      {preview.isPending ? (
        <p role="status" className="text-sm text-muted">
          Loading…
        </p>
      ) : preview.isError ? (
        // Even with the last project's text to hand: it isn't this one's.
        <LoadError
          error={preview.error}
          what="Couldn’t load what Claude gets."
          onRetry={() => void preview.refetch()}
        />
      ) : (
        <pre
          aria-label="What Claude gets"
          className="max-h-[56vh] overflow-auto rounded-md bg-paper-1 p-3 font-mono text-xs whitespace-pre-wrap text-body"
        >
          {preview.data.text || '(nothing: no context or memories yet)'}
        </pre>
      )}
    </div>
  );
}
