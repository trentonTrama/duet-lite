import type { Schedule } from '@duet-lite/contract/types';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { Button, Dialog, useToast } from '../../../components/ui/index.ts';
import { apiErrorMessage } from '../../../lib/apiError.ts';
import { useDeleteSchedule } from '../hooks/useScheduleChanges.ts';

/** Delete schedule, after asking, as today. What it made stays. */
export function DeleteSchedule({ schedule }: { schedule: Schedule }) {
  const [asking, setAsking] = useState(false);
  const remove = useDeleteSchedule();
  const navigate = useNavigate();
  const toast = useToast();
  return (
    <>
      <Button
        variant="ghost"
        onClick={() => {
          setAsking(true);
        }}
      >
        Delete schedule
      </Button>
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title={`Delete the schedule “${schedule.title}”?`}
        description="TODOs it already made are kept."
        footer={
          <>
            <Button
              onClick={() => {
                setAsking(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate(
                  { path: { scheduleId: schedule.id } },
                  {
                    onSuccess: () => {
                      toast('Schedule deleted');
                      void navigate({ to: '/s' });
                    },
                    onError: (error) => {
                      toast(apiErrorMessage(error, 'Couldn’t delete it.'));
                    },
                  },
                );
              }}
            >
              Delete schedule
            </Button>
          </>
        }
      />
    </>
  );
}
