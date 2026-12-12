import {
  getMeetingSeriesOptions,
  updateMeetingMutation,
  updateMeetingSeriesMutation,
} from '@duet-lite/contract/react-query';
import type { Meeting } from '@duet-lite/contract/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId } from 'react';
import { Button, Checkbox, Select, useToast } from '../../../components/ui/index.ts';
import { refresh } from '../queries.ts';
import { useProjects } from '../useCalendarTitle.ts';
import { problem } from '../useSync.ts';

/**
 * Today's **Project** picker on a meeting: for this meeting, or with **whole series** for every
 * meeting in it, future ones included. Sync's guess shows as **Link to ACME?**.
 */
export function MeetingProject({ meeting }: { meeting: Meeting }) {
  const id = useId();
  const client = useQueryClient();
  const toast = useToast();
  const projects = useProjects();
  const series = useQuery({
    ...getMeetingSeriesOptions({ path: { meetingSeriesId: meeting.seriesId ?? 0 } }),
    enabled: meeting.seriesId !== null,
  });
  const done = {
    onSuccess: () => refresh(client, /meetings?$|meetingseries$/i),
    onError: (error: unknown) => {
      toast(problem(error));
    },
  };
  const toMeeting = useMutation({ ...updateMeetingMutation(), ...done });
  const toSeries = useMutation({ ...updateMeetingSeriesMutation(), ...done });
  // The whole series is linked when the meeting's project is the series' own.
  const viaSeries = series.data?.projectId != null && series.data.projectId === meeting.projectId;

  const link = (projectId: number | null, wholeSeries: boolean) => {
    if (wholeSeries && meeting.seriesId !== null) {
      toSeries.mutate({ path: { meetingSeriesId: meeting.seriesId }, body: { projectId } });
      // Its own project would win over the series'; it follows the series from now on.
      if (meeting.projectId !== projectId)
        toMeeting.mutate({ path: { meetingId: meeting.id }, body: { projectId: null } });
    } else {
      // Unlinking the series leaves this meeting where it was.
      if (viaSeries && meeting.seriesId !== null)
        toSeries.mutate({ path: { meetingSeriesId: meeting.seriesId }, body: { projectId: null } });
      toMeeting.mutate({ path: { meetingId: meeting.id }, body: { projectId } });
    }
  };
  const suggested =
    meeting.suggestedProjectId !== null && meeting.suggestedProjectId !== meeting.projectId
      ? projects.byId.get(meeting.suggestedProjectId)
      : undefined;
  const busy = toMeeting.isPending || toSeries.isPending;

  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <label htmlFor={id} className="text-body">
        Project
      </label>
      <div className="w-56">
        <Select
          id={id}
          size="sm"
          disabled={busy}
          value={meeting.projectId ?? ''}
          onChange={(event) => {
            link(Number(event.target.value) || null, viaSeries);
          }}
        >
          <option value="">No project</option>
          {projects.list
            .filter((p) => p.status !== 'done' || p.id === meeting.projectId)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.key} · {p.title}
              </option>
            ))}
        </Select>
      </div>
      {meeting.seriesId !== null && (
        <Checkbox
          label="whole series"
          checked={viaSeries}
          disabled={busy || meeting.projectId === null}
          onChange={(event) => {
            link(meeting.projectId, event.target.checked);
          }}
        />
      )}
      {suggested && (
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            link(suggested.id, meeting.seriesId !== null);
          }}
        >
          Link to {suggested.key}
          {meeting.seriesId !== null && ' (whole series)'}?
        </Button>
      )}
    </div>
  );
}
