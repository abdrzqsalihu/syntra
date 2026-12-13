import { useEffect, useState } from "react";
import { useUser } from "@clerk/nextjs";
import { Call, useStreamVideoClient } from "@stream-io/video-react-sdk";

export const useGetCalls = () => {
  const { user } = useUser();
  const client = useStreamVideoClient();
  const [calls, setCalls] = useState<Call[]>();
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const loadCalls = async () => {
      if (!client || !user?.id) return;

      setIsLoading(true);

      try {
        // https://getstream.io/video/docs/react/guides/querying-calls/#filters
        const { calls } = await client.queryCalls({
          sort: [{ field: "starts_at", direction: -1 }],
          filter_conditions: {
            starts_at: { $exists: true },
            $or: [
              { created_by_user_id: user.id },
              { members: { $in: [user.id] } },
            ],
          },
        });

        // Meetings I only asked to join are not mine to start or list.
        setCalls(
          calls.filter((c) => {
            const me = c.state.members.find((m) => m.user_id === user.id);
            return me?.role !== "pending";
          })
        );
      } catch (error) {
        console.error(error);
      } finally {
        setIsLoading(false);
      }
    };

    loadCalls();
  }, [client, user?.id]);

  const now = new Date();

  // The base query is sorted starts_at descending -- right for "ended" (most
  // recently relevant first), but filtering to it unchanged leaves upcoming
  // calls in that same descending order, showing the furthest-away meeting
  // first. Upcoming needs its own ascending sort: soonest first.
  const endedCalls = calls?.filter(({ state: { startsAt, endedAt } }: Call) => {
    return (startsAt && new Date(startsAt) < now) || !!endedAt;
  });

  const upcomingCalls = calls
    ?.filter(({ state: { startsAt } }: Call) => startsAt && new Date(startsAt) > now)
    .sort((a, b) => new Date(a.state.startsAt!).getTime() - new Date(b.state.startsAt!).getTime());

  return { endedCalls, upcomingCalls, callRecordings: calls, isLoading };
};
